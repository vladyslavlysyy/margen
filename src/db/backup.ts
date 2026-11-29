import { db, TABLES, type TableName } from './db'
import { getSettings, updateSettings } from './repo'
import type { DataSet, Settings } from './types'
import { formatMoney } from '../engine/money'

// Formato de copia: JSON legible, versión 1. Cifrado opcional con contraseña (AES-GCM + PBKDF2).

export interface BackupFile {
  app: 'margen'
  format: 1
  exportedAt: string
  encrypted: false
  data: Record<TableName, unknown[]>
}

export interface EncryptedBackupFile {
  app: 'margen'
  format: 1
  exportedAt: string
  encrypted: true
  salt: string
  iv: string
  iterations: number
  payload: string
}

const ITERATIONS = 250_000

function b64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf)
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

function unb64(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s)
  const out = new Uint8Array(new ArrayBuffer(bin.length))
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

async function deriveKey(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

export async function exportData(): Promise<BackupFile> {
  const data = {} as Record<TableName, unknown[]>
  await db.transaction('r', TABLES.map((t) => db[t]), async () => {
    for (const t of TABLES) data[t] = await db[t].toArray()
  })
  // los datos de bloqueo no viajan en la copia
  data.settings = (data.settings as Settings[]).map((s) => ({ ...s, pinHash: null, pinSalt: null, passkeyId: null, lockEnabled: false }))
  return { app: 'margen', format: 1, exportedAt: new Date().toISOString(), encrypted: false, data }
}

export async function serializeBackup(password?: string): Promise<{ text: string; filename: string }> {
  const plain = await exportData()
  const stamp = new Date().toISOString().slice(0, 16).replace('T', '_').replace(':', '-')
  const filename = `margen-copia-${stamp}.json`
  if (!password) return { text: JSON.stringify(plain), filename }
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await deriveKey(password, salt, ITERATIONS)
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(plain.data)))
  const enc: EncryptedBackupFile = { app: 'margen', format: 1, exportedAt: plain.exportedAt, encrypted: true, salt: b64(salt), iv: b64(iv), iterations: ITERATIONS, payload: b64(cipher) }
  return { text: JSON.stringify(enc), filename }
}

export class BackupError extends Error {
  constructor(
    message: string,
    public needsPassword = false,
  ) {
    super(message)
  }
}

export interface BackupPreview {
  exportedAt: string
  counts: Record<string, number>
  data: Record<TableName, unknown[]>
}

export async function readBackup(text: string, password?: string): Promise<BackupPreview> {
  let parsed: BackupFile | EncryptedBackupFile
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new BackupError('Este archivo no es una copia de Margen.')
  }
  if (!parsed || parsed.app !== 'margen' || parsed.format !== 1) throw new BackupError('Este archivo no es una copia de Margen.')
  let data: Record<TableName, unknown[]>
  if (parsed.encrypted) {
    if (!password) throw new BackupError('Esta copia está protegida con contraseña.', true)
    try {
      const key = await deriveKey(password, unb64(parsed.salt), parsed.iterations)
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(parsed.iv) }, key, unb64(parsed.payload))
      data = JSON.parse(new TextDecoder().decode(plain))
    } catch {
      throw new BackupError('Contraseña incorrecta.', true)
    }
  } else data = parsed.data
  for (const t of TABLES) if (!Array.isArray(data[t])) throw new BackupError('La copia está incompleta o dañada.')
  const counts: Record<string, number> = {}
  for (const t of TABLES) counts[t] = data[t].length
  return { exportedAt: parsed.exportedAt, counts, data }
}

/** Sustituye TODOS los datos por los de la copia. Conserva el bloqueo actual. */
export async function restoreBackup(preview: BackupPreview): Promise<void> {
  const keep = await getSettings()
  await db.transaction('rw', TABLES.map((t) => db[t]), async () => {
    for (const t of TABLES) {
      await db[t].clear()
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (db[t] as any).bulkAdd(preview.data[t])
    }
  })
  await updateSettings({ pinHash: keep.pinHash, pinSalt: keep.pinSalt, passkeyId: keep.passkeyId, lockEnabled: keep.lockEnabled, onboardingDone: true, lastBackupAt: Date.now() })
}

/** Abre el menú Compartir de iOS (Guardar en Archivos, AirDrop, Mail…). Si no se puede, descarga. */
export async function shareOrDownload(text: string, filename: string, mime = 'application/json'): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const file = new File([text], filename, { type: mime })
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean }
  if (nav.canShare && nav.canShare({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: filename })
      return 'shared'
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'cancelled'
    }
  }
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return 'downloaded'
}

export async function markBackupDone(): Promise<void> {
  await updateSettings({ lastBackupAt: Date.now() })
}

// ============================================================
// CSV de movimientos (para Numbers / Excel)
// ============================================================

export function transactionsCSV(ds: DataSet): string {
  const acc = new Map(ds.accounts.map((a) => [a.id, a.name]))
  const cat = new Map(ds.categories.map((c) => [c.id, c.name]))
  const goal = new Map(ds.goals.map((g) => [g.id, g.name]))
  const TYPE: Record<string, string> = { expense: 'Gasto', income: 'Ingreso', transfer: 'Transferencia', adjustment: 'Ajuste', debt: 'Préstamo' }
  const esc = (v: string) => (/[;"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)
  const rows = [['Fecha', 'Tipo', 'Importe', 'Cuenta', 'Cuenta destino', 'Categoría', 'Meta', 'Nota'].join(';')]
  const sorted = ds.transactions.filter((t) => !t.deletedAt).sort((a, b) => (a.date < b.date ? 1 : -1))
  for (const t of sorted) {
    const signed = t.type === 'expense' ? -t.amount : t.type === 'transfer' ? t.amount : t.amount
    rows.push(
      [
        t.date,
        TYPE[t.type],
        formatMoney(signed, { decimals: 'always', bare: true }).replace(/\./g, '').replace('−', '-'),
        acc.get(t.accountId) ?? '',
        t.toAccountId ? acc.get(t.toAccountId) ?? '' : '',
        t.categoryId ? cat.get(t.categoryId) ?? '' : '',
        t.goalId ? goal.get(t.goalId) ?? '' : '',
        t.note ?? '',
      ]
        .map((v) => esc(String(v)))
        .join(';'),
    )
  }
  return '﻿' + rows.join('\n')
}

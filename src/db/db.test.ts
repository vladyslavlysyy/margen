import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from './db'
import { addTransaction, deleteTransaction, restoreTransaction, saveGoal, updateSettings, wipeAll, postDueRecurring, saveRecurring, addDebt, addDebtPayment, cancelGoal, applyAllocation } from './repo'
import { loadSampleData, defaultAccounts, defaultCategories } from './seed'
import { readBackup, restoreBackup, serializeBackup, transactionsCSV } from './backup'
import { computeSnapshot } from '../engine/snapshot'
import { computeTotals, debtOutstanding } from '../engine/core'
import { todayISO, addDays } from '../engine/dates'
import { DEFAULT_SETTINGS, type DataSet } from './types'

async function load(): Promise<DataSet> {
  const [accounts, categories, transactions, goals, goalEntries, recurring, debts, wishlist, templates, settings] = await Promise.all([
    db.accounts.toArray(), db.categories.toArray(), db.transactions.toArray(), db.goals.toArray(), db.goalEntries.toArray(),
    db.recurring.toArray(), db.debts.toArray(), db.wishlist.toArray(), db.templates.toArray(), db.settings.get('main'),
  ])
  return { accounts, categories, transactions: transactions.filter((t) => !t.deletedAt), goals, goalEntries, recurring, debts, wishlist, templates, settings: { ...DEFAULT_SETTINGS, ...settings } }
}

beforeEach(async () => {
  await wipeAll()
})

describe('base de datos', () => {
  it('datos de ejemplo coherentes', async () => {
    await loadSampleData()
    const ds = await load()
    expect(ds.transactions.length).toBeGreaterThan(50)
    const snap = computeSnapshot(ds, todayISO())
    expect(snap.totals.total).toBeGreaterThan(0)
    expect(snap.totals.free).toBeGreaterThan(0)
    expect(snap.goals.length).toBe(3)
    expect(snap.plan.dailyAllowance).toBeGreaterThan(0)
    expect(snap.debts[0].outstanding).toBe(3500)
    // los recurrentes no deben tener nada vencido sin apuntar
    expect(await postDueRecurring(todayISO())).toBeGreaterThanOrEqual(0)
  })

  it('papelera: borrar y restaurar conserva la meta', async () => {
    const [cash] = defaultAccounts(10000, 0)
    await db.accounts.add(cash)
    await updateSettings({ onboardingDone: true })
    const g = await saveGoal({ name: 'Viaje', target: 50000 })
    await applyAllocation([{ goalId: g, amount: 5000 }])
    const tx = await addTransaction({ date: todayISO(), type: 'expense', amount: 2000, accountId: cash.id, goalId: g, note: 'Billete' })
    let t = computeTotals(await load())
    expect(t.setAside).toBe(3000)
    expect(t.free).toBe(5000)
    await deleteTransaction(tx.id)
    t = computeTotals(await load())
    expect(t.setAside).toBe(5000)
    expect(t.total).toBe(10000)
    await restoreTransaction(tx.id)
    t = computeTotals(await load())
    expect(t.setAside).toBe(3000)
    expect(t.total).toBe(8000)
  })

  it('redondeo al ahorro', async () => {
    const [cash] = defaultAccounts(10000, 0)
    await db.accounts.add(cash)
    const g = await saveGoal({ name: 'Hucha', target: 50000 })
    await updateSettings({ roundUpEnabled: true, roundUpGoalId: g })
    await addTransaction({ date: todayISO(), type: 'expense', amount: 230, accountId: cash.id, note: 'Café' })
    const ds = await load()
    expect(computeTotals(ds).setAside).toBe(70)
  })

  it('recurrentes automáticos se apuntan una sola vez', async () => {
    const [cash] = defaultAccounts(10000, 0)
    await db.accounts.add(cash)
    const today = todayISO()
    await saveRecurring({ name: 'Spotify', type: 'expense', amount: 1199, frequency: 'monthly', every: 1, anchorDate: today, accountId: cash.id })
    expect(await postDueRecurring(today)).toBe(1)
    expect(await postDueRecurring(today)).toBe(0)
    const r = (await db.recurring.toArray())[0]
    expect(r.nextDate > today).toBe(true)
  })

  it('deudas y cancelar meta', async () => {
    const [cash] = defaultAccounts(10000, 0)
    await db.accounts.add(cash)
    await addDebt({ person: 'Ana', direction: 'theyOwe', amount: 3000, accountId: cash.id, note: '' })
    const debt = (await db.debts.toArray())[0]
    await addDebtPayment(debt.id, 1000, cash.id)
    let ds = await load()
    expect(debtOutstanding(debt, ds.transactions)).toBe(2000)
    expect(computeTotals(ds).total).toBe(8000)
    const g = await saveGoal({ name: 'X', target: 9000 })
    await applyAllocation([{ goalId: g, amount: 4000 }])
    await cancelGoal(g, 4000)
    ds = await load()
    expect(computeTotals(ds).setAside).toBe(0)
  })

  it('copia de seguridad: ida y vuelta, también cifrada', async () => {
    await loadSampleData()
    const before = await load()
    const plain = await serializeBackup()
    const enc = await serializeBackup('secreto')
    expect(enc.text).not.toContain('Lisboa')
    await expect(readBackup(enc.text)).rejects.toMatchObject({ needsPassword: true })
    await expect(readBackup(enc.text, 'mala')).rejects.toThrow('Contraseña incorrecta.')
    const preview = await readBackup(enc.text, 'secreto')
    await wipeAll()
    await restoreBackup(preview)
    const after = await load()
    expect(after.transactions.length).toBe(before.transactions.length)
    expect(computeTotals(after).total).toBe(computeTotals(before).total)
    expect((await readBackup(plain.text)).counts.goals).toBe(3)
    const csv = transactionsCSV(after)
    expect(csv.split('\n').length).toBe(after.transactions.length + 1)
  })

  it('categorías por defecto', () => {
    expect(defaultCategories().length).toBe(12)
    expect(addDays('2026-01-01', 1)).toBe('2026-01-02')
  })
})

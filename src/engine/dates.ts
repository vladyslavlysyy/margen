import type { ISODate } from '../db/types'

// Fechas de negocio como texto 'YYYY-MM-DD'. Los cálculos se hacen en UTC para evitar
// sorpresas con el cambio de hora.

const DAY = 86_400_000

export function toISO(d: Date): ISODate {
  return d.toISOString().slice(0, 10)
}

/** Hoy según el reloj LOCAL del teléfono. */
export function todayISO(now: Date = new Date()): ISODate {
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function parts(iso: ISODate): [number, number, number] {
  const [y, m, d] = iso.split('-').map(Number)
  return [y, m, d]
}

export function fromParts(y: number, m: number, d: number): ISODate {
  // m puede salirse de 1..12; se normaliza
  const date = new Date(Date.UTC(y, m - 1, 1))
  const yy = date.getUTCFullYear()
  const mm = date.getUTCMonth() + 1
  const dd = Math.min(d, daysInMonth(yy, mm))
  return `${yy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`
}

export function utc(iso: ISODate): number {
  const [y, m, d] = parts(iso)
  return Date.UTC(y, m - 1, d)
}

export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
}

export function addDays(iso: ISODate, n: number): ISODate {
  return toISO(new Date(utc(iso) + n * DAY))
}

/** Suma meses respetando el fin de mes (31 ene + 1 mes = 28/29 feb). */
export function addMonths(iso: ISODate, n: number, keepDay?: number): ISODate {
  const [y, m, d] = parts(iso)
  return fromParts(y, m + n, keepDay ?? d)
}

/** Días de a hasta b (b − a). */
export function diffDays(a: ISODate, b: ISODate): number {
  return Math.round((utc(b) - utc(a)) / DAY)
}

export function minDate(a: ISODate, b: ISODate): ISODate {
  return a < b ? a : b
}
export function maxDate(a: ISODate, b: ISODate): ISODate {
  return a > b ? a : b
}

export interface Period {
  start: ISODate
  end: ISODate
}

/** Periodo "mes" que contiene `date`, empezando el día `startDay` (1..28). */
export function periodFor(date: ISODate, startDay = 1): Period {
  const sd = Math.min(Math.max(1, Math.round(startDay)), 28)
  const [y, m, d] = parts(date)
  const start = d >= sd ? fromParts(y, m, sd) : fromParts(y, m - 1, sd)
  const end = addDays(addMonths(start, 1, sd), -1)
  return { start, end }
}

export function previousPeriod(p: Period, startDay = 1): Period {
  return periodFor(addDays(p.start, -1), startDay)
}

export function nextPeriod(p: Period, startDay = 1): Period {
  return periodFor(addDays(p.end, 1), startDay)
}

/** Meses (fraccionarios) entre dos fechas. */
export function monthsBetween(a: ISODate, b: ISODate): number {
  return diffDays(a, b) / 30.4375
}

export function inRange(date: ISODate, from: ISODate, to: ISODate): boolean {
  return date >= from && date <= to
}

// ---------- Textos en español ----------

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const MONTHS_SHORT = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic']
const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']

export function monthName(m: number): string {
  return MONTHS[(m - 1 + 12) % 12]
}

export function monthShort(m: number): string {
  return MONTHS_SHORT[(m - 1 + 12) % 12]
}

export function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/** "12 jun" o "12 jun 2027" si no es el año de `today`. */
export function formatShort(iso: ISODate, today?: ISODate): string {
  const [y, m, d] = parts(iso)
  const sameYear = today ? parts(today)[0] === y : true
  return `${d} ${MONTHS_SHORT[m - 1]}${sameYear ? '' : ' ' + y}`
}

/** "12 de junio" (+ año si distinto). */
export function formatLong(iso: ISODate, today?: ISODate): string {
  const [y, m, d] = parts(iso)
  const sameYear = today ? parts(today)[0] === y : true
  return `${d} de ${MONTHS[m - 1]}${sameYear ? '' : ' de ' + y}`
}

export function weekday(iso: ISODate): string {
  return WEEKDAYS[new Date(utc(iso)).getUTCDay()]
}

/** "Hoy", "Ayer", "Mañana", "lunes 3 nov"… */
export function formatRelative(iso: ISODate, today: ISODate): string {
  const diff = diffDays(today, iso)
  if (diff === 0) return 'Hoy'
  if (diff === -1) return 'Ayer'
  if (diff === 1) return 'Mañana'
  if (diff > 1 && diff < 7) return `${capitalize(weekday(iso))}`
  return `${capitalize(weekday(iso))} ${formatShort(iso, today)}`
}

/** "en 3 días", "mañana", "hoy", "hace 2 días". */
export function formatIn(iso: ISODate, today: ISODate): string {
  const diff = diffDays(today, iso)
  if (diff === 0) return 'hoy'
  if (diff === 1) return 'mañana'
  if (diff === -1) return 'ayer'
  if (diff > 1) return `en ${diff} días`
  return `hace ${-diff} días`
}

export function periodLabel(p: Period): string {
  const [, sm, sd] = parts(p.start)
  if (sd === 1) return capitalize(monthName(sm))
  return `${formatShort(p.start)} – ${formatShort(p.end)}`
}

export function pluralDays(n: number): string {
  return n === 1 ? '1 día' : `${n} días`
}

import type { Cents, ISODate, Recurring } from '../db/types'
import { addDays, addMonths, diffDays, parts } from './dates'

type RuleLike = Pick<Recurring, 'frequency' | 'every' | 'anchorDate'>

/** k-ésima ocurrencia (k = 0 es la fecha ancla). */
export function occurrenceAt(rule: RuleLike, k: number): ISODate {
  const every = Math.max(1, Math.round(rule.every || 1))
  const [, , anchorDay] = parts(rule.anchorDate)
  switch (rule.frequency) {
    case 'weekly':
      return addDays(rule.anchorDate, 7 * every * k)
    case 'days':
      return addDays(rule.anchorDate, every * k)
    case 'monthly':
      return addMonths(rule.anchorDate, every * k, anchorDay)
    case 'yearly':
      return addMonths(rule.anchorDate, 12 * every * k, anchorDay)
  }
}

function approxStepDays(rule: RuleLike): number {
  const every = Math.max(1, Math.round(rule.every || 1))
  switch (rule.frequency) {
    case 'weekly':
      return 7 * every
    case 'days':
      return every
    case 'monthly':
      return 30.4375 * every
    case 'yearly':
      return 365.25 * every
  }
}

/** Primera ocurrencia >= date. */
export function firstOnOrAfter(rule: RuleLike, date: ISODate): ISODate {
  const d = diffDays(rule.anchorDate, date)
  if (d <= 0) return rule.anchorDate
  let k = Math.max(0, Math.floor(d / approxStepDays(rule)) - 1)
  let occ = occurrenceAt(rule, k)
  while (occ < date) {
    k++
    occ = occurrenceAt(rule, k)
  }
  // por si la estimación se pasó
  while (k > 0 && occurrenceAt(rule, k - 1) >= date) {
    k--
    occ = occurrenceAt(rule, k)
  }
  return occ
}

/** Siguiente ocurrencia estrictamente posterior a date. */
export function nextAfter(rule: RuleLike, date: ISODate): ISODate {
  return firstOnOrAfter(rule, addDays(date, 1))
}

/**
 * Ocurrencias aún no apuntadas de una regla hasta `to` (incluidas las atrasadas,
 * porque empiezan en rule.nextDate). Con `from` se descartan las anteriores a esa fecha.
 */
export function pendingOccurrences(
  rule: Pick<Recurring, 'frequency' | 'every' | 'anchorDate' | 'nextDate' | 'endDate' | 'active'>,
  to: ISODate,
  from?: ISODate,
  limit = 500,
): ISODate[] {
  if (!rule.active) return []
  const start = from && from > rule.nextDate ? from : rule.nextDate
  const out: ISODate[] = []
  let occ = firstOnOrAfter(rule, start)
  while (occ <= to && out.length < limit) {
    if (rule.endDate && occ > rule.endDate) break
    out.push(occ)
    occ = nextAfter(rule, occ)
  }
  return out
}

/** Ocurrencias ya vencidas (<= today) que aún no se han apuntado. */
export function dueOccurrences(rule: Recurring, today: ISODate): ISODate[] {
  if (!rule.active || rule.nextDate > today) return []
  return pendingOccurrences(rule, today)
}

/** Equivalente mensual de una regla (para comparar y sumar). */
export function monthlyEquivalent(rule: Pick<Recurring, 'amount' | 'frequency' | 'every'>): Cents {
  const every = Math.max(1, Math.round(rule.every || 1))
  switch (rule.frequency) {
    case 'weekly':
      return Math.round((rule.amount * 52) / 12 / every)
    case 'days':
      return Math.round((rule.amount * 30.4375) / every)
    case 'monthly':
      return Math.round(rule.amount / every)
    case 'yearly':
      return Math.round(rule.amount / 12 / every)
  }
}

export function yearlyEquivalent(rule: Pick<Recurring, 'amount' | 'frequency' | 'every'>): Cents {
  return monthlyEquivalent(rule) * 12
}

export function frequencyLabel(rule: Pick<Recurring, 'frequency' | 'every'>): string {
  const n = Math.max(1, Math.round(rule.every || 1))
  switch (rule.frequency) {
    case 'weekly':
      return n === 1 ? 'Cada semana' : `Cada ${n} semanas`
    case 'monthly':
      return n === 1 ? 'Cada mes' : n === 3 ? 'Cada trimestre' : `Cada ${n} meses`
    case 'yearly':
      return n === 1 ? 'Cada año' : `Cada ${n} años`
    case 'days':
      return n === 1 ? 'Cada día' : `Cada ${n} días`
  }
}

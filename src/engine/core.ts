import type { Cents, DataSet, Debt, Goal, GoalEntry, ISODate, Recurring, Settings, Transaction } from '../db/types'
import { addDays, diffDays, monthsBetween, nextPeriod, periodFor, previousPeriod, type Period, utc } from './dates'
import { monthlyEquivalent, pendingOccurrences } from './recurring'

// ============================================================
// Clasificación de movimientos
// ============================================================

/** Gasto "del día a día": no es un recurrente ni se paga con dinero apartado de una meta. */
export function isVariableExpense(t: Transaction): boolean {
  return t.type === 'expense' && !t.recurringId && !t.goalId
}

export function isEarnedIncome(t: Transaction): boolean {
  return t.type === 'income' && (t.incomeSource === 'salary' || t.incomeSource === 'freelance')
}

/** Efecto de un movimiento sobre una cuenta concreta. */
export function effectOn(t: Transaction, accountId: string): Cents {
  switch (t.type) {
    case 'expense':
      return t.accountId === accountId ? -t.amount : 0
    case 'income':
      return t.accountId === accountId ? t.amount : 0
    case 'transfer':
      return (t.accountId === accountId ? -t.amount : 0) + (t.toAccountId === accountId ? t.amount : 0)
    case 'adjustment':
    case 'debt':
      return t.accountId === accountId ? t.amount : 0
  }
}

/** Efecto sobre tu dinero total (las transferencias no lo cambian). */
export function effectOnTotal(t: Transaction): Cents {
  switch (t.type) {
    case 'expense':
      return -t.amount
    case 'income':
      return t.amount
    case 'transfer':
      return 0
    case 'adjustment':
    case 'debt':
      return t.amount
  }
}

// ============================================================
// Saldos
// ============================================================

export function accountBalances(ds: Pick<DataSet, 'accounts' | 'transactions'>): Map<string, Cents> {
  const map = new Map<string, Cents>()
  for (const a of ds.accounts) map.set(a.id, a.initialBalance)
  for (const t of ds.transactions) {
    if (t.deletedAt) continue
    if (t.type === 'transfer') {
      map.set(t.accountId, (map.get(t.accountId) ?? 0) - t.amount)
      if (t.toAccountId) map.set(t.toAccountId, (map.get(t.toAccountId) ?? 0) + t.amount)
    } else {
      map.set(t.accountId, (map.get(t.accountId) ?? 0) + effectOnTotal(t))
    }
  }
  return map
}

export function goalBalances(entries: GoalEntry[]): Map<string, Cents> {
  const map = new Map<string, Cents>()
  for (const e of entries) map.set(e.goalId, (map.get(e.goalId) ?? 0) + e.amount)
  return map
}

export interface Totals {
  total: Cents
  setAside: Cents
  free: Cents
}

export function computeTotals(ds: Pick<DataSet, 'accounts' | 'transactions' | 'goalEntries'>): Totals & {
  byAccount: Map<string, Cents>
  byGoal: Map<string, Cents>
} {
  const byAccount = accountBalances(ds)
  const byGoal = goalBalances(ds.goalEntries)
  let total = 0
  for (const v of byAccount.values()) total += v
  let setAside = 0
  for (const v of byGoal.values()) setAside += Math.max(0, v)
  return { total, setAside, free: total - setAside, byAccount, byGoal }
}

/** Lo que queda pendiente de una deuda (positivo = te deben / debes, según dirección). */
export function debtOutstanding(debt: Debt, txs: Transaction[]): Cents {
  let s = 0
  for (const t of txs) if (!t.deletedAt && t.type === 'debt' && t.debtId === debt.id) s += t.amount
  return debt.direction === 'theyOwe' ? -s : s
}

// ============================================================
// Gasto por periodo y ritmo
// ============================================================

export function sumVariable(txs: Transaction[], from: ISODate, to: ISODate, opts: { forPace?: boolean } = {}): Cents {
  let s = 0
  for (const t of txs) {
    if (t.deletedAt || !isVariableExpense(t)) continue
    if (opts.forPace && t.excludeFromPace) continue
    if (t.date >= from && t.date <= to) s += t.amount
  }
  return s
}

export function sumExpenses(txs: Transaction[], from: ISODate, to: ISODate): Cents {
  let s = 0
  for (const t of txs) if (!t.deletedAt && t.type === 'expense' && t.date >= from && t.date <= to) s += t.amount
  return s
}

export function sumIncome(txs: Transaction[], from: ISODate, to: ISODate, onlyEarned = false): Cents {
  let s = 0
  for (const t of txs) {
    if (t.deletedAt || t.type !== 'income') continue
    if (onlyEarned && !isEarnedIncome(t)) continue
    if (t.date >= from && t.date <= to) s += t.amount
  }
  return s
}

export function firstActivityDate(ds: Pick<DataSet, 'transactions' | 'settings'>, today: ISODate): ISODate {
  let first = today
  for (const t of ds.transactions) if (!t.deletedAt && t.date < first) first = t.date
  if (ds.settings.createdAt) {
    const created = new Date(ds.settings.createdAt).toISOString().slice(0, 10)
    if (created < first) first = created
  }
  return first
}

export interface Pace {
  perDay: Cents
  days: number
}

/** Ritmo medio de gasto variable por día (sin compras excepcionales). Null si hay < 7 días de historia. */
export function dailyPace(ds: Pick<DataSet, 'transactions' | 'settings'>, today: ISODate, windowDays = 60): Pace | null {
  const first = firstActivityDate(ds, today)
  const days = Math.min(windowDays, diffDays(first, today))
  if (days < 7) return null
  const total = sumVariable(ds.transactions, addDays(today, -days), addDays(today, -1), { forPace: true })
  if (total === 0) return null // sin gastos apuntados no hay ritmo que medir
  return { perDay: Math.round(total / days), days }
}

// ============================================================
// Ingresos
// ============================================================

/** Ingresos ganados (salario/autónomo) de los últimos N periodos cerrados. */
export function earnedIncomeHistory(ds: Pick<DataSet, 'transactions' | 'settings'>, today: ISODate, n = 6): Cents[] {
  const sd = ds.settings.monthStartDay
  let p = previousPeriod(periodFor(today, sd), sd)
  const first = firstActivityDate(ds, today)
  const out: Cents[] = []
  for (let i = 0; i < n; i++) {
    if (p.end < first) break
    out.push(sumIncome(ds.transactions, p.start, p.end, true))
    p = previousPeriod(p, sd)
  }
  // descarta periodos iniciales sin ningún ingreso (antes de empezar a trabajar)
  while (out.length && out[out.length - 1] === 0) out.pop()
  return out
}

/** Estimación prudente: lo menor entre el 85 % de la media y el percentil 25. */
export function conservativeIncome(history: Cents[]): Cents | null {
  if (history.length < 2) return null
  const mean = history.reduce((a, b) => a + b, 0) / history.length
  const sorted = [...history].sort((a, b) => a - b)
  const p25 = sorted[Math.floor((sorted.length - 1) * 0.25)]
  return Math.round(Math.min(mean * 0.85, p25))
}

/** Ingreso mensual con el que planificar según el modo elegido. */
export function plannedMonthlyEarned(ds: Pick<DataSet, 'transactions' | 'settings'>, today: ISODate): Cents {
  const s = ds.settings
  if (s.incomeMode === 'none') return 0
  if (s.incomeMode === 'fixed') return s.incomeAmount
  return conservativeIncome(earnedIncomeHistory(ds, today)) ?? s.incomeAmount
}

export function recurringMonthly(rules: Recurring[], type: 'expense' | 'income', filter?: (r: Recurring) => boolean): Cents {
  let s = 0
  for (const r of rules) if (r.active && r.type === type && (!filter || filter(r))) s += monthlyEquivalent(r)
  return s
}

// ============================================================
// Metas
// ============================================================

export type GoalState = 'reached' | 'onTrack' | 'tight' | 'atRisk' | 'unfeasible' | 'noDate' | 'paused' | 'done' | 'cancelled'

export interface GoalInfo {
  goal: Goal
  saved: Cents
  remaining: Cents
  pct: number // 0..1
  monthsLeft: number | null
  needed: Cents | null // aportación mensual necesaria para llegar a tiempo
  plan: Cents | null // aportación mensual planificada (tuya o la necesaria)
  pace: Cents // aportación neta mensual real (últimos 90 días)
  rate: Cents // ritmo usado para estimar
  eta: ISODate | null
  state: GoalState
  contributedThisPeriod: Cents
  pendingThisPeriod: Cents // lo que falta aportar este periodo según el plan
}

export function goalNeeded(goal: Goal, saved: Cents, today: ISODate): { monthsLeft: number | null; needed: Cents | null } {
  const remaining = Math.max(0, goal.target - saved)
  if (!goal.targetDate) return { monthsLeft: null, needed: null }
  const monthsLeft = Math.max(0, monthsBetween(today, goal.targetDate))
  if (remaining === 0) return { monthsLeft, needed: 0 }
  const needed = monthsLeft >= 1 ? Math.ceil(remaining / monthsLeft) : remaining
  return { monthsLeft, needed }
}

function goalContributionPace(goal: Goal, entries: GoalEntry[], today: ISODate): Cents {
  const created = new Date(goal.createdAt).toISOString().slice(0, 10)
  const span = Math.max(30, Math.min(90, diffDays(created, today)))
  const from = addDays(today, -span)
  let s = 0
  for (const e of entries) {
    if (e.goalId !== goal.id || e.date < from || e.date > today) continue
    if (e.kind === 'contribution' || e.kind === 'roundup' || e.kind === 'withdrawal') s += e.amount
  }
  return Math.max(0, Math.round((s / span) * 30.4375))
}

export function analyzeGoal(
  goal: Goal,
  ds: Pick<DataSet, 'goalEntries'>,
  balances: Map<string, Cents>,
  today: ISODate,
  period: Period,
  ctx: { capacity: Cents | null; free: Cents },
): GoalInfo {
  const saved = Math.max(0, balances.get(goal.id) ?? 0)
  const remaining = Math.max(0, goal.target - saved)
  const pct = goal.target > 0 ? Math.min(1, saved / goal.target) : 1
  const { monthsLeft, needed } = goalNeeded(goal, saved, today)
  const plan = goal.monthlyPlan ?? needed
  const pace = goalContributionPace(goal, ds.goalEntries, today)
  const created = new Date(goal.createdAt).toISOString().slice(0, 10)
  const young = diffDays(created, today) < 45
  const rate = young ? Math.max(pace, plan ?? 0) : pace
  const eta = remaining === 0 ? today : rate > 0 ? addDays(today, Math.ceil((remaining / rate) * 30.4375)) : null

  let contributed = 0
  for (const e of ds.goalEntries) {
    if (e.goalId !== goal.id || e.date < period.start || e.date > period.end) continue
    if (e.kind === 'contribution' || e.kind === 'roundup' || e.kind === 'withdrawal') contributed += e.amount
  }
  contributed = Math.max(0, contributed)
  const pendingThisPeriod =
    goal.status === 'active' && remaining > 0 && plan ? Math.min(remaining, Math.max(0, plan - contributed)) : 0

  let state: GoalState
  if (goal.status === 'done') state = 'done'
  else if (goal.status === 'cancelled') state = 'cancelled'
  else if (goal.status === 'paused') state = 'paused'
  else if (remaining === 0) state = 'reached'
  else if (needed === null) state = 'noDate'
  // imposible: falta más de lo que tienes libre más lo que te sobrará hasta la fecha
  else if (remaining > Math.max(0, ctx.free) + Math.max(0, ctx.capacity ?? 0) * Math.max(0, monthsLeft ?? 0) && (young || rate < needed)) state = 'unfeasible'
  else if (rate >= needed) state = 'onTrack'
  else if (rate >= needed * 0.8) state = 'tight'
  else {
    const months = Math.max(1, monthsLeft ?? 1)
    const maxMonthly = Math.max(0, ctx.capacity ?? 0) + Math.max(0, ctx.free) / months
    state = needed > maxMonthly ? 'unfeasible' : 'atRisk'
  }

  return { goal, saved, remaining, pct, monthsLeft, needed, plan, pace, rate, eta, state, contributedThisPeriod: contributed, pendingThisPeriod }
}

export const GOAL_STATE_LABEL: Record<GoalState, string> = {
  reached: 'Objetivo alcanzado',
  onTrack: 'Vas a tiempo',
  tight: 'Ajustada',
  atRisk: 'En riesgo',
  unfeasible: 'No llegas así',
  noDate: 'Sin fecha',
  paused: 'Pausada',
  done: 'Cumplida',
  cancelled: 'Cancelada',
}

// ============================================================
// Plan: cuánto puedes gastar
// ============================================================

export interface PlanItem {
  date: ISODate
  amount: Cents
  label: string
  ruleId?: string
}

export interface PlanResult {
  period: Period
  daysLeftInPeriod: number
  windowEnd: ISODate
  daysInWindow: number
  usesHorizon: boolean // sin ingresos: el dinero debe durar hasta planUntil
  free: Cents
  expectedIncome: Cents
  pendingFixed: Cents
  plannedSavings: Cents
  available: Cents // D = libre + ingresos esperados − fijos pendientes − ahorro planificado
  spentToday: Cents
  spentPeriod: Cents
  dailyAllowance: Cents
  remainingToday: Cents
  untilPeriodEnd: Cents // lo que te queda para gastar hasta fin de periodo
  periodBudget: Cents // presupuesto variable total del periodo
  status: 'ok' | 'tight' | 'over'
  incomeItems: PlanItem[]
  fixedItems: PlanItem[]
}

function periodsStartingIn(after: ISODate, until: ISODate, startDay: number): number {
  let n = 0
  let p = nextPeriod(periodFor(after, startDay), startDay)
  while (p.start <= until && n < 600) {
    n++
    p = nextPeriod(p, startDay)
  }
  return n
}

export function defaultHorizon(today: ISODate): ISODate {
  return addDays(today, 89)
}

export function computePlan(
  ds: DataSet,
  today: ISODate,
  totals: Totals,
  goals: GoalInfo[],
): PlanResult {
  const s: Settings = ds.settings
  const sd = s.monthStartDay
  const period = periodFor(today, sd)
  const daysLeftInPeriod = diffDays(today, period.end) + 1
  const usesHorizon = s.incomeMode === 'none'
  let windowEnd = period.end
  if (usesHorizon) {
    const h = s.planUntil && s.planUntil > today ? s.planUntil : defaultHorizon(today)
    windowEnd = h > period.end ? h : period.end
  }
  const daysInWindow = diffDays(today, windowEnd) + 1

  // Ingresos esperados
  const incomeItems: PlanItem[] = []
  for (const r of ds.recurring) {
    if (!r.active || r.type !== 'income') continue
    for (const d of pendingOccurrences(r, windowEnd)) incomeItems.push({ date: d, amount: r.amount, label: r.name, ruleId: r.id })
  }
  if (s.incomeMode !== 'none') {
    const monthly = plannedMonthlyEarned(ds, today)
    const received = sumIncome(ds.transactions, period.start, period.end, true)
    const pendingNow = Math.max(0, monthly - received)
    if (pendingNow > 0) incomeItems.push({ date: period.end, amount: pendingNow, label: 'Ingresos previstos' })
    const more = periodsStartingIn(today, windowEnd, sd)
    for (let i = 0; i < more; i++) incomeItems.push({ date: windowEnd, amount: monthly, label: 'Ingresos previstos' })
  }
  const expectedIncome = incomeItems.reduce((a, b) => a + b.amount, 0)

  // Gastos fijos pendientes
  const fixedItems: PlanItem[] = []
  for (const r of ds.recurring) {
    if (!r.active || r.type !== 'expense') continue
    for (const d of pendingOccurrences(r, windowEnd)) fixedItems.push({ date: d, amount: r.amount, label: r.name, ruleId: r.id })
  }
  fixedItems.sort((a, b) => (a.date < b.date ? -1 : 1))
  const pendingFixed = fixedItems.reduce((a, b) => a + b.amount, 0)

  // Ahorro planificado
  const futurePeriods = periodsStartingIn(today, windowEnd, sd)
  let plannedSavings = 0
  for (const g of goals) {
    if (g.goal.status !== 'active' || g.remaining <= 0) continue
    const future = (g.plan ?? 0) * futurePeriods
    plannedSavings += Math.min(g.remaining, g.pendingThisPeriod + future)
  }

  const available = totals.free + expectedIncome - pendingFixed - plannedSavings
  let spentToday = 0
  for (const t of ds.transactions) if (!t.deletedAt && isVariableExpense(t) && t.date === today) spentToday += t.amount
  const spentPeriod = sumVariable(ds.transactions, period.start, today)

  const base = available + spentToday
  const dailyAllowance = Math.max(0, Math.floor(base / daysInWindow))
  const remainingToday = dailyAllowance - spentToday
  const untilPeriodEnd = usesHorizon ? dailyAllowance * daysLeftInPeriod - spentToday : available
  const periodBudget = spentPeriod - spentToday + (usesHorizon ? dailyAllowance * daysLeftInPeriod : base)

  let status: PlanResult['status'] = 'ok'
  if (base < 0 || remainingToday < 0) status = 'over'
  else if (remainingToday < dailyAllowance * 0.2) status = 'tight'

  return {
    period,
    daysLeftInPeriod,
    windowEnd,
    daysInWindow,
    usesHorizon,
    free: totals.free,
    expectedIncome,
    pendingFixed,
    plannedSavings,
    available,
    spentToday,
    spentPeriod,
    dailyAllowance,
    remainingToday,
    untilPeriodEnd,
    periodBudget: Math.max(0, periodBudget),
    status,
    incomeItems,
    fixedItems,
  }
}

// ============================================================
// Capacidad de ahorro y autonomía
// ============================================================

export interface CapacityResult {
  monthlyIncome: Cents
  monthlyFixed: Cents
  monthlyVariable: Cents | null
  capacity: Cents | null // lo que te sobra al mes (negativo = gastas más de lo que entra)
  runwayDays: number | null // con ingresos insuficientes: días que dura tu dinero libre
}

export function computeCapacity(ds: DataSet, today: ISODate, free: Cents, pace: Pace | null): CapacityResult {
  const monthlyIncome = plannedMonthlyEarned(ds, today) + recurringMonthly(ds.recurring, 'income')
  const monthlyFixed = recurringMonthly(ds.recurring, 'expense')
  const monthlyVariable = pace ? Math.round(pace.perDay * 30.4375) : null
  const capacity = monthlyVariable === null && monthlyIncome === 0 && monthlyFixed === 0 ? null : monthlyIncome - monthlyFixed - (monthlyVariable ?? 0)
  let runwayDays: number | null = null
  // solo con ritmo real de gasto: sin él, la autonomía saldría inflada
  if (pace && capacity !== null && capacity < 0) runwayDays = free > 0 ? Math.floor(free / (-capacity / 30.4375)) : 0
  return { monthlyIncome, monthlyFixed, monthlyVariable, capacity, runwayDays }
}

// ============================================================
// Historial mensual
// ============================================================

export interface PeriodSummary {
  period: Period
  income: Cents
  expense: Cents
  variable: Cents
  net: Cents
}

export function periodHistory(ds: DataSet, today: ISODate, n = 6): PeriodSummary[] {
  const sd = ds.settings.monthStartDay
  let p = periodFor(today, sd)
  const out: PeriodSummary[] = []
  for (let i = 0; i < n; i++) {
    const income = sumIncome(ds.transactions, p.start, p.end)
    const expense = sumExpenses(ds.transactions, p.start, p.end)
    out.unshift({ period: p, income, expense, variable: sumVariable(ds.transactions, p.start, p.end), net: income - expense })
    p = previousPeriod(p, sd)
  }
  return out
}

/** Dinero total al final de cada día, para la gráfica de evolución. */
export function netWorthSeries(ds: DataSet, from: ISODate, to: ISODate, points = 30): { date: ISODate; total: Cents }[] {
  const initial = ds.accounts.reduce((a, b) => a + b.initialBalance, 0)
  const txs = ds.transactions.filter((t) => !t.deletedAt).sort((a, b) => (a.date < b.date ? -1 : 1))
  const span = Math.max(1, diffDays(from, to))
  const step = Math.max(1, Math.round(span / points))
  const out: { date: ISODate; total: Cents }[] = []
  let total = initial
  let i = 0
  for (let d = from; d <= to; d = addDays(d, step)) {
    while (i < txs.length && txs[i].date <= d) total += effectOnTotal(txs[i++])
    out.push({ date: d, total })
  }
  const last = out[out.length - 1]
  if (!last || last.date !== to) {
    while (i < txs.length && txs[i].date <= to) total += effectOnTotal(txs[i++])
    out.push({ date: to, total })
  }
  return out
}

export function daysBetweenTimestamps(a: number, b: number): number {
  return Math.floor((b - a) / 86_400_000)
}

export function isoFromTimestamp(ts: number): ISODate {
  const d = new Date(ts)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export { utc }

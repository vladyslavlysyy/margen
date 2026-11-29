import type { Category, Cents, DataSet, Goal, ISODate, Recurring } from '../db/types'
import { type GoalInfo, sumVariable, recurringMonthly, plannedMonthlyEarned, computeTotals } from './core'
import { addDays, diffDays, monthsBetween, periodFor, previousPeriod } from './dates'
import { formatMoney, splitProportional } from './money'
import { monthlyEquivalent } from './recurring'

// ============================================================
// Gasto por categoría
// ============================================================

export interface CategoryStat {
  category: Category
  spent: Cents // este periodo
  budget: Cents | null
  prevAvg: Cents // media de los 3 periodos anteriores
  pct: number | null // spent / budget
}

export function categoryStats(ds: DataSet, today: ISODate): CategoryStat[] {
  const sd = ds.settings.monthStartDay
  const period = periodFor(today, sd)
  const prev: { start: ISODate; end: ISODate }[] = []
  let p = previousPeriod(period, sd)
  for (let i = 0; i < 3; i++) {
    prev.push(p)
    p = previousPeriod(p, sd)
  }
  const spent = new Map<string, Cents>()
  const prevSum = new Map<string, Cents>()
  const prevCount = new Map<string, Set<number>>()
  for (const t of ds.transactions) {
    if (t.deletedAt || t.type !== 'expense' || t.goalId || !t.categoryId) continue
    if (t.date >= period.start && t.date <= period.end) spent.set(t.categoryId, (spent.get(t.categoryId) ?? 0) + t.amount)
    prev.forEach((pp, i) => {
      if (t.date >= pp.start && t.date <= pp.end) {
        prevSum.set(t.categoryId!, (prevSum.get(t.categoryId!) ?? 0) + t.amount)
        const set = prevCount.get(t.categoryId!) ?? new Set<number>()
        set.add(i)
        prevCount.set(t.categoryId!, set)
      }
    })
  }
  // los periodos con datos de cualquier categoría cuentan para la media
  const periodsWithData = new Set<number>()
  for (const set of prevCount.values()) for (const i of set) periodsWithData.add(i)
  const n = Math.max(1, periodsWithData.size)
  return ds.categories
    .filter((c) => !c.archived)
    .map((c) => {
      const s = spent.get(c.id) ?? 0
      return {
        category: c,
        spent: s,
        budget: c.monthlyBudget,
        prevAvg: Math.round((prevSum.get(c.id) ?? 0) / n),
        pct: c.monthlyBudget ? s / c.monthlyBudget : null,
      }
    })
}

// ============================================================
// Palancas para llegar a una meta
// ============================================================

export interface Lever {
  kind: 'postpone' | 'raise' | 'cutCategory' | 'pauseSubscription' | 'lowerTarget' | 'priority'
  title: string
  detail: string
  monthly?: Cents
  daysGained?: number
  targetId?: string
}

function etaWith(remaining: Cents, rate: Cents, today: ISODate): ISODate | null {
  return rate > 0 ? addDays(today, Math.ceil((remaining / rate) * 30.4375)) : null
}

export function goalLevers(info: GoalInfo, ds: DataSet, today: ISODate, cats: CategoryStat[], mode: string): Lever[] {
  if (info.remaining <= 0 || info.goal.status !== 'active') return []
  const out: Lever[] = []
  const baseEta = etaWith(info.remaining, info.rate, today)
  const gain = (extra: Cents) => {
    const e = etaWith(info.remaining, info.rate + extra, today)
    if (!e) return undefined
    if (!baseEta) return undefined
    return Math.max(0, diffDays(e, baseEta))
  }

  if (info.needed !== null && info.rate < info.needed) {
    out.push({
      kind: 'raise',
      title: `Aporta ${formatMoney(info.needed)} al mes`,
      detail: info.rate > 0 ? `Ahora vas a ${formatMoney(info.rate)} al mes.` : 'Aún no tienes un ritmo de aportación.',
      monthly: info.needed - info.rate,
    })
    if (baseEta && info.goal.targetDate) {
      out.push({ kind: 'postpone', title: `Mueve la fecha al ${baseEta.split('-').reverse().join('/')}`, detail: 'Es cuando llegas a tu ritmo actual.' })
    }
    if (info.monthsLeft !== null) {
      const reachable = info.saved + Math.floor(info.rate * Math.max(0, info.monthsLeft))
      if (reachable > info.saved && reachable < info.goal.target) {
        out.push({ kind: 'lowerTarget', title: `Baja el objetivo a ${formatMoney(reachable, { decimals: 'none' })}`, detail: 'Es lo que reúnes a tiempo a tu ritmo actual.' })
      }
    }
  }

  const cutCandidates = cats
    .filter((c) => c.category.kind !== 'essential' && c.prevAvg > 0 && c.spent > c.prevAvg * 1.1 && c.spent - c.prevAvg >= 500)
    .sort((a, b) => b.spent - b.prevAvg - (a.spent - a.prevAvg))
    .slice(0, 2)
  for (const c of cutCandidates) {
    const m = c.spent - c.prevAvg
    out.push({
      kind: 'cutCategory',
      title: `Vuelve a tu media en ${c.category.name}`,
      detail: `Este mes llevas ${formatMoney(m, { decimals: 'none' })} más de lo habitual.`,
      monthly: m,
      daysGained: gain(m),
      targetId: c.category.id,
    })
  }

  const subs = ds.recurring
    .filter((r) => r.active && r.type === 'expense' && r.subscription && !r.essential)
    .sort((a, b) => monthlyEquivalent(b) - monthlyEquivalent(a))
    .slice(0, 2)
  for (const r of subs) {
    const m = monthlyEquivalent(r)
    out.push({
      kind: 'pauseSubscription',
      title: `Pausa ${r.name}`,
      detail: `Ahorras ${formatMoney(m)} al mes (${formatMoney(m * 12, { decimals: 'none' })} al año).`,
      monthly: m,
      daysGained: gain(m),
      targetId: r.id,
    })
  }

  if (mode === 'cascade' && info.goal.priority > 0) {
    out.push({ kind: 'priority', title: 'Súbela de prioridad', detail: 'En el reparto por prioridad recibe dinero antes que las demás.' })
  }
  return out
}

// ============================================================
// Asistente de tope de gasto: "quiero ahorrar X para tal fecha"
// ============================================================

export interface CapPlan {
  months: number
  neededMonthly: Cents
  monthlyIncome: Cents
  monthlyFixed: Cents
  otherGoalsMonthly: Cents
  freeShare: Cents // parte de tu dinero libre que se reparte por mes
  variableCap: Cents // lo máximo que puedes gastar al mes en el día a día
  feasible: boolean
  perCategory: { categoryId: string; amount: Cents; essential: boolean }[]
  essentialsFloor: Cents
}

export function capForGoal(ds: DataSet, today: ISODate, target: Cents, saved: Cents, deadline: ISODate, excludeGoalId?: string, otherGoals: GoalInfo[] = []): CapPlan {
  const months = Math.max(1, monthsBetween(today, deadline))
  const remaining = Math.max(0, target - saved)
  const neededMonthly = Math.ceil(remaining / months)
  const monthlyIncome = plannedMonthlyEarned(ds, today) + recurringMonthly(ds.recurring, 'income')
  const monthlyFixed = recurringMonthly(ds.recurring, 'expense')
  const otherGoalsMonthly = otherGoals
    .filter((g) => g.goal.id !== excludeGoalId && g.goal.status === 'active' && g.remaining > 0)
    .reduce((a, g) => a + (g.plan ?? 0), 0)
  const { free } = computeTotals(ds)
  const freeShare = Math.max(0, Math.floor(free / months))
  const variableCap = monthlyIncome + freeShare - monthlyFixed - otherGoalsMonthly - neededMonthly

  // historial por categoría (3 periodos)
  const sd = ds.settings.monthStartDay
  let p = previousPeriod(periodFor(today, sd), sd)
  const hist = new Map<string, Cents>()
  let periods = 0
  for (let i = 0; i < 3; i++) {
    let any = false
    for (const t of ds.transactions) {
      if (t.deletedAt || t.type !== 'expense' || t.recurringId || t.goalId || !t.categoryId) continue
      if (t.date >= p.start && t.date <= p.end) {
        hist.set(t.categoryId, (hist.get(t.categoryId) ?? 0) + t.amount)
        any = true
      }
    }
    if (any) periods++
    p = previousPeriod(p, sd)
  }
  const cats = ds.categories.filter((c) => !c.archived)
  const avg = (id: string) => (periods ? Math.round((hist.get(id) ?? 0) / periods) : 0)
  const essentials = cats.filter((c) => c.kind === 'essential')
  const others = cats.filter((c) => c.kind !== 'essential')
  const essentialsFloor = essentials.reduce((a, c) => a + avg(c.id), 0)
  const cap = Math.max(0, variableCap)
  let perCategory: CapPlan['perCategory'] = []

  if (periods > 0 && essentialsFloor + others.reduce((a, c) => a + avg(c.id), 0) > 0) {
    // esenciales: su media (si cabe); el resto se reparte entre las demás según su peso histórico
    const essScale = essentialsFloor > cap ? cap / essentialsFloor : 1
    const essParts = essentials.map((c) => ({ categoryId: c.id, amount: Math.floor(avg(c.id) * essScale), essential: true }))
    const essUsed = essParts.reduce((a, b) => a + b.amount, 0)
    const restBudget = Math.max(0, cap - essUsed)
    const weights = others.map((c) => avg(c.id))
    const parts = weights.some((w) => w > 0) ? splitProportional(restBudget, weights) : splitProportional(restBudget, others.map(() => 1))
    perCategory = [...essParts, ...others.map((c, i) => ({ categoryId: c.id, amount: parts[i], essential: false }))]
  } else {
    // sin historial: 60 % esenciales, 25 % variables, 15 % ocio
    const groups: [typeof cats, number][] = [
      [essentials, 0.6],
      [cats.filter((c) => c.kind === 'variable'), 0.25],
      [cats.filter((c) => c.kind === 'leisure'), 0.15],
    ]
    for (const [list, share] of groups) {
      if (!list.length) continue
      const parts = splitProportional(Math.floor(cap * share), list.map(() => 1))
      list.forEach((c, i) => perCategory.push({ categoryId: c.id, amount: parts[i], essential: c.kind === 'essential' }))
    }
  }
  return {
    months,
    neededMonthly,
    monthlyIncome,
    monthlyFixed,
    otherGoalsMonthly,
    freeShare,
    variableCap,
    feasible: variableCap >= essentialsFloor && variableCap > 0,
    perCategory,
    essentialsFloor,
  }
}

// ============================================================
// Impacto de un gasto en tu meta principal
// ============================================================

export function spendImpact(amount: Cents, goals: GoalInfo[]): { goal: Goal; days: number } | null {
  const g = goals
    .filter((x) => x.goal.status === 'active' && x.remaining > 0 && x.rate > 0)
    .sort((a, b) => a.goal.priority - b.goal.priority)[0]
  if (!g) return null
  const days = Math.round((amount / g.rate) * 30.4375)
  if (days < 1) return null
  return { goal: g.goal, days }
}

/** ¿Cuándo podrías comprar algo sin tocar tus metas? */
export function affordability(price: Cents, untilPeriodEnd: Cents, capacity: Cents | null, today: ISODate): { now: boolean; date: ISODate | null } {
  if (price <= Math.max(0, untilPeriodEnd)) return { now: true, date: today }
  if (!capacity || capacity <= 0) return { now: false, date: null }
  const missing = price - Math.max(0, untilPeriodEnd)
  return { now: false, date: addDays(today, Math.ceil((missing / capacity) * 30.4375)) }
}

/** Gastos variables de un periodo anterior que no llegaste a gastar (para sugerir ahorrarlos). */
export function lastPeriodLeftover(ds: DataSet, today: ISODate, lastBudget: Cents | null): Cents | null {
  if (!lastBudget) return null
  const sd = ds.settings.monthStartDay
  const prev = previousPeriod(periodFor(today, sd), sd)
  const spent = sumVariable(ds.transactions, prev.start, prev.end)
  return lastBudget - spent
}

export function normalizeName(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]/g, '')
}

export function duplicateSubscriptions(rules: Recurring[]): [Recurring, Recurring][] {
  const subs = rules.filter((r) => r.active && r.type === 'expense')
  const out: [Recurring, Recurring][] = []
  for (let i = 0; i < subs.length; i++)
    for (let j = i + 1; j < subs.length; j++)
      if (normalizeName(subs[i].name) && normalizeName(subs[i].name) === normalizeName(subs[j].name)) out.push([subs[i], subs[j]])
  return out
}

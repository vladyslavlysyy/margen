import type { AllocationMode, Cents, DataSet, Frequency, ISODate, Recurring, Transaction } from '../db/types'
import type { GoalInfo } from './core'
import { addDays } from './dates'
import { splitProportional } from './money'
import { monthlyEquivalent } from './recurring'
import { computeSnapshot } from './snapshot'

export interface ScenarioRecurring {
  name: string
  type: 'expense' | 'income'
  amount: Cents
  frequency: Frequency
  every: number
}

export interface Scenario {
  newRecurring: ScenarioRecurring[]
  pauseRecurringIds: string[]
  categoryMonthlyDelta: Record<string, Cents> // + gastar más, − gastar menos
  extraMonthlyToGoals: Cents
  incomeMonthlyDelta: Cents
  oneOff: Cents // compra puntual hoy
}

export const EMPTY_SCENARIO: Scenario = {
  newRecurring: [],
  pauseRecurringIds: [],
  categoryMonthlyDelta: {},
  extraMonthlyToGoals: 0,
  incomeMonthlyDelta: 0,
  oneOff: 0,
}

export interface ScenarioMetrics {
  dailyAllowance: Cents
  untilPeriodEnd: Cents
  capacity: Cents | null
  runwayDays: number | null
  goals: { id: string; name: string; rate: Cents; eta: ISODate | null; targetDate: ISODate | null }[]
}

export interface ScenarioResult {
  before: ScenarioMetrics
  after: ScenarioMetrics
  monthlyDelta: Cents // cambio en lo que te sobra al mes
}

function distributeDelta(goals: GoalInfo[], delta: Cents, mode: AllocationMode): Map<string, Cents> {
  const active = goals.filter((g) => g.goal.status === 'active' && g.remaining > 0).sort((a, b) => a.goal.priority - b.goal.priority)
  const out = new Map<string, Cents>(active.map((g) => [g.goal.id, 0]))
  if (!active.length || delta === 0) return out
  if (mode === 'cascade') {
    if (delta > 0) out.set(active[0].goal.id, delta)
    else {
      // si sobra menos, lo nota primero la meta menos prioritaria
      let left = -delta
      for (const g of [...active].reverse()) {
        const take = Math.min(left, g.rate)
        out.set(g.goal.id, -take)
        left -= take
        if (left <= 0) break
      }
    }
  } else {
    const parts = splitProportional(Math.abs(delta), active.map((g) => g.remaining))
    active.forEach((g, i) => out.set(g.goal.id, Math.sign(delta) * parts[i]))
  }
  return out
}

function metricsOf(ds: DataSet, today: ISODate, extraRate?: Map<string, Cents>, capacityAdj = 0, baseRates?: Map<string, Cents>): ScenarioMetrics {
  const s = computeSnapshot(ds, today)
  const capacity = s.capacity.capacity === null && capacityAdj === 0 ? null : (s.capacity.capacity ?? 0) + capacityAdj
  let runwayDays: number | null = null
  if (capacity !== null && capacity < 0) runwayDays = s.totals.free > 0 ? Math.floor(s.totals.free / (-capacity / 30.4375)) : 0
  return {
    dailyAllowance: s.plan.dailyAllowance,
    untilPeriodEnd: s.plan.untilPeriodEnd,
    capacity,
    runwayDays,
    goals: s.goals
      .filter((g) => g.goal.status === 'active' && g.remaining > 0)
      .map((g) => {
        const rate = Math.max(0, (baseRates?.get(g.goal.id) ?? g.rate) + (extraRate?.get(g.goal.id) ?? 0))
        return {
          id: g.goal.id,
          name: g.goal.name,
          rate,
          eta: rate > 0 ? addDays(today, Math.ceil((g.remaining / rate) * 30.4375)) : null,
          targetDate: g.goal.targetDate,
        }
      }),
  }
}

export function runScenario(ds: DataSet, today: ISODate, sc: Scenario): ScenarioResult {
  const before = metricsOf(ds, today)

  const recurring: Recurring[] = ds.recurring.map((r) => (sc.pauseRecurringIds.includes(r.id) ? { ...r, active: false } : r))
  sc.newRecurring.forEach((n, i) => {
    if (n.amount <= 0) return
    recurring.push({
      id: `sim-${i}`,
      name: n.name || 'Simulado',
      type: n.type,
      amount: n.amount,
      frequency: n.frequency,
      every: n.every,
      anchorDate: today,
      nextDate: today,
      endDate: null,
      accountId: ds.accounts[0]?.id ?? '',
      categoryId: null,
      incomeSource: null,
      essential: false,
      subscription: true,
      active: true,
      autoConfirm: true,
      previousAmount: null,
      createdAt: Date.now(),
    })
  })
  if (sc.incomeMonthlyDelta) {
    recurring.push({
      id: 'sim-income',
      name: 'Cambio de ingresos',
      type: sc.incomeMonthlyDelta > 0 ? 'income' : 'expense',
      amount: Math.abs(sc.incomeMonthlyDelta),
      frequency: 'monthly',
      every: 1,
      anchorDate: today,
      nextDate: today,
      endDate: null,
      accountId: ds.accounts[0]?.id ?? '',
      categoryId: null,
      incomeSource: null,
      essential: true,
      subscription: false,
      active: true,
      autoConfirm: true,
      previousAmount: null,
      createdAt: Date.now(),
    })
  }
  const transactions: Transaction[] = [...ds.transactions]
  if (sc.oneOff > 0) {
    transactions.push({
      id: 'sim-oneoff',
      date: today,
      createdAt: Date.now(),
      type: 'adjustment',
      amount: -sc.oneOff,
      accountId: ds.accounts[0]?.id ?? '',
      note: 'Compra simulada',
    })
  }
  const before0 = computeSnapshot(ds, today)
  let goals = ds.goals
  if (sc.extraMonthlyToGoals > 0) {
    const extra = distributeDelta(before0.goals, sc.extraMonthlyToGoals, ds.settings.allocationMode === 'cascade' ? 'cascade' : 'proportional')
    goals = ds.goals.map((g) => {
      const add = extra.get(g.id)
      if (!add) return g
      const info = before0.goalById.get(g.id)
      return { ...g, monthlyPlan: (info?.plan ?? 0) + add }
    })
  }
  const after: DataSet = { ...ds, recurring, transactions, goals }

  const categoryDelta = Object.values(sc.categoryMonthlyDelta).reduce((a, b) => a + b, 0)
  const recurringDelta =
    sc.newRecurring.reduce((a, n) => a + (n.amount > 0 ? (n.type === 'income' ? 1 : -1) * monthlyEquivalent(n) : 0), 0) +
    ds.recurring.filter((r) => sc.pauseRecurringIds.includes(r.id) && r.active).reduce((a, r) => a + (r.type === 'expense' ? 1 : -1) * monthlyEquivalent(r), 0)
  const monthlyDelta = recurringDelta + sc.incomeMonthlyDelta - categoryDelta
  const rateDelta = distributeDelta(before0.goals, monthlyDelta + sc.extraMonthlyToGoals, ds.settings.allocationMode === 'cascade' ? 'cascade' : 'proportional')
  const baseRates = new Map(before0.goals.map((g) => [g.goal.id, g.rate]))
  const afterMetrics = metricsOf(after, today, rateDelta, -categoryDelta, baseRates)
  return { before, after: afterMetrics, monthlyDelta }
}

import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, type DataSet, type Goal, type Recurring, type Transaction } from '../db/types'
import { allocate } from './allocate'
import { capForGoal, spendImpact } from './advice'
import { accountBalances, analyzeGoal, computeTotals, conservativeIncome, dailyPace, debtOutstanding } from './core'
import { addDays, addMonths, diffDays, periodFor } from './dates'
import { formatMoney, keypadPress, keypadToCents, parseMoney, splitProportional } from './money'
import { firstOnOrAfter, monthlyEquivalent, pendingOccurrences } from './recurring'
import { runScenario, EMPTY_SCENARIO } from './simulate'
import { computeSnapshot } from './snapshot'

const TODAY = '2026-11-10'
const ts = (iso: string) => Date.parse(iso + 'T12:00:00Z')

function baseDS(over: Partial<DataSet> = {}): DataSet {
  return {
    accounts: [
      { id: 'cash', name: 'Efectivo', type: 'cash', initialBalance: 10000, color: '', icon: '', archived: false, order: 0, createdAt: ts('2026-08-01') },
      { id: 'card', name: 'Tarjeta', type: 'card', initialBalance: 80000, color: '', icon: '', archived: false, order: 1, createdAt: ts('2026-08-01') },
    ],
    categories: [
      { id: 'food', name: 'Comida', icon: '', color: '', kind: 'essential', monthlyBudget: null, order: 0, archived: false },
      { id: 'fun', name: 'Ocio', icon: '', color: '', kind: 'leisure', monthlyBudget: null, order: 1, archived: false },
    ],
    transactions: [],
    goals: [],
    goalEntries: [],
    recurring: [],
    debts: [],
    wishlist: [],
    templates: [],
    settings: { ...DEFAULT_SETTINGS, onboardingDone: true, createdAt: ts('2026-08-01') },
    ...over,
  }
}

let n = 0
function tx(p: Partial<Transaction>): Transaction {
  return { id: `t${n++}`, date: TODAY, createdAt: ts(p.date ?? TODAY), type: 'expense', amount: 0, accountId: 'card', note: '', ...p }
}

function rule(p: Partial<Recurring>): Recurring {
  return {
    id: `r${n++}`,
    name: 'Regla',
    type: 'expense',
    amount: 1000,
    frequency: 'monthly',
    every: 1,
    anchorDate: '2026-01-15',
    nextDate: '2026-11-15',
    endDate: null,
    accountId: 'card',
    categoryId: null,
    incomeSource: null,
    essential: false,
    subscription: false,
    active: true,
    autoConfirm: true,
    previousAmount: null,
    createdAt: ts('2026-01-15'),
    ...p,
  }
}

function goal(p: Partial<Goal>): Goal {
  return {
    id: `g${n++}`,
    name: 'Meta',
    icon: '',
    color: '',
    target: 50000,
    targetDate: null,
    priority: 0,
    status: 'active',
    monthlyPlan: null,
    note: '',
    createdAt: ts('2026-06-01'),
    completedAt: null,
    ...p,
  }
}

describe('dinero', () => {
  it('formatea en español con miles y céntimos', () => {
    expect(formatMoney(125040)).toBe('1.250,40 €')
    expect(formatMoney(1200)).toBe('12 €')
    expect(formatMoney(1200, { decimals: 'always' })).toBe('12,00 €')
    expect(formatMoney(-599)).toBe('−5,99 €')
    expect(formatMoney(123456789)).toBe('1.234.567,89 €')
  })
  it('entiende importes escritos de muchas formas', () => {
    expect(parseMoney('12,5')).toBe(1250)
    expect(parseMoney('12.50')).toBe(1250)
    expect(parseMoney('1.250,40 €')).toBe(125040)
    expect(parseMoney('1.250')).toBe(125000)
    expect(parseMoney('0,07')).toBe(7)
    expect(parseMoney('abc')).toBeNull()
    expect(parseMoney('1,234')).toBeNull()
  })
  it('teclado numérico', () => {
    let t = ''
    for (const k of ['1', '2', ',', '5', '0', '9']) t = keypadPress(t, k)
    expect(t).toBe('12,50')
    expect(keypadToCents(t)).toBe(1250)
    expect(keypadPress('0', '5')).toBe('5')
    expect(keypadPress('', ',')).toBe('0,')
  })
  it('reparto proporcional sin perder céntimos', () => {
    const parts = splitProportional(1000, [1, 1, 1])
    expect(parts.reduce((a, b) => a + b, 0)).toBe(1000)
    expect(Math.max(...parts) - Math.min(...parts)).toBeLessThanOrEqual(1)
  })
})

describe('fechas', () => {
  it('periodo con inicio el día 25', () => {
    expect(periodFor('2026-11-10', 25)).toEqual({ start: '2026-10-25', end: '2026-11-24' })
    expect(periodFor('2026-11-25', 25)).toEqual({ start: '2026-11-25', end: '2026-12-24' })
    expect(periodFor('2026-01-03', 1)).toEqual({ start: '2026-01-01', end: '2026-01-31' })
  })
  it('sumar meses respeta fin de mes', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28')
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29')
    expect(diffDays('2026-11-10', '2026-12-10')).toBe(30)
  })
})

describe('recurrentes', () => {
  it('mensual el día 31 cae en el último día de meses cortos', () => {
    const r = rule({ anchorDate: '2026-01-31', nextDate: '2026-02-28' })
    expect(firstOnOrAfter(r, '2026-02-01')).toBe('2026-02-28')
    expect(firstOnOrAfter(r, '2026-03-01')).toBe('2026-03-31')
    expect(pendingOccurrences(r, '2026-05-31')).toEqual(['2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31'])
  })
  it('incluye atrasados y respeta fecha fin', () => {
    const r = rule({ anchorDate: '2026-09-01', nextDate: '2026-10-01', endDate: '2026-11-30' })
    expect(pendingOccurrences(r, '2027-01-31')).toEqual(['2026-10-01', '2026-11-01'])
  })
  it('equivalente mensual', () => {
    expect(monthlyEquivalent({ amount: 1000, frequency: 'weekly', every: 1 })).toBe(4333)
    expect(monthlyEquivalent({ amount: 12000, frequency: 'yearly', every: 1 })).toBe(1000)
  })
})

describe('saldos', () => {
  it('gastos, ingresos, transferencias, ajustes y deudas', () => {
    const ds = baseDS({
      transactions: [
        tx({ type: 'expense', amount: 1500, accountId: 'cash' }),
        tx({ type: 'income', amount: 5000, accountId: 'card', incomeSource: 'gift' }),
        tx({ type: 'transfer', amount: 2000, accountId: 'card', toAccountId: 'cash' }),
        tx({ type: 'adjustment', amount: -300, accountId: 'cash' }),
        tx({ type: 'debt', amount: -1000, accountId: 'cash', debtId: 'd1' }),
        tx({ type: 'expense', amount: 99999, accountId: 'card', deletedAt: Date.now() }),
      ],
    })
    const b = accountBalances(ds)
    expect(b.get('cash')).toBe(10000 - 1500 + 2000 - 300 - 1000)
    expect(b.get('card')).toBe(80000 + 5000 - 2000)
    expect(debtOutstanding({ id: 'd1', person: 'Ana', direction: 'theyOwe', note: '', createdAt: 0, closed: false }, ds.transactions)).toBe(1000)
  })
  it('apartado en metas reduce el dinero libre, no el total', () => {
    const g = goal({})
    const ds = baseDS({ goals: [g], goalEntries: [{ id: 'e', goalId: g.id, date: TODAY, createdAt: 0, amount: 20000, kind: 'contribution', note: '' }] })
    const t = computeTotals(ds)
    expect(t.total).toBe(90000)
    expect(t.setAside).toBe(20000)
    expect(t.free).toBe(70000)
  })
  it('pagar con dinero de una meta no cambia el dinero libre', () => {
    const g = goal({})
    const ds = baseDS({
      goals: [g],
      goalEntries: [
        { id: 'e1', goalId: g.id, date: TODAY, createdAt: 0, amount: 20000, kind: 'contribution', note: '' },
        { id: 'e2', goalId: g.id, date: TODAY, createdAt: 0, amount: -5000, kind: 'spend', note: '' },
      ],
      transactions: [tx({ amount: 5000, goalId: g.id })],
    })
    const t = computeTotals(ds)
    expect(t.free).toBe(70000)
    expect(t.setAside).toBe(15000)
  })
})

describe('plan: cuánto puedes gastar', () => {
  it('sin ingresos: reparte el dinero libre hasta la fecha elegida', () => {
    const ds = baseDS({ settings: { ...baseDS().settings, incomeMode: 'none', planUntil: addDays(TODAY, 99) } })
    const s = computeSnapshot(ds, TODAY)
    expect(s.plan.daysInWindow).toBe(100)
    expect(s.plan.dailyAllowance).toBe(900) // 900 € / 100 días
    expect(s.plan.remainingToday).toBe(900)
    expect(s.plan.status).toBe('ok')
  })
  it('lo gastado hoy baja lo que te queda hoy, no la asignación diaria', () => {
    const settings = { ...baseDS().settings, incomeMode: 'none' as const, planUntil: addDays(TODAY, 99) }
    const ds = baseDS({ settings, transactions: [tx({ amount: 400, categoryId: 'food' })] })
    const s = computeSnapshot(ds, TODAY)
    expect(s.plan.dailyAllowance).toBe(900)
    expect(s.plan.remainingToday).toBe(500)
    expect(s.plan.spentToday).toBe(400)
  })
  it('descuenta gastos fijos pendientes y ahorro planificado', () => {
    const g = goal({ target: 30000, monthlyPlan: 10000 })
    const settings = { ...baseDS().settings, incomeMode: 'none' as const, planUntil: addDays(TODAY, 99) }
    const ds = baseDS({ settings, goals: [g], recurring: [rule({ amount: 1099, nextDate: '2026-11-15' })] })
    const s = computeSnapshot(ds, TODAY)
    // ventana: 10 nov → 17 feb → cobros: 15 nov, 15 dic, 15 ene, 15 feb = 4
    expect(s.plan.pendingFixed).toBe(4 * 1099)
    // ahorro: 100 € este mes + 3 periodos futuros (dic, ene, feb) = 400 → tope 300 (lo que falta)
    expect(s.plan.plannedSavings).toBe(30000)
    expect(s.plan.available).toBe(90000 - 4396 - 30000)
  })
  it('con salario fijo cuenta lo que falta por cobrar este mes', () => {
    const settings = { ...baseDS().settings, incomeMode: 'fixed' as const, incomeAmount: 120000, incomePayDay: 28 }
    const ds = baseDS({ settings })
    const s = computeSnapshot(ds, TODAY)
    expect(s.plan.expectedIncome).toBe(120000)
    expect(s.plan.windowEnd).toBe('2026-11-30')
    const ds2 = baseDS({ settings, transactions: [tx({ type: 'income', amount: 120000, incomeSource: 'salary', date: '2026-11-02' })] })
    expect(computeSnapshot(ds2, TODAY).plan.expectedIncome).toBe(0)
  })
  it('plan en rojo si los fijos superan lo que tienes', () => {
    const settings = { ...baseDS().settings, incomeMode: 'none' as const, planUntil: addDays(TODAY, 30) }
    const ds = baseDS({ settings, recurring: [rule({ amount: 100000, nextDate: '2026-11-15' })] })
    const s = computeSnapshot(ds, TODAY)
    expect(s.plan.status).toBe('over')
    expect(s.plan.dailyAllowance).toBe(0)
    expect(s.insights.some((i) => i.id === 'planNegative')).toBe(true)
  })
})

describe('metas', () => {
  it('aportación necesaria y estado', () => {
    const g = goal({ target: 60000, targetDate: '2027-05-10', createdAt: ts('2026-01-01') })
    const ds = baseDS({ goals: [g] })
    const info = analyzeGoal(g, ds, new Map([[g.id, 0]]), TODAY, periodFor(TODAY), { capacity: 50000, free: 90000 })
    expect(info.needed).toBe(Math.ceil(60000 / (181 / 30.4375)))
    expect(info.state).toBe('atRisk')
  })
  it('ritmo real a partir de aportaciones de 90 días', () => {
    const g = goal({ target: 60000, targetDate: '2027-11-10', createdAt: ts('2026-01-01') })
    const entries = [0, 30, 60].map((d, i) => ({ id: `e${i}`, goalId: g.id, date: addDays(TODAY, -d), createdAt: 0, amount: 5000, kind: 'contribution' as const, note: '' }))
    const ds = baseDS({ goals: [g], goalEntries: entries })
    const info = analyzeGoal(g, ds, new Map([[g.id, 15000]]), TODAY, periodFor(TODAY), { capacity: null, free: 0 })
    expect(info.pace).toBe(Math.round((15000 / 90) * 30.4375))
    expect(info.state).toBe('onTrack')
    expect(info.eta).not.toBeNull()
  })
  it('reparto en cascada y proporcional', () => {
    const g1 = goal({ id: 'a', priority: 0, target: 10000, monthlyPlan: 3000 })
    const g2 = goal({ id: 'b', priority: 1, target: 20000, monthlyPlan: 5000 })
    const ds = baseDS({ goals: [g1, g2] })
    const s = computeSnapshot(ds, TODAY)
    const c = allocate(12000, s.goals, 'cascade')
    // 1.º lo de este mes de cada meta (30 + 50), 2.º lo que sobra a la más prioritaria
    expect(c.find((x) => x.goalId === 'a')!.amount).toBe(7000)
    expect(c.find((x) => x.goalId === 'b')!.amount).toBe(5000)
    const small = allocate(6000, s.goals, 'cascade')
    expect(small.find((x) => x.goalId === 'a')!.amount).toBe(3000)
    expect(small.find((x) => x.goalId === 'b')!.amount).toBe(3000)
    const p = allocate(9000, s.goals, 'proportional')
    expect(p.reduce((a, x) => a + x.amount, 0)).toBe(9000)
    expect(p.find((x) => x.goalId === 'a')!.amount).toBe(3000)
    const big = allocate(50000, s.goals, 'proportional')
    expect(big.reduce((a, x) => a + x.amount, 0)).toBe(30000) // no da más de lo que falta
  })
})

describe('ingresos variables', () => {
  it('estimación prudente', () => {
    expect(conservativeIncome([100000])).toBeNull()
    expect(conservativeIncome([100000, 100000, 100000])).toBe(85000)
    expect(conservativeIncome([50000, 150000, 100000, 100000])).toBe(50000)
  })
})

describe('ritmo y simulador', () => {
  it('ritmo diario ignora compras excepcionales', () => {
    const txs = Array.from({ length: 30 }, (_, i) => tx({ amount: 1000, date: addDays(TODAY, -(i + 1)), categoryId: 'food' }))
    txs.push(tx({ amount: 50000, date: addDays(TODAY, -3), excludeFromPace: true }))
    const ds = baseDS({ transactions: txs, settings: { ...baseDS().settings, createdAt: ts('2026-10-11') } })
    const pace = dailyPace(ds, TODAY)!
    expect(pace.days).toBe(30)
    expect(pace.perDay).toBe(1000)
  })
  it('una suscripción nueva baja tu margen diario y retrasa la meta', () => {
    const g = goal({ target: 100000, monthlyPlan: 10000, createdAt: ts('2026-11-01') })
    const settings = { ...baseDS().settings, incomeMode: 'none' as const, planUntil: addDays(TODAY, 99) }
    const ds = baseDS({ settings, goals: [g] })
    const r = runScenario(ds, TODAY, { ...EMPTY_SCENARIO, newRecurring: [{ name: 'Netflix', type: 'expense', amount: 1299, frequency: 'monthly', every: 1 }] })
    expect(r.after.dailyAllowance).toBeLessThan(r.before.dailyAllowance)
    expect(r.monthlyDelta).toBe(-1299)
    const before = r.before.goals[0].eta!
    const after = r.after.goals[0].eta!
    expect(after > before).toBe(true)
  })
  it('impacto de un gasto en la meta principal', () => {
    const g = goal({ target: 100000, monthlyPlan: 3044, createdAt: ts('2026-11-01') })
    const s = computeSnapshot(baseDS({ goals: [g] }), TODAY)
    expect(spendImpact(2000, s.goals)?.days).toBe(20)
  })
  it('tope de gasto para una meta', () => {
    const settings = { ...baseDS().settings, incomeMode: 'fixed' as const, incomeAmount: 100000 }
    const ds = baseDS({ settings })
    const plan = capForGoal(ds, TODAY, 60000, 0, '2027-05-10')
    expect(plan.neededMonthly).toBeGreaterThan(9000)
    expect(plan.variableCap).toBe(100000 + Math.floor(90000 / plan.months) - plan.neededMonthly)
    expect(plan.perCategory.reduce((a, c) => a + c.amount, 0)).toBeLessThanOrEqual(plan.variableCap)
  })
})

describe('honestidad del plan', () => {
  it('meta mayor que todo tu dinero sin ingresos: imposible y aviso', () => {
    const g = goal({ target: 120000, targetDate: '2027-05-10', createdAt: ts('2026-11-09') })
    const settings = { ...baseDS().settings, incomeMode: 'none' as const, planUntil: addDays(TODAY, 120) }
    const s = computeSnapshot(baseDS({ settings, goals: [g] }), TODAY)
    expect(s.goals[0].state).toBe('unfeasible')
  })
  it('plan de ahorro que deja muy poco al día genera aviso', () => {
    const g = goal({ target: 80000, targetDate: '2027-03-10', createdAt: ts('2026-11-09') })
    const settings = { ...baseDS().settings, incomeMode: 'none' as const, planUntil: addDays(TODAY, 120) }
    const s = computeSnapshot(baseDS({ settings, goals: [g] }), TODAY)
    expect(s.insights.some((i) => i.id === 'tightPlan')).toBe(true)
  })
  it('sin ritmo de gasto no se inventa la autonomía', () => {
    const settings = { ...baseDS().settings, incomeMode: 'none' as const, createdAt: ts(TODAY) }
    const s = computeSnapshot(baseDS({ settings, recurring: [rule({ amount: 1199 })] }), TODAY)
    expect(s.capacity.runwayDays).toBeNull()
  })
})

import type { Cents, DataSet, Debt, ISODate, Recurring, WishItem } from '../db/types'
import {
  analyzeGoal,
  computeCapacity,
  computePlan,
  computeTotals,
  dailyPace,
  debtOutstanding,
  type CapacityResult,
  type GoalInfo,
  type Pace,
  type PeriodSummary,
  type PlanResult,
  periodHistory,
  sumVariable,
  plannedMonthlyEarned,
  sumIncome,
  isoFromTimestamp,
} from './core'
import { addDays, diffDays, formatShort, periodFor, pluralDays, previousPeriod } from './dates'
import { categoryStats, duplicateSubscriptions, type CategoryStat } from './advice'
import { formatMoney } from './money'
import { dueOccurrences, monthlyEquivalent, pendingOccurrences } from './recurring'

export interface Upcoming {
  date: ISODate
  rule: Recurring
}

export interface Insight {
  id: string
  tone: 'good' | 'info' | 'warn' | 'bad'
  icon: string
  title: string
  body: string
  action?: { label: string; to: string; param?: string }
}

export interface Snapshot {
  today: ISODate
  totals: { total: Cents; setAside: Cents; free: Cents }
  byAccount: Map<string, Cents>
  byGoal: Map<string, Cents>
  plan: PlanResult
  pace: Pace | null
  projection: Cents | null // gasto variable proyectado a fin de periodo
  capacity: CapacityResult
  goals: GoalInfo[]
  goalById: Map<string, GoalInfo>
  categories: CategoryStat[]
  upcoming: Upcoming[] // próximos 7 días
  due: Upcoming[] // vencidos sin confirmar
  history: PeriodSummary[]
  debts: { debt: Debt; outstanding: Cents }[]
  wishes: { item: WishItem; readyAt: ISODate; ready: boolean }[]
  insights: Insight[]
  daysSinceLastLog: number | null
}

export function computeSnapshot(ds: DataSet, today: ISODate): Snapshot {
  const t = computeTotals(ds)
  const pace = dailyPace(ds, today)
  const capacity = computeCapacity(ds, today, t.free, pace)
  const period = periodFor(today, ds.settings.monthStartDay)
  const goals = ds.goals
    .map((g) => analyzeGoal(g, ds, t.byGoal, today, period, { capacity: capacity.capacity, free: t.free }))
    .sort((a, b) => a.goal.priority - b.goal.priority)
  const goalById = new Map(goals.map((g) => [g.goal.id, g]))
  const plan = computePlan(ds, today, t, goals)
  const projection = pace ? plan.spentPeriod + pace.perDay * (plan.daysLeftInPeriod - 1) : null
  const categories = categoryStats(ds, today)

  const upcoming: Upcoming[] = []
  const due: Upcoming[] = []
  for (const r of ds.recurring) {
    if (!r.active) continue
    for (const d of pendingOccurrences(r, addDays(today, 7), addDays(today, 1))) upcoming.push({ date: d, rule: r })
    if (!r.autoConfirm) for (const d of dueOccurrences(r, today)) due.push({ date: d, rule: r })
  }
  upcoming.sort((a, b) => (a.date < b.date ? -1 : 1))
  due.sort((a, b) => (a.date < b.date ? -1 : 1))

  const debts = ds.debts.filter((d) => !d.closed).map((debt) => ({ debt, outstanding: debtOutstanding(debt, ds.transactions) }))

  const wishes = ds.wishlist
    .filter((w) => w.status === 'waiting')
    .map((item) => {
      const readyAt = addDays(isoFromTimestamp(item.createdAt), item.waitDays)
      return { item, readyAt, ready: readyAt <= today }
    })

  let lastLog: ISODate | null = null
  for (const tx of ds.transactions) {
    if (tx.deletedAt || tx.recurringId) continue
    const created = isoFromTimestamp(tx.createdAt)
    if (!lastLog || created > lastLog) lastLog = created
  }
  const daysSinceLastLog = lastLog ? diffDays(lastLog, today) : null

  const snap: Snapshot = {
    today,
    totals: { total: t.total, setAside: t.setAside, free: t.free },
    byAccount: t.byAccount,
    byGoal: t.byGoal,
    plan,
    pace,
    projection,
    capacity,
    goals,
    goalById,
    categories,
    upcoming,
    due,
    history: periodHistory(ds, today, 6),
    debts,
    wishes,
    insights: [],
    daysSinceLastLog,
  }
  snap.insights = buildInsights(ds, snap)
  return snap
}

// ============================================================
// Consejos: siempre dicen el porqué
// ============================================================

export function buildInsights(ds: DataSet, s: Snapshot): Insight[] {
  const out: Insight[] = []
  const today = s.today
  const st = ds.settings

  if (s.totals.free < 0) {
    out.push({
      id: 'overAllocated',
      tone: 'bad',
      icon: 'alert',
      title: `Has apartado ${formatMoney(-s.totals.free)} más de lo que tienes`,
      body: 'Tus metas suman más que el dinero de tus cuentas. Retira algo de una meta o revisa los saldos.',
      action: { label: 'Ver metas', to: 'goals' },
    })
  }

  if (s.plan.available + s.plan.spentToday < 0) {
    const gap = -(s.plan.available + s.plan.spentToday)
    out.push({
      id: 'planNegative',
      tone: 'bad',
      icon: 'alert',
      title: `Tu plan no cuadra por ${formatMoney(gap)}`,
      body: `Entre gastos fijos (${formatMoney(s.plan.pendingFixed)}) y ahorro planificado (${formatMoney(s.plan.plannedSavings)}) necesitas más de lo que tienes libre${s.plan.expectedIncome ? ' y de lo que vas a cobrar' : ''}.`,
      action: { label: 'Revisar plan', to: 'plan' },
    })
  }

  // Un plan de ahorro que deja muy poco para el día a día
  {
    const p = s.plan
    const ref = s.pace && s.pace.perDay > 0 ? Math.max(100, s.pace.perDay * 0.5) : 300
    if (p.plannedSavings > 0 && p.available + p.spentToday >= 0 && p.dailyAllowance < ref) {
      out.push({
        id: 'tightPlan',
        tone: 'warn',
        icon: 'alert',
        title: `Tu plan de ahorro te deja ${formatMoney(p.dailyAllowance)} al día`,
        body: `Tus metas se llevan ${formatMoney(p.plannedSavings, { decimals: 'none' })} ${p.usesHorizon ? `hasta el ${formatShort(p.windowEnd, today)}` : 'este mes'}${s.pace ? ` y sueles gastar ${formatMoney(s.pace.perDay)} al día` : ''}. Mueve alguna fecha o baja la aportación.`,
        action: { label: 'Ver metas', to: 'goals' },
      })
    }
  }

  if (s.projection !== null && !s.plan.usesHorizon && s.plan.periodBudget > 0 && s.projection > s.plan.periodBudget * 1.05) {
    out.push({
      id: 'paceOver',
      tone: 'warn',
      icon: 'trending',
      title: `A este ritmo te pasas ${formatMoney(s.projection - s.plan.periodBudget, { decimals: 'none' })} este mes`,
      body: `Gastas de media ${formatMoney(s.pace!.perDay)} al día y tu margen da para ${formatMoney(s.plan.dailyAllowance)}.`,
      action: { label: 'Ver plan', to: 'plan' },
    })
  }

  for (const c of s.categories) {
    if (!c.budget) continue
    if (c.spent >= c.budget) {
      out.push({
        id: `catOver-${c.category.id}`,
        tone: 'bad',
        icon: 'tag',
        title: `${c.category.name}: te has pasado ${formatMoney(c.spent - c.budget)}`,
        body: `Tu tope era ${formatMoney(c.budget)} y llevas ${formatMoney(c.spent)}.`,
        action: { label: 'Ver topes', to: 'plan' },
      })
    } else if (c.spent >= c.budget * 0.8) {
      out.push({
        id: `catTight-${c.category.id}`,
        tone: 'warn',
        icon: 'tag',
        title: `${c.category.name}: llevas el ${Math.round((c.spent / c.budget) * 100)} % del tope`,
        body: `Te quedan ${formatMoney(c.budget - c.spent)} hasta fin de mes.`,
      })
    } else if (c.prevAvg >= 1000 && c.spent > c.prevAvg * 1.3 && c.category.kind !== 'essential') {
      out.push({
        id: `catUp-${c.category.id}`,
        tone: 'info',
        icon: 'tag',
        title: `${c.category.name} va por encima de lo normal`,
        body: `Llevas ${formatMoney(c.spent)}; tu media es ${formatMoney(c.prevAvg)} al mes.`,
      })
    }
  }

  for (const g of s.goals) {
    if (g.state === 'reached') {
      out.push({
        id: `goalReached-${g.goal.id}`,
        tone: 'good',
        icon: 'trophy',
        title: `¡${g.goal.name} ya tiene todo el dinero!`,
        body: 'Márcala como cumplida para celebrarlo. El dinero sigue apartado hasta que lo gastes.',
        action: { label: 'Ver meta', to: 'goal', param: g.goal.id },
      })
    } else if (g.goal.status === 'active' && g.pct >= 0.9) {
      out.push({
        id: `goalNear-${g.goal.id}`,
        tone: 'good',
        icon: 'target',
        title: `Te faltan ${formatMoney(g.remaining)} para ${g.goal.name}`,
        body: `Ya llevas el ${Math.round(g.pct * 100)} %.`,
        action: { label: 'Aportar', to: 'goal', param: g.goal.id },
      })
    } else if (g.state === 'atRisk' || g.state === 'unfeasible') {
      out.push({
        id: `goalRisk-${g.goal.id}`,
        tone: 'warn',
        icon: 'target',
        title: `${g.goal.name} no llega a tiempo a este ritmo`,
        body: g.needed ? `Necesitas ${formatMoney(g.needed)} al mes y vas a ${formatMoney(g.rate)}.` : 'Revisa la fecha o la aportación.',
        action: { label: 'Ver opciones', to: 'goal', param: g.goal.id },
      })
    }
  }

  // Ingreso extra: proponer apartar una parte
  if (st.incomeMode !== 'none') {
    const p = s.plan.period
    const received = sumIncome(ds.transactions, p.start, p.end, true)
    const planned = plannedMonthlyEarned(ds, today)
    if (planned > 0 && received > planned) {
      const extra = received - planned
      const toGoals = Math.round((extra * st.surplusToGoalsPct) / 100)
      if (toGoals >= 100 && s.goals.some((g) => g.goal.status === 'active' && g.remaining > 0)) {
        out.push({
          id: `surplus-${p.start}`,
          tone: 'good',
          icon: 'sparkles',
          title: `Has cobrado ${formatMoney(extra)} más de lo previsto`,
          body: `Tu regla: aparta el ${st.surplusToGoalsPct} % (${formatMoney(toGoals)}) para tus metas.`,
          action: { label: 'Repartir', to: 'allocate', param: String(toGoals) },
        })
      }
    }
  }

  // Lo que sobró el mes pasado
  {
    const sd = st.monthStartDay
    const prev = previousPeriod(periodFor(today, sd), sd)
    if (diffDays(prev.end, today) <= 7) {
      const spent = sumVariable(ds.transactions, prev.start, prev.end)
      const pastIncome = sumIncome(ds.transactions, prev.start, prev.end)
      if (pastIncome > 0 && spent > 0 && pastIncome - spent > 2000 && s.totals.free > 2000 && s.goals.some((g) => g.goal.status === 'active' && g.remaining > 0)) {
        out.push({
          id: `leftover-${prev.start}`,
          tone: 'info',
          icon: 'piggy',
          title: 'Cerraste el mes con dinero de sobra',
          body: `Entraron ${formatMoney(pastIncome, { decimals: 'none' })} y gastaste ${formatMoney(spent, { decimals: 'none' })} en el día a día. Puedes repartir parte entre tus metas.`,
          action: { label: 'Repartir', to: 'allocate' },
        })
      }
    }
  }

  // Suscripciones
  const subs = ds.recurring.filter((r) => r.active && r.type === 'expense' && r.subscription)
  const optional = subs.filter((r) => !r.essential)
  if (optional.length >= 2) {
    const yearly = optional.reduce((a, r) => a + monthlyEquivalent(r) * 12, 0)
    out.push({
      id: 'subsYearly',
      tone: 'info',
      icon: 'repeat',
      title: `Tus suscripciones prescindibles suman ${formatMoney(yearly, { decimals: 'none' })} al año`,
      body: optional.map((r) => r.name).join(', ') + '. ¿Usas todas?',
      action: { label: 'Ver suscripciones', to: 'recurring' },
    })
  }
  for (const r of ds.recurring) {
    if (r.active && r.previousAmount !== null && r.amount > r.previousAmount) {
      out.push({
        id: `priceUp-${r.id}-${r.amount}`,
        tone: 'warn',
        icon: 'trending',
        title: `${r.name} ha subido de precio`,
        body: `Pasó de ${formatMoney(r.previousAmount)} a ${formatMoney(r.amount)} (${formatMoney(monthlyEquivalent({ ...r, amount: r.amount - r.previousAmount }) * 12)} más al año).`,
        action: { label: 'Revisar', to: 'recurring' },
      })
    }
  }
  for (const [a, b] of duplicateSubscriptions(ds.recurring)) {
    out.push({
      id: `dup-${a.id}-${b.id}`,
      tone: 'warn',
      icon: 'copy',
      title: `¿${a.name} está repetido?`,
      body: 'Tienes dos gastos fijos con el mismo nombre. Si es un error, borra uno.',
      action: { label: 'Revisar', to: 'recurring' },
    })
  }

  // Próximos cobros
  const soon = s.upcoming.filter((u) => u.rule.type === 'expense' && diffDays(today, u.date) <= 3)
  if (soon.length) {
    const total = soon.reduce((a, u) => a + u.rule.amount, 0)
    out.push({
      id: 'soon',
      tone: 'info',
      icon: 'calendar',
      title: soon.length === 1 ? `${soon[0].rule.name}: ${formatMoney(soon[0].rule.amount)} el ${formatShort(soon[0].date)}` : `${soon.length} cobros en 3 días: ${formatMoney(total)}`,
      body: 'Ya está descontado de lo que puedes gastar.',
    })
  }

  // Deudas
  const owed = s.debts.filter((d) => d.debt.direction === 'theyOwe' && d.outstanding > 0)
  if (owed.length) {
    const total = owed.reduce((a, d) => a + d.outstanding, 0)
    out.push({
      id: 'owed',
      tone: 'info',
      icon: 'handshake',
      title: `Te deben ${formatMoney(total)}`,
      body: owed.map((d) => `${d.debt.person} (${formatMoney(d.outstanding)})`).join(', '),
      action: { label: 'Ver deudas', to: 'debts' },
    })
  }

  // Lista de deseos
  for (const w of s.wishes) {
    if (w.ready) {
      out.push({
        id: `wish-${w.item.id}`,
        tone: 'info',
        icon: 'heart',
        title: `Ya pasó la espera de «${w.item.name}»`,
        body: w.item.price <= s.plan.untilPeriodEnd ? `Cabe en tu margen de este mes (${formatMoney(w.item.price)}). ¿Lo sigues queriendo?` : `Cuesta ${formatMoney(w.item.price)}, más de lo que te queda este mes.`,
        action: { label: 'Decidir', to: 'wishlist' },
      })
    }
  }

  // Recordatorios (opcionales)
  if (st.remindersEnabled) {
    if (s.daysSinceLastLog !== null && s.daysSinceLastLog >= st.reminderLogDays) {
      out.push({
        id: 'logReminder',
        tone: 'info',
        icon: 'pencil',
        title: `Llevas ${pluralDays(s.daysSinceLastLog)} sin apuntar gastos`,
        body: 'Si has gastado algo, apúntalo para que tu margen sea real.',
        action: { label: 'Apuntar', to: 'add' },
      })
    }
  }
  if (st.reminderBackupDays > 0 && st.onboardingDone && !st.sampleData) {
    const days = st.lastBackupAt ? Math.floor((Date.now() - st.lastBackupAt) / 86_400_000) : null
    const hasData = ds.transactions.length > 0
    if (hasData && (days === null || days >= st.reminderBackupDays)) {
      out.push({
        id: 'backup',
        tone: days === null || days > 30 ? 'warn' : 'info',
        icon: 'shield',
        title: days === null ? 'Aún no has guardado ninguna copia' : `Tu última copia fue hace ${pluralDays(days)}`,
        body: 'Guarda una copia en Archivos o iCloud Drive: si el iPhone borra los datos de la web, la recuperas en segundos.',
        action: { label: 'Guardar copia', to: 'backup' },
      })
    }
  }

  const order = { bad: 0, warn: 1, good: 2, info: 3 }
  return out.sort((a, b) => order[a.tone] - order[b.tone])
}

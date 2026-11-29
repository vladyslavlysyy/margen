import { db } from './db'
import { uid } from './repo'
import { DEFAULT_SETTINGS, type Account, type Category, type Goal, type GoalEntry, type Recurring, type Template, type Transaction } from './types'
import { addDays, addMonths, todayISO } from '../engine/dates'
import { firstOnOrAfter, pendingOccurrences } from '../engine/recurring'

export const PALETTE = ['#7C9CFF', '#FF8A5B', '#B28DFF', '#4FD1C5', '#FFD166', '#FF6FA8', '#8AD36B', '#A0A7B4']

export const DEFAULT_CATEGORIES: Omit<Category, 'id' | 'order' | 'archived' | 'monthlyBudget'>[] = [
  { name: 'Supermercado', icon: 'shopping-cart', color: '#8AD36B', kind: 'essential' },
  { name: 'Comer fuera', icon: 'utensils', color: '#FF8A5B', kind: 'leisure' },
  { name: 'Transporte', icon: 'bus', color: '#7C9CFF', kind: 'essential' },
  { name: 'Casa', icon: 'house', color: '#FFD166', kind: 'essential' },
  { name: 'Suscripciones', icon: 'repeat', color: '#B28DFF', kind: 'variable' },
  { name: 'Ocio', icon: 'gamepad', color: '#FF6FA8', kind: 'leisure' },
  { name: 'Ropa y compras', icon: 'shirt', color: '#4FD1C5', kind: 'variable' },
  { name: 'Salud', icon: 'heart-pulse', color: '#FF6FA8', kind: 'essential' },
  { name: 'Estudios', icon: 'graduation-cap', color: '#7C9CFF', kind: 'essential' },
  { name: 'Móvil e internet', icon: 'smartphone', color: '#4FD1C5', kind: 'essential' },
  { name: 'Regalos', icon: 'gift', color: '#FFD166', kind: 'variable' },
  { name: 'Otros', icon: 'ellipsis', color: '#A0A7B4', kind: 'variable' },
]

export function defaultCategories(): Category[] {
  return DEFAULT_CATEGORIES.map((c, i) => ({ ...c, id: uid(), order: i, archived: false, monthlyBudget: null }))
}

export function defaultAccounts(cash = 0, card = 0): Account[] {
  const now = Date.now()
  return [
    { id: uid(), name: 'Efectivo', type: 'cash', initialBalance: cash, color: '#8AD36B', icon: 'banknote', archived: false, order: 0, createdAt: now },
    { id: uid(), name: 'Tarjeta', type: 'card', initialBalance: card, color: '#7C9CFF', icon: 'credit-card', archived: false, order: 1, createdAt: now },
  ]
}

// ============================================================
// Datos de ejemplo: estudiante sin trabajo fijo, 3 meses de historia
// ============================================================

function rng(seed: number) {
  let s = seed
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296
    return s / 4294967296
  }
}

export async function loadSampleData(): Promise<void> {
  const today = todayISO()
  const start = addMonths(today, -3)
  const rand = rng(42)
  const now = Date.now()
  const created = now - 92 * 86_400_000

  const accounts = defaultAccounts(12000, 265000)
  accounts.forEach((a) => (a.createdAt = created))
  const [cash, card] = accounts
  const cats = defaultCategories()
  const cat = (name: string) => cats.find((c) => c.name === name)!.id
  cats.find((c) => c.name === 'Comer fuera')!.monthlyBudget = 15000
  cats.find((c) => c.name === 'Supermercado')!.monthlyBudget = 14000
  cats.find((c) => c.name === 'Ocio')!.monthlyBudget = 4000

  const goals: Goal[] = [
    { id: uid(), name: 'Viaje a Lisboa', icon: 'plane', color: '#7C9CFF', target: 50000, targetDate: addMonths(today, 6), priority: 0, status: 'active', monthlyPlan: null, note: '', createdAt: created, completedAt: null },
    { id: uid(), name: 'Carnet de conducir', icon: 'car', color: '#FF8A5B', target: 90000, targetDate: addMonths(today, 10), priority: 1, status: 'active', monthlyPlan: null, note: '', createdAt: created, completedAt: null },
    { id: uid(), name: 'Fondo de emergencia', icon: 'umbrella', color: '#4FD1C5', target: 60000, targetDate: null, priority: 2, status: 'active', monthlyPlan: 2000, note: 'Para imprevistos', createdAt: created, completedAt: null },
  ]
  const entries: GoalEntry[] = []
  const contrib = (g: Goal, amount: number, date: string) => entries.push({ id: uid(), goalId: g.id, date, createdAt: now, amount, kind: 'contribution', note: '' })
  for (let m = 3; m >= 1; m--) {
    const d = addDays(addMonths(today, -m), 2)
    contrib(goals[0], 6000, d)
    contrib(goals[1], 5000, d)
    contrib(goals[2], 2000, d)
  }
  contrib(goals[0], 4000, addDays(today, -2))

  const recurring: Recurring[] = [
    { name: 'Spotify', amount: 1199, cat: 'Suscripciones', day: 5, sub: true, ess: false },
    { name: 'Gimnasio', amount: 2990, cat: 'Salud', day: 1, sub: true, ess: false },
    { name: 'Móvil', amount: 1200, cat: 'Móvil e internet', day: 12, sub: false, ess: true },
    { name: 'Netflix', amount: 1299, cat: 'Suscripciones', day: 20, sub: true, ess: false },
  ].map((r) => {
    const anchor = addMonths(start, 0, r.day)
    const rule: Recurring = {
      id: uid(),
      name: r.name,
      type: 'expense',
      amount: r.amount,
      frequency: 'monthly',
      every: 1,
      anchorDate: anchor,
      nextDate: anchor,
      endDate: null,
      accountId: card.id,
      categoryId: cat(r.cat),
      incomeSource: null,
      essential: r.ess,
      subscription: r.sub,
      active: true,
      autoConfirm: true,
      previousAmount: null,
      createdAt: created,
    }
    return rule
  })
  // paga mensual de casa como ingreso recurrente
  const allowance: Recurring = {
    id: uid(), name: 'Paga de casa', type: 'income', amount: 15000, frequency: 'monthly', every: 1,
    anchorDate: addMonths(start, 0, 1), nextDate: addMonths(start, 0, 1), endDate: null,
    accountId: card.id, categoryId: null, incomeSource: 'received', essential: true, subscription: false, active: true, autoConfirm: true, previousAmount: null, createdAt: created,
  }
  recurring.push(allowance)

  const txs: Transaction[] = []
  const add = (t: Omit<Transaction, 'id' | 'createdAt'>) => txs.push({ ...t, id: uid(), createdAt: now - Math.max(0, Date.parse(today) - Date.parse(t.date)) })

  // ocurrencias pasadas de los recurrentes (ya apuntadas)
  for (const r of recurring) {
    const past = pendingOccurrences(r, addDays(today, -1))
    for (const d of past) {
      if (r.type === 'expense') add({ date: d, type: 'expense', amount: r.amount, accountId: r.accountId, categoryId: r.categoryId, note: r.name, recurringId: r.id })
      else add({ date: d, type: 'income', amount: r.amount, accountId: r.accountId, incomeSource: 'received', note: r.name, recurringId: r.id })
    }
    r.nextDate = firstOnOrAfter(r, today)
  }

  // día a día
  for (let d = start; d < today; d = addDays(d, 1)) {
    if (rand() < 0.2) add({ date: d, type: 'expense', amount: 1400 + Math.round(rand() * 2600), accountId: card.id, categoryId: cat('Supermercado'), note: 'Súper' })
    if (rand() < 0.3) add({ date: d, type: 'expense', amount: 150 + Math.round(rand() * 250), accountId: cash.id, categoryId: cat('Comer fuera'), note: 'Café' })
    if (rand() < 0.07) add({ date: d, type: 'expense', amount: 1200 + Math.round(rand() * 1800), accountId: card.id, categoryId: cat('Comer fuera'), note: 'Cena con amigos' })
    if (rand() < 0.15) add({ date: d, type: 'expense', amount: 160 + Math.round(rand() * 100), accountId: card.id, categoryId: cat('Transporte'), note: 'Metro' })
    if (rand() < 0.05) add({ date: d, type: 'expense', amount: 1500 + Math.round(rand() * 2500), accountId: card.id, categoryId: cat('Ocio'), note: 'Cine' })
    if (rand() < 0.03) add({ date: d, type: 'expense', amount: 2500 + Math.round(rand() * 4000), accountId: card.id, categoryId: cat('Ropa y compras'), note: 'Ropa' })
  }
  add({ date: addDays(today, -40), type: 'income', amount: 5000, accountId: cash.id, incomeSource: 'gift', note: 'Cumpleaños (abuela)' })
  add({ date: addDays(today, -18), type: 'income', amount: 2000, accountId: cash.id, incomeSource: 'received', note: 'Me devolvieron la entrada' })
  add({ date: addDays(today, -25), type: 'transfer', amount: 4000, accountId: card.id, toAccountId: cash.id, note: 'Cajero' })
  add({ date: addDays(today, -9), type: 'expense', amount: 8900, accountId: card.id, categoryId: cat('Estudios'), note: 'Libros del curso', excludeFromPace: true })
  add({ date: today, type: 'expense', amount: 260, accountId: cash.id, categoryId: cat('Comer fuera'), note: 'Café' })

  const templates: Template[] = [
    { id: uid(), name: 'Café', amount: 180, categoryId: cat('Comer fuera'), accountId: cash.id, order: 0 },
    { id: uid(), name: 'Metro', amount: 170, categoryId: cat('Transporte'), accountId: card.id, order: 1 },
    { id: uid(), name: 'Súper', amount: 2500, categoryId: cat('Supermercado'), accountId: card.id, order: 2 },
  ]

  await db.transaction('rw', [db.accounts, db.categories, db.transactions, db.goals, db.goalEntries, db.recurring, db.templates, db.settings, db.debts, db.wishlist], async () => {
    await db.accounts.bulkAdd(accounts)
    await db.categories.bulkAdd(cats)
    await db.transactions.bulkAdd(txs)
    await db.goals.bulkAdd(goals)
    await db.goalEntries.bulkAdd(entries)
    await db.recurring.bulkAdd(recurring)
    await db.templates.bulkAdd(templates)
    const debtId = uid()
    await db.debts.add({ id: debtId, person: 'Marta', direction: 'theyOwe', note: 'Entradas del concierto', createdAt: now, closed: false })
    await db.transactions.add({ id: uid(), date: addDays(today, -6), createdAt: now, type: 'debt', amount: -3500, accountId: card.id, debtId, note: 'Préstamo a Marta' })
    await db.wishlist.add({ id: uid(), name: 'Auriculares', price: 7900, note: '', createdAt: now - 3 * 86_400_000, waitDays: 2, status: 'waiting' })
    await db.settings.put({
      ...DEFAULT_SETTINGS,
      onboardingDone: true,
      sampleData: true,
      incomeMode: 'none',
      planUntil: addMonths(today, 4),
      createdAt: created,
      lastOpenedAt: now,
    })
  })
}

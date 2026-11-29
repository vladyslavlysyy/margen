import { db, TABLES } from './db'
import {
  DEFAULT_SETTINGS,
  type Account,
  type Category,
  type Cents,
  type DebtDirection,
  type Goal,
  type GoalEntry,
  type GoalEntryKind,
  type ISODate,
  type Recurring,
  type Settings,
  type Template,
  type Transaction,
  type WishItem,
} from './types'
import { nextAfter, firstOnOrAfter, dueOccurrences } from '../engine/recurring'
import { computeTotals } from '../engine/core'
import { todayISO } from '../engine/dates'

export function uid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return 'id-' + Math.random().toString(36).slice(2) + Date.now().toString(36)
}

// ============================================================
// Ajustes
// ============================================================

export async function getSettings(): Promise<Settings> {
  const s = await db.settings.get('main')
  return { ...DEFAULT_SETTINGS, ...(s ?? {}) }
}

export async function updateSettings(patch: Partial<Settings>): Promise<void> {
  const cur = await getSettings()
  await db.settings.put({ ...cur, ...patch, id: 'main' })
}

// ============================================================
// Movimientos
// ============================================================

export type TxInput = Omit<Transaction, 'id' | 'createdAt'> & { id?: string }

type StashedTx = Transaction & { linkedEntries?: GoalEntry[] }

async function entriesForTx(tx: Transaction): Promise<GoalEntry[]> {
  const out: GoalEntry[] = []
  if (tx.type === 'expense' && tx.goalId) {
    out.push({ id: uid(), goalId: tx.goalId, date: tx.date, createdAt: Date.now(), amount: -tx.amount, kind: 'spend', note: tx.note, transactionId: tx.id })
  }
  if (tx.type === 'expense' && !tx.goalId && !tx.recurringId) {
    const s = await getSettings()
    if (s.roundUpEnabled && s.roundUpGoalId) {
      const g = await db.goals.get(s.roundUpGoalId)
      const diff = (100 - (tx.amount % 100)) % 100
      if (g && g.status === 'active' && diff > 0) {
        out.push({ id: uid(), goalId: g.id, date: tx.date, createdAt: Date.now(), amount: diff, kind: 'roundup', note: 'Redondeo', transactionId: tx.id })
      }
    }
  }
  return out
}

export async function addTransaction(input: TxInput): Promise<Transaction> {
  const tx: Transaction = { ...input, id: input.id ?? uid(), createdAt: Date.now() }
  await db.transaction('rw', db.transactions, db.goalEntries, db.settings, db.goals, async () => {
    await db.transactions.add(tx)
    const entries = await entriesForTx(tx)
    if (entries.length) await db.goalEntries.bulkAdd(entries)
  })
  return tx
}

export async function updateTransaction(id: string, patch: Partial<Transaction>): Promise<void> {
  await db.transaction('rw', db.transactions, db.goalEntries, db.settings, db.goals, async () => {
    const cur = await db.transactions.get(id)
    if (!cur) return
    const next: Transaction = { ...cur, ...patch, id }
    await db.transactions.put(next)
    // rehacer las entradas de meta ligadas (gasto con meta / redondeo)
    const linked = await db.goalEntries.where('transactionId').equals(id).toArray()
    const hadRoundup = linked.some((e) => e.kind === 'roundup')
    await db.goalEntries.bulkDelete(linked.map((e) => e.id))
    const fresh = await entriesForTx(next)
    // si antes no había redondeo (p. ej. se activó después), no lo añadimos al editar
    const keep = fresh.filter((e) => e.kind !== 'roundup' || hadRoundup)
    if (keep.length) await db.goalEntries.bulkAdd(keep)
  })
}

export async function deleteTransaction(id: string): Promise<void> {
  await db.transaction('rw', db.transactions, db.goalEntries, async () => {
    const cur = (await db.transactions.get(id)) as StashedTx | undefined
    if (!cur) return
    const linked = await db.goalEntries.where('transactionId').equals(id).toArray()
    await db.goalEntries.bulkDelete(linked.map((e) => e.id))
    await db.transactions.put({ ...cur, deletedAt: Date.now(), linkedEntries: linked } as StashedTx)
  })
}

export async function restoreTransaction(id: string): Promise<void> {
  await db.transaction('rw', db.transactions, db.goalEntries, async () => {
    const cur = (await db.transactions.get(id)) as StashedTx | undefined
    if (!cur) return
    const { linkedEntries, ...rest } = cur
    await db.transactions.put({ ...rest, deletedAt: null })
    if (linkedEntries?.length) await db.goalEntries.bulkPut(linkedEntries)
  })
}

export async function purgeTrash(olderThanDays = 30): Promise<number> {
  const limit = Date.now() - olderThanDays * 86_400_000
  const all = await db.transactions.filter((t) => !!t.deletedAt && t.deletedAt < limit).primaryKeys()
  await db.transactions.bulkDelete(all)
  return all.length
}

export async function emptyTrash(): Promise<void> {
  const all = await db.transactions.filter((t) => !!t.deletedAt).primaryKeys()
  await db.transactions.bulkDelete(all)
}

// ============================================================
// Cuentas y categorías
// ============================================================

export async function saveAccount(a: Partial<Account> & { name: string }): Promise<string> {
  const id = a.id ?? uid()
  const cur = a.id ? await db.accounts.get(a.id) : undefined
  const count = await db.accounts.count()
  await db.accounts.put({
    type: 'other',
    initialBalance: 0,
    color: '#7C9CFF',
    icon: 'wallet',
    archived: false,
    order: count,
    createdAt: Date.now(),
    ...cur,
    ...a,
    id,
  } as Account)
  return id
}

/** "He contado mi dinero y tengo X": crea un ajuste por la diferencia. */
export async function adjustAccountTo(accountId: string, actual: Cents, current: Cents): Promise<void> {
  const diff = actual - current
  if (diff === 0) return
  await addTransaction({ date: todayISO(), type: 'adjustment', amount: diff, accountId, note: 'Ajuste de saldo' })
}

export async function deleteAccount(id: string): Promise<boolean> {
  const used = await db.transactions.where('accountId').equals(id).count()
  const usedTo = await db.transactions.filter((t) => t.toAccountId === id).count()
  if (used + usedTo > 0) return false
  await db.accounts.delete(id)
  return true
}

export async function saveCategory(c: Partial<Category> & { name: string }): Promise<string> {
  const id = c.id ?? uid()
  const cur = c.id ? await db.categories.get(c.id) : undefined
  const count = await db.categories.count()
  await db.categories.put({ icon: 'tag', color: '#A0A7B4', kind: 'variable', monthlyBudget: null, order: count, archived: false, ...cur, ...c, id } as Category)
  return id
}

export async function setBudgets(budgets: Record<string, Cents | null>): Promise<void> {
  await db.transaction('rw', db.categories, async () => {
    for (const [id, b] of Object.entries(budgets)) await db.categories.update(id, { monthlyBudget: b })
  })
}

export async function reorder(table: 'categories' | 'accounts' | 'templates', ids: string[]): Promise<void> {
  await db.transaction('rw', db[table], async () => {
    await Promise.all(ids.map((id, i) => db[table].update(id, { order: i })))
  })
}

// ============================================================
// Metas
// ============================================================

export async function saveGoal(g: Partial<Goal> & { name: string; target: Cents }): Promise<string> {
  const id = g.id ?? uid()
  const cur = g.id ? await db.goals.get(g.id) : undefined
  let priority = cur?.priority
  if (priority === undefined) {
    const all = await db.goals.toArray()
    priority = all.filter((x) => x.status === 'active' || x.status === 'paused').length
  }
  await db.goals.put({
    icon: 'target',
    color: '#7C9CFF',
    targetDate: null,
    status: 'active',
    monthlyPlan: null,
    note: '',
    createdAt: Date.now(),
    completedAt: null,
    ...cur,
    ...g,
    priority,
    id,
  } as Goal)
  return id
}

export async function addGoalEntry(goalId: string, amount: Cents, kind: GoalEntryKind, note = '', date: ISODate = todayISO()): Promise<void> {
  if (!amount) return
  await db.goalEntries.add({ id: uid(), goalId, date, createdAt: Date.now(), amount, kind, note })
}

export async function applyAllocation(list: { goalId: string; amount: Cents }[], note = 'Reparto'): Promise<void> {
  const date = todayISO()
  await db.transaction('rw', db.goalEntries, async () => {
    for (const a of list) if (a.amount > 0) await db.goalEntries.add({ id: uid(), goalId: a.goalId, date, createdAt: Date.now(), amount: a.amount, kind: 'contribution', note })
  })
}

export async function setGoalStatus(id: string, status: Goal['status']): Promise<void> {
  await db.goals.update(id, { status, completedAt: status === 'done' ? Date.now() : null })
}

/** Cancela una meta y libera lo apartado (vuelve a ser dinero libre). */
export async function cancelGoal(id: string, saved: Cents): Promise<void> {
  await db.transaction('rw', db.goals, db.goalEntries, async () => {
    if (saved > 0) await db.goalEntries.add({ id: uid(), goalId: id, date: todayISO(), createdAt: Date.now(), amount: -saved, kind: 'release', note: 'Meta cancelada: dinero liberado' })
    await db.goals.update(id, { status: 'cancelled', completedAt: null })
  })
}

export async function releaseGoalMoney(id: string, amount: Cents): Promise<void> {
  if (amount > 0) await addGoalEntry(id, -amount, 'release', 'Dinero liberado')
}

export async function deleteGoal(id: string): Promise<boolean> {
  const entries = await db.goalEntries.where('goalId').equals(id).count()
  const txs = await db.transactions.where('goalId').equals(id).count()
  if (entries + txs > 0) return false
  await db.goals.delete(id)
  return true
}

export async function reorderGoals(ids: string[]): Promise<void> {
  await db.transaction('rw', db.goals, async () => {
    await Promise.all(ids.map((id, i) => db.goals.update(id, { priority: i })))
  })
}

// ============================================================
// Recurrentes
// ============================================================

export async function saveRecurring(r: Partial<Recurring> & Pick<Recurring, 'name' | 'amount' | 'frequency' | 'every' | 'anchorDate' | 'accountId' | 'type'>): Promise<string> {
  const id = r.id ?? uid()
  const cur = r.id ? await db.recurring.get(r.id) : undefined
  const today = todayISO()
  const base: Recurring = {
    endDate: null,
    categoryId: null,
    incomeSource: null,
    essential: false,
    subscription: false,
    active: true,
    autoConfirm: true,
    previousAmount: null,
    createdAt: Date.now(),
    nextDate: r.anchorDate,
    ...cur,
    ...r,
    id,
  } as Recurring
  if (cur && cur.amount !== base.amount) base.previousAmount = cur.amount
  // si cambia la regla, la próxima fecha es la primera ocurrencia desde la que estaba pendiente (o desde hoy si es nueva)
  if (!cur) base.nextDate = firstOnOrAfter(base, base.anchorDate > today ? base.anchorDate : today)
  else if (cur.anchorDate !== base.anchorDate || cur.frequency !== base.frequency || cur.every !== base.every) {
    base.nextDate = firstOnOrAfter(base, cur.nextDate > base.anchorDate ? cur.nextDate : base.anchorDate)
  }
  await db.recurring.put(base)
  return id
}

export async function acknowledgePriceChange(id: string): Promise<void> {
  await db.recurring.update(id, { previousAmount: null })
}

function txFromRule(rule: Recurring, date: ISODate, amount = rule.amount): TxInput {
  return rule.type === 'expense'
    ? { date, type: 'expense', amount, accountId: rule.accountId, categoryId: rule.categoryId, note: rule.name, recurringId: rule.id }
    : { date, type: 'income', amount, accountId: rule.accountId, incomeSource: rule.incomeSource ?? 'extra', note: rule.name, recurringId: rule.id }
}

export async function confirmOccurrence(ruleId: string, date: ISODate, amount?: Cents): Promise<void> {
  const rule = await db.recurring.get(ruleId)
  if (!rule) return
  await addTransaction(txFromRule(rule, date, amount))
  await db.recurring.update(ruleId, { nextDate: nextAfter(rule, date) })
}

export async function skipOccurrence(ruleId: string, date: ISODate): Promise<void> {
  const rule = await db.recurring.get(ruleId)
  if (!rule) return
  await db.recurring.update(ruleId, { nextDate: nextAfter(rule, date) })
}

/** Apunta solos los recurrentes con confirmación automática que ya han vencido. */
export async function postDueRecurring(today: ISODate = todayISO()): Promise<number> {
  const rules = await db.recurring.toArray()
  let posted = 0
  for (const r of rules) {
    if (!r.active || !r.autoConfirm) continue
    const due = dueOccurrences(r, today)
    if (!due.length) continue
    for (const d of due) {
      await addTransaction(txFromRule(r, d))
      posted++
    }
    await db.recurring.update(r.id, { nextDate: nextAfter(r, due[due.length - 1]) })
  }
  return posted
}

// ============================================================
// Deudas, deseos, plantillas
// ============================================================

export async function addDebt(p: { person: string; direction: DebtDirection; amount: Cents; accountId: string; note: string; date?: ISODate }): Promise<void> {
  const id = uid()
  await db.transaction('rw', db.debts, db.transactions, db.goalEntries, db.settings, db.goals, async () => {
    await db.debts.add({ id, person: p.person, direction: p.direction, note: p.note, createdAt: Date.now(), closed: false })
    if (p.amount > 0) {
      await db.transactions.add({
        id: uid(),
        date: p.date ?? todayISO(),
        createdAt: Date.now(),
        type: 'debt',
        amount: p.direction === 'theyOwe' ? -p.amount : p.amount,
        accountId: p.accountId,
        debtId: id,
        note: p.direction === 'theyOwe' ? `Préstamo a ${p.person}` : `Préstamo de ${p.person}`,
      })
    }
  })
}

/** Devolución: si te deben, entra dinero; si debes tú, sale. */
export async function addDebtPayment(debtId: string, amount: Cents, accountId: string): Promise<void> {
  const debt = await db.debts.get(debtId)
  if (!debt || amount <= 0) return
  await db.transactions.add({
    id: uid(),
    date: todayISO(),
    createdAt: Date.now(),
    type: 'debt',
    amount: debt.direction === 'theyOwe' ? amount : -amount,
    accountId,
    debtId,
    note: debt.direction === 'theyOwe' ? `${debt.person} te devuelve` : `Devuelves a ${debt.person}`,
  })
}

export async function closeDebt(id: string, closed = true): Promise<void> {
  await db.debts.update(id, { closed })
}

export async function saveWish(w: Partial<WishItem> & { name: string; price: Cents }): Promise<void> {
  const id = w.id ?? uid()
  const cur = w.id ? await db.wishlist.get(w.id) : undefined
  await db.wishlist.put({ note: '', createdAt: Date.now(), waitDays: 2, status: 'waiting', ...cur, ...w, id } as WishItem)
}

export async function saveTemplate(t: Partial<Template> & { name: string; amount: Cents }): Promise<void> {
  const id = t.id ?? uid()
  const cur = t.id ? await db.templates.get(t.id) : undefined
  const count = await db.templates.count()
  await db.templates.put({ categoryId: null, accountId: null, order: count, ...cur, ...t, id } as Template)
}

// ============================================================
// Todo
// ============================================================

export async function wipeAll(): Promise<void> {
  await db.transaction('rw', TABLES.map((t) => db[t]), async () => {
    await Promise.all(TABLES.map((t) => db[t].clear()))
  })
}

export async function currentTotals() {
  const [accounts, transactions, goalEntries] = await Promise.all([db.accounts.toArray(), db.transactions.toArray(), db.goalEntries.toArray()])
  return computeTotals({ accounts, transactions: transactions.filter((t) => !t.deletedAt), goalEntries })
}

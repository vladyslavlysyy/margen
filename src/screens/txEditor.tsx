import { useMemo, useState } from 'react'
import { db } from '../db/db'
import { addGoalEntry, addTransaction, deleteTransaction, restoreTransaction, updateTransaction } from '../db/repo'
import type { Cents, IncomeSource, Transaction } from '../db/types'
import { spendImpact } from '../engine/advice'
import { addDays, formatShort, pluralDays } from '../engine/dates'
import { centsToKeypad, formatMoney, keypadToCents } from '../engine/money'
import { Icon } from '../lib/icons'
import { haptic } from '../lib/platform'
import { useApp } from '../state/app'
import { Chip, Segmented, Switch } from '../ui/kit'
import { AmountDisplay, Keypad, SheetHeader } from '../ui/sheet'

export type EditorKind = 'expense' | 'income' | 'transfer' | 'goal'

export const INCOME_SOURCES: { value: IncomeSource; label: string; icon: string }[] = [
  { value: 'gift', label: 'Regalo', icon: 'gift' },
  { value: 'received', label: 'Dinero recibido', icon: 'hand-coins' },
  { value: 'salary', label: 'Salario', icon: 'briefcase' },
  { value: 'extra', label: 'Ingreso extra', icon: 'sparkles' },
  { value: 'refund', label: 'Reembolso', icon: 'undo' },
  { value: 'freelance', label: 'Autónomo', icon: 'laptop' },
]

export function TxEditor({
  close,
  tx,
  kind: initialKind = 'expense',
  goalId: initialGoal,
  goalDirection = 'in',
  presetAmount,
}: {
  close: () => void
  tx?: Transaction
  kind?: EditorKind
  goalId?: string
  goalDirection?: 'in' | 'out'
  presetAmount?: Cents
}) {
  const { ds, snap, today, toast, celebrate } = useApp()
  const editing = !!tx
  const lastAccount = useMemo(() => {
    const recent = [...ds.transactions].filter((t) => t.type === 'expense').sort((a, b) => b.createdAt - a.createdAt)[0]
    return recent?.accountId ?? ds.accounts.find((a) => !a.archived)?.id ?? ''
  }, [ds])
  const accounts = ds.accounts.filter((a) => !a.archived || a.id === tx?.accountId || a.id === tx?.toAccountId)
  const categories = ds.categories.filter((c) => !c.archived || c.id === tx?.categoryId)
  const goals = snap.goals.filter((g) => g.goal.status === 'active' || g.goal.status === 'paused' || (g.goal.status === 'done' && g.saved > 0))

  const [kind, setKind] = useState<EditorKind>(tx ? (tx.type === 'transfer' ? 'transfer' : tx.type === 'income' ? 'income' : 'expense') : initialKind)
  const [amount, setAmount] = useState(tx ? centsToKeypad(Math.abs(tx.amount)) : presetAmount ? centsToKeypad(presetAmount) : '')
  const [categoryId, setCategoryId] = useState<string | null>(tx?.categoryId ?? null)
  const [accountId, setAccountId] = useState(tx?.accountId ?? lastAccount)
  const [toAccountId, setToAccountId] = useState(tx?.toAccountId ?? ds.accounts.find((a) => a.id !== (tx?.accountId ?? lastAccount) && !a.archived)?.id ?? '')
  const [source, setSource] = useState<IncomeSource>(tx?.incomeSource ?? 'received')
  const [date, setDate] = useState(tx?.date ?? today)
  const [note, setNote] = useState(tx?.note ?? '')
  const [spendGoal, setSpendGoal] = useState<string | null>(tx?.goalId ?? null)
  const [exceptional, setExceptional] = useState(!!tx?.excludeFromPace)
  const [goalId, setGoalId] = useState<string | null>(initialGoal ?? goals.find((g) => g.goal.status === 'active')?.goal.id ?? null)
  const [dir, setDir] = useState<'in' | 'out'>(goalDirection)
  const [more, setMore] = useState(!!tx?.goalId || !!tx?.excludeFromPace || !!tx?.note)
  const [error, setError] = useState<string | null>(null)

  const cents = keypadToCents(amount)
  const readOnly = tx && (tx.type === 'adjustment' || tx.type === 'debt')

  async function save() {
    setError(null)
    if (cents <= 0) return fail('Escribe un importe')
    try {
      if (kind === 'expense') {
        if (!categoryId) return fail('Elige una categoría')
        if (!accountId) return fail('Elige una cuenta')
        if (spendGoal) {
          const g = snap.goalById.get(spendGoal)
          const available = (g?.saved ?? 0) + (tx?.goalId === spendGoal ? tx.amount : 0)
          if (cents > available) return fail(`En «${g?.goal.name}» solo hay ${formatMoney(available)}`)
        }
        const data = { date, type: 'expense' as const, amount: cents, accountId, categoryId, note: note.trim(), goalId: spendGoal, excludeFromPace: exceptional, toAccountId: null, incomeSource: null }
        if (editing) await updateTransaction(tx!.id, data)
        else {
          const created = await addTransaction(data)
          afterExpense(created)
        }
      } else if (kind === 'income') {
        if (!accountId) return fail('Elige una cuenta')
        const data = { date, type: 'income' as const, amount: cents, accountId, incomeSource: source, note: note.trim(), categoryId: null, goalId: null, toAccountId: null }
        if (editing) await updateTransaction(tx!.id, data)
        else await addTransaction(data)
        if (!editing) toast(`Ingreso de ${formatMoney(cents)} apuntado`)
      } else if (kind === 'transfer') {
        if (!accountId || !toAccountId || accountId === toAccountId) return fail('Elige dos cuentas distintas')
        const data = { date, type: 'transfer' as const, amount: cents, accountId, toAccountId, note: note.trim(), categoryId: null, goalId: null, incomeSource: null }
        if (editing) await updateTransaction(tx!.id, data)
        else await addTransaction(data)
        if (!editing) toast('Dinero movido')
      } else {
        if (!goalId) return fail('Elige una meta')
        const g = snap.goalById.get(goalId)!
        if (dir === 'in') {
          if (cents > snap.totals.free) return fail(`Solo tienes ${formatMoney(Math.max(0, snap.totals.free))} libres`)
          await addGoalEntry(goalId, cents, 'contribution', note.trim(), date)
          const reached = g.saved < g.goal.target && g.saved + cents >= g.goal.target
          if (reached) {
            haptic('success')
            celebrate()
            toast(`¡${g.goal.name} ya tiene todo el dinero!`)
          } else toast(`${formatMoney(cents)} apartados para ${g.goal.name}`)
        } else {
          if (cents > g.saved) return fail(`En «${g.goal.name}» solo hay ${formatMoney(g.saved)}`)
          await addGoalEntry(goalId, -cents, 'withdrawal', note.trim(), date)
          toast(`${formatMoney(cents)} vuelven a tu dinero libre`)
        }
      }
      haptic('success')
      close()
    } catch (e) {
      fail('No se ha podido guardar. Inténtalo otra vez')
      console.error(e)
    }
  }

  function fail(msg: string) {
    setError(msg)
    haptic('warning')
  }

  function afterExpense(created: Transaction) {
    const cat = ds.categories.find((c) => c.id === created.categoryId)
    const over = !created.goalId && created.date === today && snap.plan.remainingToday - created.amount < 0
    let text = `${cat?.name ?? 'Gasto'}: ${formatMoney(created.amount)} apuntado`
    if (over) {
      haptic('warning')
      text = `Hoy te pasas ${formatMoney(created.amount - Math.max(0, snap.plan.remainingToday))} del margen`
    } else if (!created.goalId && cat && cat.kind !== 'essential') {
      const imp = spendImpact(created.amount, snap.goals)
      if (imp) text += ` · retrasa ${imp.goal.name} ${pluralDays(imp.days)}`
    }
    toast(text, {
      label: 'Deshacer',
      onClick: async () => {
        await deleteTransaction(created.id)
        await db.transactions.delete(created.id)
      },
    })
  }

  async function remove() {
    if (!tx) return
    await deleteTransaction(tx.id)
    haptic('light')
    toast('Movido a la papelera', { label: 'Deshacer', onClick: () => restoreTransaction(tx.id) })
    close()
  }

  async function quickTemplate(id: string) {
    const t = ds.templates.find((x) => x.id === id)
    if (!t) return
    const created = await addTransaction({ date: today, type: 'expense', amount: t.amount, accountId: t.accountId ?? lastAccount, categoryId: t.categoryId, note: t.name })
    haptic('success')
    afterExpense(created)
    close()
  }

  const title = editing ? 'Editar movimiento' : undefined
  const tone = kind === 'income' ? 'var(--accent-text)' : undefined

  if (readOnly && tx) {
    return (
      <>
        <SheetHeader title={tx.type === 'debt' ? 'Préstamo' : 'Ajuste de saldo'} onClose={close} />
        <div className="sheet-body stack">
          <AmountDisplay text={(tx.amount < 0 ? '−' : '+') + centsToKeypad(Math.abs(tx.amount))} />
          <p className="center muted">{tx.note}</p>
          <p className="center faint small">{formatShort(tx.date, today)}</p>
          <button className="btn danger block" onClick={remove}>
            <Icon name="trash" /> Borrar
          </button>
        </div>
      </>
    )
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1 }}>
      <SheetHeader
        title={title}
        left={
          <button className="icon-btn" onClick={close} style={{ color: 'var(--text2)' }}>
            Cancelar
          </button>
        }
        right={
          editing ? (
            <button className="icon-btn bad" onClick={remove} aria-label="Borrar">
              <Icon name="trash" />
            </button>
          ) : null
        }
      />
      <div style={{ padding: '0 var(--pad)', flex: '0 0 auto' }}>
        <Segmented
          value={kind}
          onChange={(v) => {
            setKind(v)
            setError(null)
          }}
          label="Tipo de movimiento"
          options={
            editing
              ? [
                  { value: 'expense', label: 'Gasto' },
                  { value: 'income', label: 'Ingreso' },
                  { value: 'transfer', label: 'Mover' },
                ]
              : [
                  { value: 'expense', label: 'Gasto' },
                  { value: 'income', label: 'Ingreso' },
                  { value: 'transfer', label: 'Mover' },
                  { value: 'goal', label: 'Meta' },
                ]
          }
        />
      </div>

      <div className="sheet-body" style={{ paddingBottom: 8, display: 'flex', flexDirection: 'column', gap: 12 }}>
        {!editing && kind === 'expense' && ds.templates.length > 0 && !amount && (
          <div className="chips" aria-label="Gastos rápidos">
            {ds.templates.map((t) => {
              const c = ds.categories.find((x) => x.id === t.categoryId)
              return (
                <Chip key={t.id} icon={c?.icon ?? 'zap'} color={c?.color} onClick={() => quickTemplate(t.id)}>
                  {t.name} · {formatMoney(t.amount)}
                </Chip>
              )
            })}
          </div>
        )}

        <AmountDisplay text={amount} tone={tone} />
        {kind === 'goal' && goalId && (
          <p className="center small muted" style={{ marginTop: -6 }}>
            {dir === 'in' ? `Libre ahora: ${formatMoney(Math.max(0, snap.totals.free))}` : `En la meta: ${formatMoney(snap.goalById.get(goalId)?.saved ?? 0)}`}
          </p>
        )}

        {kind === 'expense' && (
          <>
            <div className="chips two-rows" aria-label="Categoría">
              {categories.map((c) => (
                <Chip key={c.id} icon={c.icon} color={c.color} selected={categoryId === c.id} onClick={() => setCategoryId(c.id)}>
                  {c.name}
                </Chip>
              ))}
            </div>
            <AccountChips accounts={accounts} value={accountId} onChange={setAccountId} />
          </>
        )}

        {kind === 'income' && (
          <>
            <div className="chips two-rows" aria-label="Tipo de ingreso">
              {INCOME_SOURCES.map((s) => (
                <Chip key={s.value} icon={s.icon} selected={source === s.value} onClick={() => setSource(s.value)}>
                  {s.label}
                </Chip>
              ))}
            </div>
            <AccountChips accounts={accounts} value={accountId} onChange={setAccountId} />
          </>
        )}

        {kind === 'transfer' && (
          <>
            <div className="tiny muted" style={{ paddingLeft: 4 }}>
              Desde
            </div>
            <AccountChips accounts={accounts} value={accountId} onChange={setAccountId} />
            <div className="tiny muted" style={{ paddingLeft: 4 }}>
              Hacia
            </div>
            <AccountChips accounts={accounts.filter((a) => a.id !== accountId)} value={toAccountId} onChange={setToAccountId} />
          </>
        )}

        {kind === 'goal' && (
          <>
            <Segmented
              value={dir}
              onChange={setDir}
              options={[
                { value: 'in', label: 'Aportar' },
                { value: 'out', label: 'Retirar' },
              ]}
            />
            {goals.length ? (
              <div className="chips">
                {goals.map((g) => (
                  <Chip key={g.goal.id} icon={g.goal.icon} color={g.goal.color} selected={goalId === g.goal.id} onClick={() => setGoalId(g.goal.id)}>
                    {g.goal.name}
                  </Chip>
                ))}
              </div>
            ) : (
              <p className="small muted center">Aún no tienes metas. Créalas en la pestaña Metas.</p>
            )}
          </>
        )}

        <div className="chips" aria-label="Fecha">
          <Chip selected={date === today} onClick={() => setDate(today)} icon="calendar">
            Hoy
          </Chip>
          <Chip selected={date === addDays(today, -1)} onClick={() => setDate(addDays(today, -1))}>
            Ayer
          </Chip>
          <label className="chip no-icon" aria-pressed={date !== today && date !== addDays(today, -1)} style={{ position: 'relative' }}>
            {date !== today && date !== addDays(today, -1) ? formatShort(date, today) : 'Otro día'}
            <input
              type="date"
              value={date}
              max={addDays(today, 366)}
              onChange={(e) => e.target.value && setDate(e.target.value)}
              style={{ position: 'absolute', inset: 0, opacity: 0, width: '100%' }}
              aria-label="Elegir fecha"
            />
          </label>
          {kind !== 'goal' && (
            <Chip selected={more} onClick={() => setMore(!more)} icon="sliders">
              Más
            </Chip>
          )}
        </div>

        {(more || kind === 'goal') && (
          <div className="stack gap-s">
            <input className="input" placeholder={kind === 'expense' ? 'Nota (p. ej. cena con Ana)' : 'Nota'} value={note} onChange={(e) => setNote(e.target.value)} maxLength={120} />
            {kind === 'expense' && (
              <>
                <div className="card" style={{ padding: '10px 14px' }}>
                  <div className="spread">
                    <div>
                      <div style={{ fontWeight: 500, fontSize: 15 }}>Pagado con dinero de una meta</div>
                      <div className="tiny faint">No cuenta en tu margen del día</div>
                    </div>
                    <Switch checked={!!spendGoal} onChange={(v) => setSpendGoal(v ? goals.find((g) => g.saved > 0)?.goal.id ?? null : null)} label="Pagado con meta" />
                  </div>
                  {spendGoal !== null && (
                    <div className="chips" style={{ marginTop: 10 }}>
                      {goals
                        .filter((g) => g.saved > 0 || g.goal.id === spendGoal)
                        .map((g) => (
                          <Chip key={g.goal.id} icon={g.goal.icon} color={g.goal.color} selected={spendGoal === g.goal.id} onClick={() => setSpendGoal(g.goal.id)}>
                            {g.goal.name} · {formatMoney(g.saved, { decimals: 'none' })}
                          </Chip>
                        ))}
                    </div>
                  )}
                </div>
                <div className="card spread" style={{ padding: '10px 14px' }}>
                  <div>
                    <div style={{ fontWeight: 500, fontSize: 15 }}>Compra excepcional</div>
                    <div className="tiny faint">No cuenta para tu ritmo medio de gasto</div>
                  </div>
                  <Switch checked={exceptional} onChange={setExceptional} label="Compra excepcional" />
                </div>
              </>
            )}
          </div>
        )}
      </div>

      <div style={{ padding: '6px var(--pad) calc(var(--safe-bottom) + 10px)', flex: '0 0 auto', background: 'var(--bg)' }}>
        {error && (
          <div className="error-text center" role="alert" style={{ marginBottom: 6, fontSize: 14 }}>
            {error}
          </div>
        )}
        <Keypad
          value={amount}
          onChange={(v) => {
            setAmount(v)
            if (error) setError(null)
          }}
        />
        <button className="btn primary block" style={{ marginTop: 8 }} onClick={save}>
          {editing ? 'Guardar cambios' : kind === 'goal' ? (dir === 'in' ? 'Apartar' : 'Retirar') : 'Guardar'}
        </button>
      </div>
    </div>
  )
}

function AccountChips({ accounts, value, onChange }: { accounts: { id: string; name: string; icon: string; color: string }[]; value: string; onChange: (id: string) => void }) {
  return (
    <div className="chips" aria-label="Cuenta">
      {accounts.map((a) => (
        <Chip key={a.id} icon={a.icon} color={a.color} selected={value === a.id} onClick={() => onChange(a.id)}>
          {a.name}
        </Chip>
      ))}
    </div>
  )
}

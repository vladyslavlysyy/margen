import { useMemo, useState } from 'react'
import { acknowledgePriceChange, saveRecurring, setBudgets, updateSettings } from '../db/repo'
import { db } from '../db/db'
import type { Cents, Frequency, Recurring } from '../db/types'
import { capForGoal } from '../engine/advice'
import { diffDays, formatLong, formatShort, periodLabel, pluralDays, addMonths, formatIn, capitalize } from '../engine/dates'
import { formatMoney, parseMoney, centsToKeypad } from '../engine/money'
import { frequencyLabel, monthlyEquivalent } from '../engine/recurring'
import { EMPTY_SCENARIO, runScenario, type Scenario } from '../engine/simulate'
import { Icon, IconBubble } from '../lib/icons'
import { haptic } from '../lib/platform'
import { useApp } from '../state/app'
import { MarginBar } from '../ui/charts'
import { Badge, Button, Chip, Empty, Field, KV, LargeHeader, ListRow, Money, NavHeader, Page, Section, Segmented, Switch } from '../ui/kit'
import { SheetBody, SheetHeader } from '../ui/sheet'
import { InsightList } from './home'
import { ConfirmSheet } from './goals'

export function PlanScreen() {
  const { snap, ds, today, push, openSheet } = useApp()
  const p = snap.plan
  const elapsed = diffDays(p.period.start, today) + 1
  const totalDays = diffDays(p.period.start, p.period.end) + 1
  const expectedSpend = Math.round((p.periodBudget * elapsed) / totalDays)
  const budgeted = snap.categories.filter((c) => c.budget)
  const fixedMonthly = snap.capacity.monthlyFixed
  const subs = ds.recurring.filter((r) => r.active && r.type === 'expense')

  return (
    <Page>
      <LargeHeader eyebrow={periodLabel(p.period)} title="Plan" />

      <div className="card">
        <div className="tiny muted">{p.untilPeriodEnd >= 0 ? `Te quedan para gastar hasta el ${formatShort(p.period.end, today)}` : 'Este mes vas por encima del plan'}</div>
        <div className="num" style={{ fontSize: 34, fontWeight: 700, letterSpacing: '-0.02em' }}>
          {formatMoney(Math.abs(p.untilPeriodEnd))}
        </div>
        <div style={{ margin: '14px 0 8px' }}>
          <MarginBar value={p.spentPeriod} max={Math.max(p.periodBudget, p.spentPeriod, 1)} mark={expectedSpend} tone={p.spentPeriod > p.periodBudget ? 'over' : p.spentPeriod > expectedSpend ? 'tight' : 'ok'} />
        </div>
        <div className="spread tiny muted">
          <span>
            Gastado <span className="num">{formatMoney(p.spentPeriod, { decimals: 'none' })}</span>
          </span>
          <span>
            Presupuesto <span className="num">{formatMoney(p.periodBudget, { decimals: 'none' })}</span>
          </span>
        </div>
        <div style={{ marginTop: 12 }}>
          <KV label="Al día" value={formatMoney(p.dailyAllowance)} />
          <KV label="Días que quedan" value={pluralDays(p.daysLeftInPeriod)} />
          {snap.pace && <KV label="Tu ritmo real" value={`${formatMoney(snap.pace.perDay)}/día`} tone={snap.pace.perDay > p.dailyAllowance ? 'warn' : ''} />}
          {snap.projection !== null && !p.usesHorizon && <KV label="A este ritmo gastarás" value={formatMoney(snap.projection, { decimals: 'none' })} tone={snap.projection > p.periodBudget ? 'warn' : ''} />}
        </div>
      </div>

      {p.usesHorizon && (
        <div className="card" style={{ marginTop: 12 }}>
          <div className="spread">
            <div>
              <div style={{ fontWeight: 600 }}>Tu dinero debe durar hasta</div>
              <div className="small muted">Sin ingresos fijos, lo libre se reparte hasta esa fecha.</div>
            </div>
          </div>
          <input
            className="input"
            type="date"
            style={{ marginTop: 10 }}
            value={p.windowEnd}
            min={today}
            onChange={(e) => e.target.value && updateSettings({ planUntil: e.target.value })}
            aria-label="Fecha hasta la que debe durar el dinero"
          />
          {snap.capacity.runwayDays !== null && (
            <p className="small muted" style={{ marginTop: 8 }}>
              Al ritmo actual, tu dinero libre te dura unos <strong>{pluralDays(snap.capacity.runwayDays)}</strong>.
            </p>
          )}
        </div>
      )}

      <Section title="Cómo sale la cuenta">
        <div className="card">
          <KV label="Dinero libre" value={formatMoney(p.free)} />
          <KV label="+ Ingresos previstos" value={formatMoney(p.expectedIncome)} />
          <KV label="− Gastos fijos pendientes" value={formatMoney(-p.pendingFixed)} />
          <KV label="− Ahorro para metas" value={formatMoney(-p.plannedSavings)} />
          <KV label={p.usesHorizon ? `Disponible hasta el ${formatShort(p.windowEnd, today)}` : 'Disponible este mes'} value={formatMoney(p.available)} total tone={p.available < 0 ? 'bad' : ''} />
        </div>
      </Section>

      <Section title="Tu mes tipo">
        <div className="card">
          <KV label="Ingresos" value={formatMoney(snap.capacity.monthlyIncome)} />
          <KV label="Gastos fijos" value={formatMoney(-fixedMonthly)} />
          <KV label="Día a día (media)" value={snap.capacity.monthlyVariable !== null ? formatMoney(-snap.capacity.monthlyVariable) : 'Aún sin datos'} />
          <KV
            label={snap.capacity.capacity !== null && snap.capacity.capacity < 0 ? 'Gastas más de lo que entra' : 'Te sobra para ahorrar'}
            value={snap.capacity.capacity !== null ? formatMoney(snap.capacity.capacity) : '—'}
            total
            tone={snap.capacity.capacity !== null && snap.capacity.capacity < 0 ? 'warn' : 'accent'}
          />
        </div>
        <Button block icon="briefcase" onClick={() => push('income')}>
          Ingresos y trabajo
        </Button>
      </Section>

      <Section title="Topes por categoría" action={<button className="link" onClick={() => openSheet((c) => <BudgetsSheet close={c} />, { tall: true })}>Editar</button>}>
        {budgeted.length === 0 ? (
          <div className="card small muted">Pon un tope a las categorías que más te cuestan y te aviso al llegar al 80 %.</div>
        ) : (
          <div className="card stack" style={{ gap: 14 }}>
            {budgeted.map((c) => (
              <div key={c.category.id}>
                <div className="spread small" style={{ marginBottom: 6 }}>
                  <span className="row-flex" style={{ gap: 8 }}>
                    <Icon name={c.category.icon} size={16} />
                    {c.category.name}
                  </span>
                  <span className="num muted">
                    {formatMoney(c.spent, { decimals: 'none' })} / {formatMoney(c.budget!, { decimals: 'none' })}
                  </span>
                </div>
                <MarginBar value={c.spent} max={Math.max(c.budget!, c.spent)} mark={Math.round((c.budget! * elapsed) / totalDays)} tone={c.pct! >= 1 ? 'over' : c.pct! >= 0.8 ? 'tight' : 'ok'} />
              </div>
            ))}
          </div>
        )}
        <Button block icon="wand" onClick={() => push('cap')}>
          Calcular topes para un objetivo
        </Button>
      </Section>

      <Section title="Gastos fijos y suscripciones" action={<button className="link" onClick={() => push('recurring')}>Ver todos</button>}>
        <div className="card flush">
          {subs.length === 0 ? (
            <ListRow plain title="Ninguno todavía" subtitle="Alquiler, Spotify, móvil… añádelos y se descuentan solos." onClick={() => openSheet((c) => <RecurringEditor close={c} />, { tall: true })} chevron />
          ) : (
            <>
              <ListRow plain title="Al mes" trail={<Money cents={fixedMonthly} />} />
              {subs
                .sort((a, b) => (a.nextDate < b.nextDate ? -1 : 1))
                .slice(0, 3)
                .map((r) => (
                  <ListRow key={r.id} plain title={r.name} subtitle={`${capitalize(formatIn(r.nextDate, today))} · ${frequencyLabel(r).toLowerCase()}`} trail={<Money cents={r.amount} />} onClick={() => openSheet((c) => <RecurringEditor close={c} rule={r} />, { tall: true })} />
                ))}
            </>
          )}
        </div>
      </Section>

      <Section title="¿Y si…?">
        <button className="card tap row-flex" onClick={() => push('simulator')}>
          <IconBubble name="flask" color="#B28DFF" />
          <div className="grow">
            <div style={{ fontWeight: 600 }}>Simulador</div>
            <div className="small muted">Prueba una suscripción nueva, un recorte o una compra y mira cómo cambian tu margen y tus metas.</div>
          </div>
          <Icon name="chevron-right" className="faint" />
        </button>
      </Section>

      <Section title="Consejos">
        {snap.insights.length ? <InsightList items={snap.insights} /> : <div className="card small muted">Todo en orden. Cuando vea algo que te ayude, te lo cuento aquí.</div>}
      </Section>

      <Section>
        <Button block icon="bars" onClick={() => push('reports')}>
          Informes
        </Button>
      </Section>
    </Page>
  )
}

// ============================================================
// Recurrentes
// ============================================================

export function RecurringScreen() {
  const { ds, openSheet, today } = useApp()
  const [showInactive, setShowInactive] = useState(false)
  const list = ds.recurring.filter((r) => r.active || showInactive).sort((a, b) => (a.nextDate < b.nextDate ? -1 : 1))
  const expenses = list.filter((r) => r.type === 'expense')
  const incomes = list.filter((r) => r.type === 'income')
  const monthly = expenses.filter((r) => r.active).reduce((a, r) => a + monthlyEquivalent(r), 0)
  const subsYear = expenses.filter((r) => r.active && r.subscription).reduce((a, r) => a + monthlyEquivalent(r) * 12, 0)
  const row = (r: Recurring) => {
    const c = ds.categories.find((x) => x.id === r.categoryId)
    return (
      <ListRow
        key={r.id}
        icon={<IconBubble name={r.type === 'income' ? 'arrow-in' : c?.icon ?? 'repeat'} color={r.type === 'income' ? '#C6F24E' : c?.color ?? '#B28DFF'} />}
        title={
          <span className="row-flex" style={{ gap: 6 }}>
            {r.name}
            {!r.active && <Badge tone="neutral">Pausado</Badge>}
            {r.previousAmount !== null && r.amount > r.previousAmount && <Badge tone="tight">Subió</Badge>}
          </span>
        }
        subtitle={`${frequencyLabel(r)} · ${r.active ? 'próximo ' + formatShort(r.nextDate, today) : 'sin cobros'}${r.essential ? ' · esencial' : ''}`}
        trail={<Money cents={r.type === 'income' ? r.amount : -r.amount} sign className={r.type === 'income' ? 'accent' : ''} />}
        onClick={() => openSheet((cl) => <RecurringEditor close={cl} rule={r} />, { tall: true })}
      />
    )
  }
  return (
    <Page>
      <NavHeader
        title="Fijos y suscripciones"
        right={
          <button className="icon-btn" onClick={() => openSheet((c) => <RecurringEditor close={c} />, { tall: true })} aria-label="Añadir">
            <Icon name="plus" />
          </button>
        }
      />
      <div className="tiles" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <div className="tile">
          <div className="tlabel">Gastos fijos al mes</div>
          <div className="tvalue num">{formatMoney(monthly)}</div>
        </div>
        <div className="tile">
          <div className="tlabel">Suscripciones al año</div>
          <div className="tvalue num">{formatMoney(subsYear, { decimals: 'none' })}</div>
        </div>
      </div>
      {list.length === 0 ? (
        <Empty icon="repeat" title="Sin gastos fijos" body="Añade el alquiler, Spotify, el móvil… Se descuentan solos de lo que puedes gastar." action={<Button variant="primary" icon="plus" onClick={() => openSheet((c) => <RecurringEditor close={c} />, { tall: true })}>Añadir</Button>} />
      ) : (
        <>
          {expenses.length > 0 && (
            <Section title="Gastos">
              <div className="card flush">{expenses.map(row)}</div>
            </Section>
          )}
          {incomes.length > 0 && (
            <Section title="Ingresos fijos">
              <div className="card flush">{incomes.map(row)}</div>
            </Section>
          )}
        </>
      )}
      <div className="spread card" style={{ marginTop: 16, padding: '10px 14px' }}>
        <span>Mostrar pausados</span>
        <Switch checked={showInactive} onChange={setShowInactive} label="Mostrar pausados" />
      </div>
    </Page>
  )
}

const FREQS: { value: string; label: string; f: Frequency; every: number }[] = [
  { value: 'm1', label: 'Mensual', f: 'monthly', every: 1 },
  { value: 'y1', label: 'Anual', f: 'yearly', every: 1 },
  { value: 'w1', label: 'Semanal', f: 'weekly', every: 1 },
  { value: 'm3', label: 'Trimestral', f: 'monthly', every: 3 },
]

const RECURRING_PRESETS = [
  { name: 'Alquiler', amount: 35000, essential: true, sub: false, cat: 'Casa' },
  { name: 'Spotify', amount: 1199, essential: false, sub: true, cat: 'Suscripciones' },
  { name: 'Netflix', amount: 1299, essential: false, sub: true, cat: 'Suscripciones' },
  { name: 'Móvil', amount: 1200, essential: true, sub: false, cat: 'Móvil e internet' },
  { name: 'Gimnasio', amount: 2990, essential: false, sub: true, cat: 'Salud' },
  { name: 'Abono transporte', amount: 2000, essential: true, sub: false, cat: 'Transporte' },
]

export function RecurringEditor({ close, rule, preset }: { close: () => void; rule?: Recurring; preset?: { name: string; amount: Cents; freq: string } }) {
  const { ds, today, toast } = useApp()
  const [type, setType] = useState<'expense' | 'income'>(rule?.type ?? 'expense')
  const [name, setName] = useState(rule?.name ?? preset?.name ?? '')
  const [amount, setAmount] = useState(rule ? centsToKeypad(rule.amount) : preset ? centsToKeypad(preset.amount) : '')
  const [freq, setFreq] = useState(FREQS.find((f) => f.f === rule?.frequency && f.every === rule?.every)?.value ?? (rule ? 'custom' : preset?.freq ?? 'm1'))
  const [anchor, setAnchor] = useState(rule?.nextDate ?? today)
  const [accountId, setAccountId] = useState(rule?.accountId ?? ds.accounts.find((a) => a.type === 'card')?.id ?? ds.accounts[0]?.id ?? '')
  const [categoryId, setCategoryId] = useState<string | null>(rule?.categoryId ?? (preset ? ds.categories.find((c) => c.name === 'Suscripciones')?.id ?? null : null))
  const [essential, setEssential] = useState(rule?.essential ?? false)
  const [subscription, setSubscription] = useState(rule?.subscription ?? true)
  const [autoConfirm, setAutoConfirm] = useState(rule?.autoConfirm ?? true)
  const [active, setActive] = useState(rule?.active ?? true)
  const [endDate, setEndDate] = useState(rule?.endDate ?? '')
  const [error, setError] = useState<string | null>(null)
  const f = FREQS.find((x) => x.value === freq)
  const cents = parseMoney(amount) ?? 0

  async function save() {
    if (!name.trim()) return setError('Ponle un nombre')
    if (cents <= 0) return setError('Escribe el importe')
    if (!accountId) return setError('Elige una cuenta')
    if (type === 'expense' && !categoryId) return setError('Elige una categoría')
    await saveRecurring({
      ...(rule ?? {}),
      name: name.trim(),
      type,
      amount: cents,
      frequency: f?.f ?? rule!.frequency,
      every: f?.every ?? rule!.every,
      anchorDate: rule && rule.nextDate === anchor ? rule.anchorDate : anchor,
      ...(rule && rule.nextDate !== anchor ? { nextDate: anchor } : {}),
      accountId,
      categoryId: type === 'expense' ? categoryId : null,
      incomeSource: type === 'income' ? rule?.incomeSource ?? 'received' : null,
      essential,
      subscription: type === 'expense' && subscription,
      autoConfirm,
      active,
      endDate: endDate || null,
    })
    if (rule && rule.nextDate !== anchor) await db.recurring.update(rule.id, { nextDate: anchor, anchorDate: anchor })
    haptic('success')
    toast(rule ? 'Guardado' : `${name.trim()} añadido`)
    close()
  }

  return (
    <>
      <SheetHeader
        title={rule ? 'Editar fijo' : 'Nuevo gasto fijo'}
        left={
          <button className="icon-btn" onClick={close} style={{ color: 'var(--text2)' }}>
            Cancelar
          </button>
        }
        right={
          <button className="icon-btn" style={{ fontWeight: 600 }} onClick={save}>
            Guardar
          </button>
        }
      />
      <SheetBody>
        <div className="stack">
          <Segmented
            value={type}
            onChange={setType}
            options={[
              { value: 'expense', label: 'Gasto' },
              { value: 'income', label: 'Ingreso' },
            ]}
          />
          {!rule && type === 'expense' && (
            <div className="chips">
              {RECURRING_PRESETS.map((p) => (
                <Chip
                  key={p.name}
                  selected={name === p.name}
                  onClick={() => {
                    setName(p.name)
                    setAmount(centsToKeypad(p.amount))
                    setEssential(p.essential)
                    setSubscription(p.sub)
                    setCategoryId(ds.categories.find((c) => c.name === p.cat)?.id ?? null)
                  }}
                >
                  {p.name}
                </Chip>
              ))}
            </div>
          )}
          <Field label="Nombre">
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={type === 'expense' ? 'Spotify' : 'Paga, beca…'} maxLength={40} />
          </Field>
          <Field label="Importe">
            <input className="input money" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="11,99 €" />
          </Field>
          {rule?.previousAmount !== null && rule?.previousAmount !== undefined && (
            <div className="banner amber small">
              <span className="grow">Antes costaba {formatMoney(rule.previousAmount)}.</span>
              <Button small onClick={() => acknowledgePriceChange(rule.id).then(() => toast('Entendido'))}>
                Vale
              </Button>
            </div>
          )}
          <Field label="Cada cuánto">
            <div className="chips wrap">
              {FREQS.map((x) => (
                <Chip key={x.value} selected={freq === x.value} onClick={() => setFreq(x.value)}>
                  {x.label}
                </Chip>
              ))}
              {freq === 'custom' && rule && <Chip selected>{frequencyLabel(rule)}</Chip>}
            </div>
          </Field>
          <Field label={rule ? 'Próximo cobro' : 'Primer cobro'}>
            <input className="input" type="date" value={anchor} onChange={(e) => e.target.value && setAnchor(e.target.value)} />
          </Field>
          {type === 'expense' && (
            <Field label="Categoría">
              <div className="chips two-rows">
                {ds.categories
                  .filter((c) => !c.archived)
                  .map((c) => (
                    <Chip key={c.id} icon={c.icon} color={c.color} selected={categoryId === c.id} onClick={() => setCategoryId(c.id)}>
                      {c.name}
                    </Chip>
                  ))}
              </div>
            </Field>
          )}
          <Field label="Cuenta">
            <div className="chips">
              {ds.accounts
                .filter((a) => !a.archived)
                .map((a) => (
                  <Chip key={a.id} icon={a.icon} color={a.color} selected={accountId === a.id} onClick={() => setAccountId(a.id)}>
                    {a.name}
                  </Chip>
                ))}
            </div>
          </Field>
          <div className="card flush">
            <ToggleRow title="Esencial" subtitle="No se propone recortarlo" checked={essential} onChange={setEssential} />
            {type === 'expense' && <ToggleRow title="Es una suscripción" subtitle="Para avisarte de subidas y duplicados" checked={subscription} onChange={setSubscription} />}
            <ToggleRow title="Apuntar solo" subtitle="Si lo apagas, te pregunto cada vez" checked={autoConfirm} onChange={setAutoConfirm} />
            {rule && <ToggleRow title="Activo" subtitle="Apágalo para pausarlo" checked={active} onChange={setActive} />}
          </div>
          <Field label="Termina (opcional)">
            <input className="input" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </Field>
          {cents > 0 && f && (
            <p className="small muted">
              Equivale a {formatMoney(monthlyEquivalent({ amount: cents, frequency: f.f, every: f.every }))} al mes · {formatMoney(monthlyEquivalent({ amount: cents, frequency: f.f, every: f.every }) * 12, { decimals: 'none' })} al año.
            </p>
          )}
          {error && <div className="error-text">{error}</div>}
          <Button variant="primary" block onClick={save}>
            Guardar
          </Button>
          {rule && <DeleteRecurring rule={rule} close={close} />}
        </div>
      </SheetBody>
    </>
  )
}

function DeleteRecurring({ rule, close }: { rule: Recurring; close: () => void }) {
  const { openSheet, toast } = useApp()
  return (
    <Button
      variant="danger"
      block
      onClick={() =>
        openSheet((c) => (
          <ConfirmSheet
            close={c}
            title={`¿Borrar ${rule.name}?`}
            body="Los cobros ya apuntados se quedan en tus movimientos. Si solo quieres dejarlo un tiempo, mejor desactívalo."
            confirm="Borrar"
            danger
            onConfirm={async () => {
              await db.recurring.delete(rule.id)
              toast('Borrado')
              close()
            }}
          />
        ))
      }
    >
      Borrar
    </Button>
  )
}

export function ToggleRow({ title, subtitle, checked, onChange }: { title: string; subtitle?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return <ListRow plain title={title} subtitle={subtitle} trail={<Switch checked={checked} onChange={onChange} label={title} />} />
}

// ============================================================
// Topes por categoría
// ============================================================

export function BudgetsSheet({ close, preset }: { close: () => void; preset?: Record<string, Cents> }) {
  const { ds, snap, toast } = useApp()
  const cats = ds.categories.filter((c) => !c.archived)
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(cats.map((c) => [c.id, preset?.[c.id] !== undefined ? centsToKeypad(preset[c.id]) : c.monthlyBudget ? centsToKeypad(c.monthlyBudget) : ''])),
  )
  const stat = new Map(snap.categories.map((c) => [c.category.id, c]))
  const total = Object.values(values).reduce((a, v) => a + (parseMoney(v) ?? 0), 0)
  return (
    <>
      <SheetHeader
        title="Topes al mes"
        left={
          <button className="icon-btn" onClick={close} style={{ color: 'var(--text2)' }}>
            Cancelar
          </button>
        }
        right={
          <button
            className="icon-btn"
            style={{ fontWeight: 600 }}
            onClick={async () => {
              await setBudgets(Object.fromEntries(cats.map((c) => [c.id, values[c.id] ? parseMoney(values[c.id]) || null : null])))
              toast('Topes guardados')
              close()
            }}
          >
            Guardar
          </button>
        }
      />
      <SheetBody>
        <p className="small muted" style={{ marginBottom: 10 }}>
          Deja vacío lo que no quieras limitar. Te aviso al 80 % y si te pasas. Total: <strong className="num">{formatMoney(total)}</strong>
        </p>
        <div className="card flush">
          {cats.map((c) => (
            <div key={c.id} className="list-row">
              <IconBubble name={c.icon} color={c.color} size={34} />
              <div className="grow">
                <div className="title ellipsis">{c.name}</div>
                <div className="subtitle">
                  Este mes {formatMoney(stat.get(c.id)?.spent ?? 0, { decimals: 'none' })} · media {formatMoney(stat.get(c.id)?.prevAvg ?? 0, { decimals: 'none' })}
                </div>
              </div>
              <input
                className="input money"
                inputMode="decimal"
                style={{ width: 100, height: 42, textAlign: 'right' }}
                value={values[c.id]}
                placeholder="—"
                onChange={(e) => setValues({ ...values, [c.id]: e.target.value })}
                aria-label={`Tope para ${c.name}`}
              />
            </div>
          ))}
        </div>
      </SheetBody>
    </>
  )
}

// ============================================================
// Asistente: tope de gasto para llegar a un objetivo
// ============================================================

export function CapScreen() {
  const { ds, snap, today, openSheet } = useApp()
  const goals = snap.goals.filter((g) => g.goal.status === 'active' && g.remaining > 0)
  const [goalId, setGoalId] = useState<string | 'custom'>(goals[0]?.goal.id ?? 'custom')
  const [customAmount, setCustomAmount] = useState('')
  const [deadline, setDeadline] = useState(goals[0]?.goal.targetDate ?? addMonths(today, 6))
  const g = goalId !== 'custom' ? snap.goalById.get(goalId) : null
  const target = g ? g.goal.target : parseMoney(customAmount) ?? 0
  const saved = g ? g.saved : 0
  const plan = useMemo(() => (target > 0 && deadline > today ? capForGoal(ds, today, target, saved, deadline, g?.goal.id, snap.goals) : null), [ds, today, target, saved, deadline, g, snap.goals])
  const cat = new Map(ds.categories.map((c) => [c.id, c]))

  return (
    <Page>
      <NavHeader title="Tope para un objetivo" />
      <p className="small muted" style={{ marginBottom: 12 }}>
        Dime qué quieres reunir y para cuándo. Te digo cuánto puedes gastar como máximo cada mes y cómo repartirlo.
      </p>
      <div className="chips" style={{ marginBottom: 12 }}>
        {goals.map((x) => (
          <Chip
            key={x.goal.id}
            icon={x.goal.icon}
            color={x.goal.color}
            selected={goalId === x.goal.id}
            onClick={() => {
              setGoalId(x.goal.id)
              if (x.goal.targetDate) setDeadline(x.goal.targetDate)
            }}
          >
            {x.goal.name}
          </Chip>
        ))}
        <Chip selected={goalId === 'custom'} onClick={() => setGoalId('custom')} icon="pencil">
          Otra cantidad
        </Chip>
      </div>
      <div className="stack">
        {goalId === 'custom' && (
          <Field label="Quiero ahorrar">
            <input className="input money" inputMode="decimal" value={customAmount} onChange={(e) => setCustomAmount(e.target.value)} placeholder="600 €" />
          </Field>
        )}
        <Field label="Para el">
          <input className="input" type="date" value={deadline} min={today} onChange={(e) => e.target.value && setDeadline(e.target.value)} />
        </Field>
      </div>

      {plan && (
        <>
          <Section title="Tu tope">
            <div className="card">
              <div className="tiny muted">Puedes gastar en el día a día como máximo</div>
              <div className="num" style={{ fontSize: 34, fontWeight: 700 }}>
                {formatMoney(Math.max(0, plan.variableCap))}
                <span className="small muted" style={{ fontWeight: 500 }}>
                  {' '}
                  /mes
                </span>
              </div>
              <Badge tone={plan.feasible ? 'ok' : 'over'}>{plan.feasible ? 'Es posible' : 'Así no llegas'}</Badge>
              <div style={{ marginTop: 12 }}>
                <KV label={`Apartar para «${g?.goal.name ?? 'tu objetivo'}»`} value={formatMoney(plan.neededMonthly)} />
                <KV label="Ingresos al mes" value={formatMoney(plan.monthlyIncome)} />
                <KV label="Parte de tu dinero libre" value={formatMoney(plan.freeShare)} />
                <KV label="Gastos fijos" value={formatMoney(-plan.monthlyFixed)} />
                <KV label="Otras metas" value={formatMoney(-plan.otherGoalsMonthly)} />
                <KV label={`Durante ${String(Math.round(plan.months * 10) / 10).replace('.', ',')} meses`} value="" />
              </div>
              {!plan.feasible && (
                <p className="small warn" style={{ marginTop: 8 }}>
                  {plan.variableCap <= 0
                    ? 'No te queda nada para el día a día. Prueba con una fecha más lejana o un objetivo menor.'
                    : `Tus gastos esenciales suelen ser ${formatMoney(plan.essentialsFloor)} al mes, más que el tope. Mueve la fecha o baja el objetivo.`}
                </p>
              )}
            </div>
          </Section>
          {plan.variableCap > 0 && (
            <Section title="Reparto sugerido">
              <div className="card flush">
                {plan.perCategory
                  .filter((p) => p.amount > 0)
                  .sort((a, b) => b.amount - a.amount)
                  .map((p) => {
                    const c = cat.get(p.categoryId)!
                    return <ListRow key={p.categoryId} icon={<IconBubble name={c.icon} color={c.color} size={34} />} title={c.name} subtitle={p.essential ? 'Esencial' : undefined} trail={<Money cents={p.amount} decimals="none" />} />
                  })}
              </div>
              <Button variant="primary" block onClick={() => openSheet((cl) => <BudgetsSheet close={cl} preset={Object.fromEntries(plan.perCategory.map((p) => [p.categoryId, p.amount]))} />, { tall: true })}>
                Revisar y aplicar como topes
              </Button>
            </Section>
          )}
        </>
      )}
      {!plan && <p className="small muted" style={{ marginTop: 16 }}>Elige un objetivo y una fecha futura.</p>}
      {g && deadline && g.goal.targetDate !== deadline && (
        <p className="tiny faint" style={{ marginTop: 10 }}>
          La fecha de la meta es {g.goal.targetDate ? formatLong(g.goal.targetDate, today) : 'sin fecha'}; aquí solo estás probando otra.
        </p>
      )}
    </Page>
  )
}

// ============================================================
// Simulador
// ============================================================

export function SimulatorScreen() {
  const { ds, today, openSheet } = useApp()
  const [sc, setSc] = useState<Scenario>(EMPTY_SCENARIO)
  const [newName, setNewName] = useState('')
  const [newAmount, setNewAmount] = useState('')
  const [newFreq, setNewFreq] = useState('m1')
  const [catId, setCatId] = useState<string | null>(null)
  const [catDelta, setCatDelta] = useState('')
  const [catSign, setCatSign] = useState<'less' | 'more'>('less')
  const [extra, setExtra] = useState('')
  const [income, setIncome] = useState('')
  const [oneOff, setOneOff] = useState('')

  const scenario: Scenario = useMemo(() => {
    const f = FREQS.find((x) => x.value === newFreq)!
    const amt = parseMoney(newAmount) ?? 0
    const cd = parseMoney(catDelta) ?? 0
    return {
      ...sc,
      newRecurring: amt > 0 ? [{ name: newName || 'Nueva suscripción', type: 'expense', amount: amt, frequency: f.f, every: f.every }] : [],
      categoryMonthlyDelta: catId && cd ? { [catId]: catSign === 'less' ? -cd : cd } : {},
      extraMonthlyToGoals: parseMoney(extra) ?? 0,
      incomeMonthlyDelta: parseMoney(income) ?? 0,
      oneOff: parseMoney(oneOff) ?? 0,
    }
  }, [sc, newName, newAmount, newFreq, catId, catDelta, catSign, extra, income, oneOff])
  const res = useMemo(() => runScenario(ds, today, scenario), [ds, today, scenario])
  const subs = ds.recurring.filter((r) => r.active && r.type === 'expense')
  const changed = JSON.stringify(scenario) !== JSON.stringify(EMPTY_SCENARIO)

  const delta = (a: number | null, b: number | null, money = true) => {
    if (a === null || b === null) return null
    const d = b - a
    if (!d) return <span className="faint"> =</span>
    return <span className={d > 0 ? 'accent' : 'bad'}> {money ? formatMoney(d, { sign: true }) : (d > 0 ? '+' : '') + d}</span>
  }

  return (
    <Page>
      <NavHeader
        title="Simulador"
        right={
          changed ? (
            <button
              className="icon-btn"
              onClick={() => {
                setSc(EMPTY_SCENARIO)
                setNewAmount('')
                setNewName('')
                setCatDelta('')
                setExtra('')
                setIncome('')
                setOneOff('')
              }}
            >
              Limpiar
            </button>
          ) : null
        }
      />
      <div className="card" style={{ position: 'sticky', top: 'calc(var(--safe-top) + 52px)', zIndex: 4 }}>
        <div className="spread">
          <div>
            <div className="tiny muted">Hoy podrías gastar</div>
            <div className="num" style={{ fontSize: 22, fontWeight: 700 }}>
              {formatMoney(res.after.dailyAllowance)}
              <span className="small">{delta(res.before.dailyAllowance, res.after.dailyAllowance)}</span>
            </div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div className="tiny muted">Te sobra al mes</div>
            <div className="num" style={{ fontSize: 22, fontWeight: 700 }}>
              {res.after.capacity !== null ? formatMoney(res.after.capacity, { decimals: 'none' }) : '—'}
              <span className="small">{delta(res.before.capacity, res.after.capacity)}</span>
            </div>
          </div>
        </div>
        {res.after.runwayDays !== null && (
          <div className="small muted" style={{ marginTop: 6 }}>
            Tu dinero libre dura {pluralDays(res.after.runwayDays)}
            {res.before.runwayDays !== null && res.before.runwayDays !== res.after.runwayDays && <> (antes {pluralDays(res.before.runwayDays)})</>}
          </div>
        )}
        {res.after.goals.length > 0 && (
          <div style={{ marginTop: 8 }}>
            {res.after.goals.map((g) => {
              const b = res.before.goals.find((x) => x.id === g.id)
              const diff = b?.eta && g.eta ? diffDays(b.eta, g.eta) : null
              return (
                <div key={g.id} className="kv">
                  <span className="muted ellipsis">{g.name}</span>
                  <span className="num">
                    {g.eta ? formatShort(g.eta, today) : 'sin fecha'}
                    {diff ? <span className={diff > 0 ? 'bad' : 'accent'}> {diff > 0 ? `+${diff}` : diff} d</span> : null}
                  </span>
                </div>
              )
            })}
          </div>
        )}
      </div>

      <Section title="Una suscripción o gasto fijo nuevo">
        <div className="card stack">
          <input className="input" placeholder="Nombre (p. ej. Disney+)" value={newName} onChange={(e) => setNewName(e.target.value)} />
          <div className="row-flex">
            <input className="input money grow" inputMode="decimal" placeholder="Importe" value={newAmount} onChange={(e) => setNewAmount(e.target.value)} />
          </div>
          <div className="chips wrap">
            {FREQS.slice(0, 3).map((x) => (
              <Chip key={x.value} selected={newFreq === x.value} onClick={() => setNewFreq(x.value)}>
                {x.label}
              </Chip>
            ))}
          </div>
          {(parseMoney(newAmount) ?? 0) > 0 && (
            <Button
              small
              icon="plus"
              onClick={() => openSheet((c) => <RecurringEditor close={c} preset={{ name: newName, amount: parseMoney(newAmount) ?? 0, freq: newFreq }} />, { tall: true })}
            >
              Me convence: guardarla
            </Button>
          )}
        </div>
      </Section>

      {subs.length > 0 && (
        <Section title="Dejar de pagar…">
          <div className="card flush">
            {subs.map((r) => (
              <ToggleRow
                key={r.id}
                title={r.name}
                subtitle={`${formatMoney(monthlyEquivalent(r))}/mes`}
                checked={sc.pauseRecurringIds.includes(r.id)}
                onChange={(v) => setSc((s) => ({ ...s, pauseRecurringIds: v ? [...s.pauseRecurringIds, r.id] : s.pauseRecurringIds.filter((x) => x !== r.id) }))}
              />
            ))}
          </div>
        </Section>
      )}

      <Section title="Gastar distinto en una categoría">
        <div className="card stack">
          <div className="chips two-rows">
            {ds.categories
              .filter((c) => !c.archived)
              .map((c) => (
                <Chip key={c.id} icon={c.icon} color={c.color} selected={catId === c.id} onClick={() => setCatId(catId === c.id ? null : c.id)}>
                  {c.name}
                </Chip>
              ))}
          </div>
          <Segmented
            value={catSign}
            onChange={setCatSign}
            options={[
              { value: 'less', label: 'Gastar menos' },
              { value: 'more', label: 'Gastar más' },
            ]}
          />
          <input className="input money" inputMode="decimal" placeholder="Cuánto al mes" value={catDelta} onChange={(e) => setCatDelta(e.target.value)} />
        </div>
      </Section>

      <Section title="Más cambios">
        <div className="card stack">
          <Field label="Aportar más a mis metas (al mes)">
            <input className="input money" inputMode="decimal" placeholder="0 €" value={extra} onChange={(e) => setExtra(e.target.value)} />
          </Field>
          <Field label="Cambio de ingresos (al mes, usa − para menos)">
            <input className="input money" inputMode="decimal" placeholder="0 €" value={income} onChange={(e) => setIncome(e.target.value)} />
          </Field>
          <Field label="Una compra puntual hoy">
            <input className="input money" inputMode="decimal" placeholder="0 €" value={oneOff} onChange={(e) => setOneOff(e.target.value)} />
          </Field>
        </div>
      </Section>
      <p className="tiny faint" style={{ marginTop: 12 }}>
        Nada de esto se guarda. Los cambios en lo que te sobra al mes se aplican a tus metas según tu modo de reparto.
      </p>
    </Page>
  )
}

export function periodBudgetText(n: Cents) {
  return formatMoney(n)
}

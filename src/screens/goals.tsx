import { Reorder, useDragControls } from 'motion/react'
import { useEffect, useMemo, useState } from 'react'
import { applyAllocation, cancelGoal, deleteGoal, releaseGoalMoney, reorderGoals, saveGoal, setGoalStatus, updateSettings } from '../db/repo'
import type { AllocationMode, Cents, Goal } from '../db/types'
import { allocate, ALLOCATION_LABEL } from '../engine/allocate'
import { goalLevers } from '../engine/advice'
import { GOAL_STATE_LABEL, goalNeeded, type GoalInfo } from '../engine/core'
import { addMonths, formatLong, formatShort } from '../engine/dates'
import { centsToKeypad, formatMoney, keypadToCents, parseMoney } from '../engine/money'
import { Icon, IconBubble, PICKABLE_ICONS } from '../lib/icons'
import { haptic } from '../lib/platform'
import { useApp } from '../state/app'
import { MarginRing } from '../ui/charts'
import { Badge, Button, Chip, Empty, Field, KV, LargeHeader, ListRow, Money, NavHeader, Page, Section, Segmented } from '../ui/kit'
import { AmountDisplay, Keypad, SheetBody, SheetHeader } from '../ui/sheet'
import { expectedMark, GoalCard, goalLine, goalTone } from './home'
import { TxEditor } from './txEditor'
import { PALETTE } from '../db/seed'

export function GoalsScreen() {
  const { snap, openSheet, ds } = useApp()
  const active = snap.goals.filter((g) => g.goal.status === 'active' || g.goal.status === 'paused')
  const closed = snap.goals.filter((g) => g.goal.status === 'done' || g.goal.status === 'cancelled')
  const [order, setOrder] = useState(active.map((g) => g.goal.id))
  const [reordering, setReordering] = useState(false)
  useEffect(() => setOrder(active.map((g) => g.goal.id)), [active.map((g) => g.goal.id).join()]) // eslint-disable-line react-hooks/exhaustive-deps
  const byId = new Map(active.map((g) => [g.goal.id, g]))
  const totalSaved = active.reduce((a, g) => a + g.saved, 0)
  const totalTarget = active.reduce((a, g) => a + g.goal.target, 0)

  return (
    <Page>
      <LargeHeader
        eyebrow={`${formatMoney(totalSaved, { decimals: 'none' })} de ${formatMoney(totalTarget, { decimals: 'none' })}`}
        title="Metas"
        right={
          <button className="icon-btn round" onClick={() => openSheet((c) => <GoalEditor close={c} />, { tall: true })} aria-label="Nueva meta">
            <Icon name="plus" size={22} />
          </button>
        }
      />

      {active.length === 0 ? (
        <Empty
          icon="target"
          title="Aún no tienes metas"
          body="Crea la primera y te digo cuánto aportar y cuándo llegas."
          action={
            <Button variant="primary" icon="plus" onClick={() => openSheet((c) => <GoalEditor close={c} />, { tall: true })}>
              Nueva meta
            </Button>
          }
        />
      ) : (
        <>
          <div className="row-flex" style={{ marginBottom: 12 }}>
            <Button variant="primary" icon="layers" onClick={() => openSheet((c) => <AllocateSheet close={c} />, { tall: true })}>
              Repartir dinero
            </Button>
            <Button icon={reordering ? 'check' : 'grip'} onClick={() => setReordering((r) => !r)}>
              {reordering ? 'Listo' : 'Prioridad'}
            </Button>
          </div>
          <p className="tiny faint" style={{ margin: '-4px 4px 10px' }}>
            {ALLOCATION_LABEL[ds.settings.allocationMode]} · libre: {formatMoney(Math.max(0, snap.totals.free), { decimals: 'none' })}
          </p>

          {reordering ? (
            <Reorder.Group
              axis="y"
              values={order}
              onReorder={(o) => {
                setOrder(o)
                haptic('light')
              }}
              className="plain"
              as="ul"
            >
              {order.map((id, i) =>
                byId.get(id) ? (
                  <ReorderRow
                    key={id}
                    id={id}
                    info={byId.get(id)!}
                    index={i}
                    onDrop={() => {
                      reorderGoals(order)
                    }}
                  />
                ) : null,
              )}
            </Reorder.Group>
          ) : (
            <div className="stack">
              {active.map((g) => (
                <GoalCard key={g.goal.id} info={g} />
              ))}
            </div>
          )}
        </>
      )}

      {closed.length > 0 && (
        <Section title="Cerradas">
          <div className="card flush">
            {closed.map((g) => (
              <GoalRowSmall key={g.goal.id} info={g} />
            ))}
          </div>
        </Section>
      )}
    </Page>
  )
}

function GoalRowSmall({ info }: { info: GoalInfo }) {
  const { go } = useApp()
  return (
    <ListRow
      icon={<IconBubble name={info.goal.icon} color={info.goal.color} />}
      title={info.goal.name}
      subtitle={info.goal.status === 'done' ? `Cumplida${info.goal.completedAt ? ' el ' + formatShort(new Date(info.goal.completedAt).toISOString().slice(0, 10)) : ''}` : 'Cancelada'}
      trail={info.saved > 0 ? <Money cents={info.saved} decimals="none" /> : <Badge tone={info.goal.status === 'done' ? 'ok' : 'neutral'}>{GOAL_STATE_LABEL[info.state]}</Badge>}
      onClick={() => go('goal', info.goal.id)}
      chevron
    />
  )
}

function ReorderRow({ id, info, index, onDrop }: { id: string; info: GoalInfo; index: number; onDrop: () => void }) {
  const controls = useDragControls()
  return (
    <Reorder.Item value={id} dragListener={false} dragControls={controls} className="reorder-item" onDragEnd={onDrop} whileDrag={{ scale: 1.03, boxShadow: '0 12px 30px rgba(0,0,0,0.18)' }} style={{ borderRadius: 24 }}>
      <div className="card row-flex">
        <span className="num muted" style={{ width: 18, textAlign: 'center', fontWeight: 700 }}>
          {index + 1}
        </span>
        <IconBubble name={info.goal.icon} color={info.goal.color} size={34} />
        <div className="grow">
          <div style={{ fontWeight: 600 }} className="ellipsis">
            {info.goal.name}
          </div>
          <div className="tiny muted">{index === 0 ? 'La más importante' : `Prioridad ${index + 1}`}</div>
        </div>
        <span className="handle" onPointerDown={(e) => controls.start(e)} aria-label="Arrastrar">
          <Icon name="grip" size={22} />
        </span>
      </div>
    </Reorder.Item>
  )
}

// ============================================================
// Detalle de meta
// ============================================================

export function GoalDetail({ id }: { id: string }) {
  const { snap, ds, today, openSheet, pop, toast, celebrate } = useApp()
  const info = snap.goalById.get(id)
  const cats = snap.categories
  const levers = useMemo(() => (info ? goalLevers(info, ds, today, cats, ds.settings.allocationMode) : []), [info, ds, today, cats])
  if (!info) {
    return (
      <Page>
        <NavHeader title="Meta" />
        <Empty icon="target" title="Esta meta ya no existe" />
      </Page>
    )
  }
  const g = info.goal
  const entries = ds.goalEntries.filter((e) => e.goalId === id).sort((a, b) => (a.date === b.date ? b.createdAt - a.createdAt : a.date < b.date ? 1 : -1))
  const mark = expectedMark(info, today)
  const tone = goalTone(info)
  const isOpen = g.status === 'active' || g.status === 'paused'

  async function markDone() {
    await setGoalStatus(id, 'done')
    haptic('success')
    celebrate()
    toast(`¡${g.name} cumplida!`)
  }

  return (
    <Page>
      <NavHeader
        title={g.name}
        right={
          <button className="icon-btn" onClick={() => openSheet((c) => <GoalEditor close={c} goal={g} />, { tall: true })} aria-label="Editar">
            <Icon name="pencil" />
          </button>
        }
      />
      <div className="stack" style={{ alignItems: 'center', paddingTop: 8 }}>
        <MarginRing value={info.pct} mark={mark !== null ? mark / g.target : null} size={176} stroke={14} tone={tone === 'over' ? 'over' : tone === 'tight' ? 'tight' : 'ok'} track="var(--surface-alt)" markColor="var(--text)">
          <IconBubble name={g.icon} color={g.color} size={40} />
          <div className="num" style={{ fontSize: 30, fontWeight: 700, marginTop: 4 }}>
            {Math.round(info.pct * 100)}%
          </div>
        </MarginRing>
        <Badge tone={tone}>{GOAL_STATE_LABEL[info.state]}</Badge>
      </div>

      <div className="tiles" style={{ marginTop: 16 }}>
        <div className="tile">
          <div className="tlabel">Ahorrado</div>
          <div className="tvalue num">{formatMoney(info.saved, { decimals: 'none' })}</div>
        </div>
        <div className="tile">
          <div className="tlabel">Falta</div>
          <div className="tvalue num">{formatMoney(info.remaining, { decimals: 'none' })}</div>
        </div>
        <div className="tile">
          <div className="tlabel">Objetivo</div>
          <div className="tvalue num">{formatMoney(g.target, { decimals: 'none' })}</div>
        </div>
      </div>

      {isOpen && (
        <div className="actions-grid" style={{ marginTop: 12 }}>
          <button className="action-tile" onClick={() => openSheet((c) => <TxEditor close={c} kind="goal" goalId={id} goalDirection="in" />, { tall: true })}>
            <Icon name="plus" /> Aportar
          </button>
          <button className="action-tile" onClick={() => openSheet((c) => <TxEditor close={c} kind="goal" goalId={id} goalDirection="out" />, { tall: true })}>
            <Icon name="minus" /> Retirar
          </button>
          <button className="action-tile" onClick={() => openSheet((c) => <PlanAmountSheet close={c} info={info} />)}>
            <Icon name="calendar" /> Plan
          </button>
        </div>
      )}

      <Section title="Plan">
        <div className="card">
          <p style={{ fontWeight: 600 }}>{goalLine(info, today)}</p>
          <div style={{ marginTop: 10 }}>
            {g.targetDate && <KV label="Fecha objetivo" value={formatLong(g.targetDate, today)} />}
            {info.needed !== null && <KV label="Necesitas al mes" value={formatMoney(info.needed)} />}
            <KV label="Tu plan al mes" value={info.plan !== null ? formatMoney(info.plan) : '—'} />
            <KV label="Tu ritmo real (90 días)" value={formatMoney(info.pace) + '/mes'} />
            <KV label="Aportado este mes" value={formatMoney(info.contributedThisPeriod)} />
            {info.eta && info.remaining > 0 && <KV label="Llegas (estimado)" value={formatLong(info.eta, today)} />}
          </div>
        </div>
      </Section>

      {isOpen && levers.length > 0 && (
        <Section title="Cómo llegar antes">
          <div className="card flush">
            {levers.map((l, i) => (
              <ListRow
                key={i}
                icon={<IconBubble name={leverIcon(l.kind)} color="#C6F24E" size={34} />}
                title={l.title}
                subtitle={l.detail + (l.daysGained ? ` · llegas ${l.daysGained} días antes` : '')}
              />
            ))}
          </div>
        </Section>
      )}

      {info.state === 'reached' && (
        <div style={{ marginTop: 16 }}>
          <Button variant="primary" block icon="trophy" onClick={markDone}>
            Marcar como cumplida
          </Button>
        </div>
      )}

      <Section title="Historial">
        {entries.length === 0 ? (
          <div className="card small muted">Aún no hay movimientos en esta meta.</div>
        ) : (
          <div className="card flush">
            {entries.slice(0, 40).map((e) => (
              <ListRow
                key={e.id}
                plain
                title={ENTRY_LABEL[e.kind] + (e.note && e.note !== 'Reparto' ? ` · ${e.note}` : '')}
                subtitle={formatShort(e.date, today)}
                trail={<Money cents={e.amount} sign className={e.amount > 0 ? 'accent' : ''} />}
              />
            ))}
          </div>
        )}
      </Section>

      <Section title="Opciones">
        <div className="card flush">
          {g.status === 'active' && <ListRow plain title="Pausar" subtitle="Deja de contar en tu plan mensual" onClick={() => setGoalStatus(id, 'paused').then(() => toast('Meta pausada'))} />}
          {g.status === 'paused' && <ListRow plain title="Reanudar" onClick={() => setGoalStatus(id, 'active').then(() => toast('Meta reanudada'))} />}
          {isOpen && info.state !== 'reached' && <ListRow plain title="Marcar como cumplida" onClick={markDone} />}
          {g.status === 'done' && info.saved > 0 && (
            <ListRow plain title={`Liberar ${formatMoney(info.saved)}`} subtitle="Vuelve a tu dinero libre" onClick={() => releaseGoalMoney(id, info.saved).then(() => toast('Dinero liberado'))} />
          )}
          {(g.status === 'done' || g.status === 'cancelled') && <ListRow plain title="Reabrir" onClick={() => setGoalStatus(id, 'active').then(() => toast('Meta reabierta'))} />}
          {isOpen && (
            <ListRow
              plain
              title={<span className="bad">Cancelar meta</span>}
              subtitle={info.saved > 0 ? `Los ${formatMoney(info.saved)} apartados vuelven a libre` : undefined}
              onClick={() => openSheet((c) => <ConfirmSheet close={c} title="¿Cancelar la meta?" body={info.saved > 0 ? `Los ${formatMoney(info.saved)} que tenías apartados volverán a ser dinero libre. El historial se conserva.` : 'El historial se conserva.'} confirm="Cancelar meta" danger onConfirm={() => cancelGoal(id, info.saved).then(() => toast('Meta cancelada'))} />)}
            />
          )}
          {entries.length === 0 && (
            <ListRow
              plain
              title={<span className="bad">Borrar meta</span>}
              onClick={async () => {
                if (await deleteGoal(id)) {
                  pop()
                  toast('Meta borrada')
                }
              }}
            />
          )}
        </div>
      </Section>
    </Page>
  )
}

const ENTRY_LABEL: Record<string, string> = { contribution: 'Aportación', withdrawal: 'Retirada', spend: 'Gasto', release: 'Liberado', roundup: 'Redondeo' }

function leverIcon(kind: string): string {
  return { postpone: 'calendar', raise: 'trending', cutCategory: 'scissors', pauseSubscription: 'pause', lowerTarget: 'target', priority: 'grip' }[kind] ?? 'sparkles'
}

function PlanAmountSheet({ close, info }: { close: () => void; info: GoalInfo }) {
  const { toast } = useApp()
  const [text, setText] = useState(info.goal.monthlyPlan !== null ? centsToKeypad(info.goal.monthlyPlan) : '')
  return (
    <>
      <SheetHeader title="Aportación mensual" onClose={close} />
      <SheetBody>
        <div className="stack">
          <p className="small muted">
            Cuánto quieres apartar cada mes para «{info.goal.name}». Se descuenta de lo que puedes gastar.
            {info.needed ? ` Para llegar a tiempo necesitas ${formatMoney(info.needed)}.` : ''} Déjalo vacío para usar {info.needed ? 'lo necesario' : 'ninguna cantidad fija'}.
          </p>
          <AmountDisplay text={text} />
          {info.needed ? (
            <div className="chips wrap" style={{ justifyContent: 'center' }}>
              <Chip onClick={() => setText(centsToKeypad(info.needed!))}>Lo necesario: {formatMoney(info.needed)}</Chip>
            </div>
          ) : null}
          <Keypad value={text} onChange={setText} />
          <Button
            variant="primary"
            block
            onClick={async () => {
              const v = text ? keypadToCents(text) : null
              await saveGoal({ ...info.goal, monthlyPlan: v })
              toast(v === null ? 'Plan automático' : `Plan: ${formatMoney(v)} al mes`)
              close()
            }}
          >
            Guardar
          </Button>
        </div>
      </SheetBody>
    </>
  )
}

// ============================================================
// Crear / editar meta
// ============================================================

const GOAL_PRESETS = [
  { name: 'Viaje', icon: 'plane', color: '#7C9CFF' },
  { name: 'Carnet de conducir', icon: 'car', color: '#FF8A5B' },
  { name: 'Beca', icon: 'graduation-cap', color: '#B28DFF' },
  { name: 'Fondo de emergencia', icon: 'umbrella', color: '#4FD1C5' },
  { name: 'Ordenador', icon: 'laptop', color: '#A0A7B4' },
  { name: 'Regalo', icon: 'gift', color: '#FF6FA8' },
]

export function GoalEditor({ close, goal }: { close: () => void; goal?: Goal }) {
  const { toast, today, snap, ds } = useApp()
  const [name, setName] = useState(goal?.name ?? '')
  const [target, setTarget] = useState(goal ? centsToKeypad(goal.target).replace(',', ',') : '')
  const [hasDate, setHasDate] = useState(!!goal?.targetDate || !goal)
  const [date, setDate] = useState(goal?.targetDate ?? addMonths(today, 6))
  const [icon, setIcon] = useState(goal?.icon ?? 'target')
  const [color, setColor] = useState(goal?.color ?? PALETTE[0])
  const [initial, setInitial] = useState('')
  const [note, setNote] = useState(goal?.note ?? '')
  const [error, setError] = useState<string | null>(null)
  const targetCents = parseMoney(target) ?? 0
  const preview = targetCents > 0 && hasDate ? goalNeeded({ ...(goal ?? ({} as Goal)), target: targetCents, targetDate: date } as Goal, (goal ? snap.goalById.get(goal.id)?.saved : parseMoney(initial)) ?? 0, today) : null

  async function save() {
    if (!name.trim()) return setError('Ponle un nombre')
    if (targetCents <= 0) return setError('Escribe cuánto quieres reunir')
    if (hasDate && date <= today) return setError('La fecha tiene que ser futura')
    const init = parseMoney(initial) ?? 0
    if (!goal && init > Math.max(0, snap.totals.free)) return setError(`Solo tienes ${formatMoney(Math.max(0, snap.totals.free))} libres para apartar`)
    const id = await saveGoal({ ...(goal ?? {}), name: name.trim(), target: targetCents, targetDate: hasDate ? date : null, icon, color, note })
    if (!goal && init > 0) await applyAllocation([{ goalId: id, amount: init }], 'Importe inicial')
    haptic('success')
    toast(goal ? 'Meta guardada' : `Meta «${name.trim()}» creada`)
    close()
  }

  return (
    <>
      <SheetHeader
        title={goal ? 'Editar meta' : 'Nueva meta'}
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
          {!goal && (
            <div className="chips">
              {GOAL_PRESETS.map((p) => (
                <Chip
                  key={p.name}
                  icon={p.icon}
                  color={p.color}
                  selected={name === p.name}
                  onClick={() => {
                    setName(p.name)
                    setIcon(p.icon)
                    setColor(p.color)
                  }}
                >
                  {p.name}
                </Chip>
              ))}
            </div>
          )}
          <Field label="Nombre">
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Viaje a Lisboa" maxLength={40} />
          </Field>
          <Field label="¿Cuánto quieres reunir?">
            <input className="input money" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="500 €" />
          </Field>
          <div className="card spread" style={{ padding: '10px 14px' }}>
            <span style={{ fontWeight: 500 }}>Con fecha objetivo</span>
            <input type="checkbox" className="switch" checked={hasDate} onChange={(e) => setHasDate(e.target.checked)} aria-label="Con fecha objetivo" />
          </div>
          {hasDate && (
            <Field label="¿Para cuándo?">
              <input className="input" type="date" value={date} min={today} onChange={(e) => e.target.value && setDate(e.target.value)} />
            </Field>
          )}
          {preview && preview.needed !== null && (
            <div className="banner lime small">
              <Icon name="calculator" />
              <span>
                Necesitas apartar <strong>{formatMoney(preview.needed)}</strong> al mes.
              </span>
            </div>
          )}
          {!goal && (
            <Field label="¿Ya tienes algo ahorrado para esto? (opcional)">
              <input className="input money" inputMode="decimal" value={initial} onChange={(e) => setInitial(e.target.value)} placeholder="0 €" />
            </Field>
          )}
          <Field label="Icono">
            <div className="chips two-rows">
              {PICKABLE_ICONS.map((i) => (
                <button key={i} className="chip no-icon" aria-pressed={icon === i} onClick={() => setIcon(i)} style={{ padding: '0 10px' }} aria-label={i}>
                  <Icon name={i} size={20} />
                </button>
              ))}
            </div>
          </Field>
          <Field label="Color">
            <div className="row-flex" style={{ gap: 10, flexWrap: 'wrap' }}>
              {PALETTE.map((c) => (
                <button key={c} onClick={() => setColor(c)} aria-label={c} style={{ width: 34, height: 34, borderRadius: '50%', background: c, border: color === c ? '3px solid var(--text)' : '3px solid transparent' }} />
              ))}
            </div>
          </Field>
          <Field label="Nota (opcional)">
            <input className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={120} />
          </Field>
          {error && <div className="error-text" role="alert">{error}</div>}
          <Button variant="primary" block onClick={save}>
            {goal ? 'Guardar' : 'Crear meta'}
          </Button>
          {ds.settings.allocationMode === 'cascade' && !goal && <p className="tiny faint center">Se añade al final de tus prioridades. Puedes reordenarlas.</p>}
        </div>
      </SheetBody>
    </>
  )
}

// ============================================================
// Repartir dinero entre metas
// ============================================================

export function AllocateSheet({ close, amount: preset }: { close: () => void; amount?: Cents }) {
  const { snap, ds, toast } = useApp()
  const eligible = snap.goals.filter((g) => g.goal.status === 'active' && g.remaining > 0)
  const pendingTotal = eligible.reduce((a, g) => a + g.pendingThisPeriod, 0)
  const free = Math.max(0, snap.totals.free)
  const [mode, setMode] = useState<AllocationMode>(ds.settings.allocationMode)
  const [text, setText] = useState(centsToKeypad(Math.min(free, preset ?? pendingTotal)))
  const [manual, setManual] = useState<Record<string, string>>(() => Object.fromEntries(eligible.map((g) => [g.goal.id, g.pendingThisPeriod ? centsToKeypad(Math.min(g.pendingThisPeriod, free)) : ''])))
  const amount = keypadToCents(text)
  const auto = mode === 'manual' ? null : allocate(amount, eligible, mode)
  const rows = eligible.map((g) => ({ g, amount: auto ? auto.find((a) => a.goalId === g.goal.id)?.amount ?? 0 : parseMoney(manual[g.goal.id] || '0') ?? 0 }))
  const total = rows.reduce((a, r) => a + r.amount, 0)
  const over = total > free
  const tooMuch = rows.find((r) => r.amount > r.g.remaining)

  async function apply() {
    if (total <= 0) return
    if (over || tooMuch) return
    await applyAllocation(rows.filter((r) => r.amount > 0).map((r) => ({ goalId: r.g.goal.id, amount: r.amount })))
    if (mode !== ds.settings.allocationMode) await updateSettings({ allocationMode: mode })
    haptic('success')
    toast(`${formatMoney(total)} repartidos entre tus metas`)
    close()
  }

  if (!eligible.length) {
    return (
      <>
        <SheetHeader title="Repartir dinero" onClose={close} />
        <SheetBody>
          <Empty icon="target" title="No hay metas abiertas" body="Crea una meta o reanuda una pausada." />
        </SheetBody>
      </>
    )
  }

  return (
    <>
      <SheetHeader title="Repartir dinero" onClose={close} />
      <SheetBody>
        <div className="stack">
          <Segmented
            value={mode}
            onChange={setMode}
            options={[
              { value: 'manual', label: 'Manual' },
              { value: 'cascade', label: 'Prioridad' },
              { value: 'proportional', label: 'Proporción' },
            ]}
          />
          <p className="tiny faint">
            {mode === 'manual'
              ? 'Tú decides cuánto va a cada meta.'
              : mode === 'cascade'
                ? 'Primero cubre lo de este mes de cada meta en orden de prioridad; lo que sobre va a la más importante.'
                : 'Reparte según lo que le falta a cada meta.'}{' '}
            Tienes {formatMoney(free)} libres.
          </p>
          {mode !== 'manual' && (
            <>
              <AmountDisplay text={text} />
              <div className="chips wrap" style={{ justifyContent: 'center' }}>
                {pendingTotal > 0 && <Chip onClick={() => setText(centsToKeypad(Math.min(free, pendingTotal)))}>Lo de este mes · {formatMoney(pendingTotal, { decimals: 'none' })}</Chip>}
                <Chip onClick={() => setText(centsToKeypad(Math.floor(free / 2)))}>La mitad de lo libre</Chip>
              </div>
            </>
          )}
          <div className="card flush">
            {rows.map((r) => (
              <div key={r.g.goal.id} className="list-row">
                <IconBubble name={r.g.goal.icon} color={r.g.goal.color} size={34} />
                <div className="grow">
                  <div className="title ellipsis">{r.g.goal.name}</div>
                  <div className="subtitle">
                    Falta {formatMoney(r.g.remaining, { decimals: 'none' })}
                    {r.g.pendingThisPeriod ? ` · este mes ${formatMoney(r.g.pendingThisPeriod, { decimals: 'none' })}` : ''}
                  </div>
                </div>
                {mode === 'manual' ? (
                  <input
                    className="input money"
                    inputMode="decimal"
                    style={{ width: 110, height: 42, textAlign: 'right' }}
                    value={manual[r.g.goal.id] ?? ''}
                    placeholder="0"
                    onChange={(e) => setManual({ ...manual, [r.g.goal.id]: e.target.value })}
                    aria-label={`Importe para ${r.g.goal.name}`}
                  />
                ) : (
                  <Money cents={r.amount} className={r.amount ? 'accent' : 'faint'} />
                )}
              </div>
            ))}
          </div>
          <div className="spread" style={{ padding: '0 4px' }}>
            <span className="muted">Total</span>
            <Money cents={total} className={over ? 'bad' : ''} />
          </div>
          {over && <div className="error-text">Solo tienes {formatMoney(free)} libres.</div>}
          {tooMuch && <div className="error-text">A «{tooMuch.g.goal.name}» solo le faltan {formatMoney(tooMuch.g.remaining)}.</div>}
          {mode !== 'manual' && <Keypad value={text} onChange={setText} />}
          <Button variant="primary" block onClick={apply} disabled={total <= 0 || over || !!tooMuch}>
            Apartar {formatMoney(total)}
          </Button>
        </div>
      </SheetBody>
    </>
  )
}

export function ConfirmSheet({ close, title, body, confirm, danger, onConfirm }: { close: () => void; title: string; body: string; confirm: string; danger?: boolean; onConfirm: () => void | Promise<void> }) {
  return (
    <>
      <SheetHeader title={title} />
      <SheetBody>
        <div className="stack">
          <p className="muted">{body}</p>
          <Button
            variant={danger ? 'danger' : 'primary'}
            block
            onClick={async () => {
              await onConfirm()
              close()
            }}
          >
            {confirm}
          </Button>
          <Button variant="ghost" block onClick={close}>
            Volver
          </Button>
        </div>
      </SheetBody>
    </>
  )
}

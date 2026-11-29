import { useState } from 'react'
import { confirmOccurrence, skipOccurrence, wipeAll } from '../db/repo'
import { capitalize, diffDays, formatIn, formatShort, monthName, monthShort, parts, periodLabel, pluralDays } from '../engine/dates'
import { formatMoney } from '../engine/money'
import { GOAL_STATE_LABEL, type GoalInfo } from '../engine/core'
import type { Insight } from '../engine/snapshot'
import { Icon, IconBubble } from '../lib/icons'
import { isIOS, isStandalone } from '../lib/platform'
import { useApp } from '../state/app'
import { Donut, MarginBar, MarginRing, MonthBars, type Tone } from '../ui/charts'
import { AnimatedMoney, Badge, Button, LargeHeader, ListRow, Money, Page, Section } from '../ui/kit'
import { SheetBody, SheetHeader } from '../ui/sheet'
import { AccountSheet } from './settings'

export function HomeScreen() {
  const { snap, ds, push, openSheet, today, go } = useApp()
  const p = snap.plan
  const tone: Tone = p.status
  const remaining = p.remainingToday
  const ringValue = p.dailyAllowance > 0 ? Math.max(0, remaining) / p.dailyAllowance : 0
  const statusLabel = p.status === 'ok' ? 'Con margen' : p.status === 'tight' ? 'Ajustado' : 'Pasado'
  const [, m] = parts(today)
  const showInstall = isIOS() && !isStandalone()

  return (
    <Page>
      <LargeHeader
        eyebrow={capitalize(monthName(m))}
        title="Inicio"
        right={
          <button className="icon-btn round" onClick={() => push('settings')} aria-label="Ajustes">
            <Icon name="settings" size={20} />
          </button>
        }
      />

      <div className="stack">
        {ds.settings.sampleData && (
          <div className="banner lime">
            <Icon name="flask" />
            <div className="grow small">Estás viendo datos de ejemplo.</div>
            <Button
              small
              variant="dark"
              onClick={async () => {
                await wipeAll()
                location.reload()
              }}
            >
              Empezar
            </Button>
          </div>
        )}
        {showInstall && <InstallBanner />}

        {snap.due.length > 0 && <DueCard />}

        <button className="hero" onClick={() => openSheet((c) => <AllowanceSheet close={c} />)} aria-label="Cómo se calcula lo que puedes gastar hoy">
          <MarginRing value={ringValue} mark={p.dailyAllowance > 0 ? 0.2 : null} tone={tone} size={108} />
          <div className="grow" style={{ textAlign: 'left' }}>
            <div className="label">{remaining >= 0 ? 'Hoy puedes gastar' : 'Hoy te has pasado'}</div>
            <div className="big">
              <AnimatedMoney cents={Math.abs(remaining)} />
            </div>
            <div className="row-flex" style={{ gap: 8, marginTop: 8 }}>
              <Badge tone={tone}>{statusLabel}</Badge>
              <span className="sub" style={{ marginTop: 0 }}>
                {p.usesHorizon ? `hasta el ${formatShort(p.windowEnd, today)}` : `${pluralDays(p.daysLeftInPeriod)} de mes`}
              </span>
            </div>
          </div>
        </button>

        <div className="tiles">
          <Tile label="Total" value={snap.totals.total} onClick={() => openSheet((c) => <MoneyExplainSheet close={c} />)} />
          <Tile label="Apartado" value={snap.totals.setAside} onClick={() => go('goals')} />
          <Tile label="Libre" value={snap.totals.free} accent onClick={() => openSheet((c) => <MoneyExplainSheet close={c} />)} />
        </div>
      </div>

      <Section title="Cuentas" action={<button className="link" onClick={() => push('accounts')}>Gestionar</button>}>
        <div className="carousel">
          {ds.accounts
            .filter((a) => !a.archived)
            .map((a) => (
              <button key={a.id} className="account-card" onClick={() => openSheet((c) => <AccountSheet close={c} accountId={a.id} />)}>
                <IconBubble name={a.icon} color={a.color} size={32} />
                <div>
                  <div className="tiny muted">{a.name}</div>
                  <Money cents={snap.byAccount.get(a.id) ?? 0} className="" />
                </div>
              </button>
            ))}
          {snap.debts.filter((d) => d.outstanding > 0).length > 0 && (
            <button className="account-card" onClick={() => push('debts')}>
              <IconBubble name="handshake" color="#A0A7B4" size={32} />
              <div>
                <div className="tiny muted">Deudas</div>
                <div className="small" style={{ fontWeight: 600 }}>
                  {snap.debts.filter((d) => d.outstanding > 0).length === 1 ? '1 abierta' : `${snap.debts.filter((d) => d.outstanding > 0).length} abiertas`}
                </div>
              </div>
            </button>
          )}
        </div>
      </Section>

      <Section title="Metas" action={<button className="link" onClick={() => go('goals')}>Ver todas</button>}>
        {snap.goals.filter((g) => g.goal.status === 'active').length === 0 ? (
          <button className="card tap row-flex" onClick={() => go('goals')}>
            <IconBubble name="target" color="#C6F24E" />
            <div className="grow">
              <div style={{ fontWeight: 600 }}>Crea tu primera meta</div>
              <div className="small muted">Te digo cuánto aportar y cuándo llegas.</div>
            </div>
            <Icon name="chevron-right" className="faint" />
          </button>
        ) : (
          snap.goals
            .filter((g) => g.goal.status === 'active')
            .slice(0, 3)
            .map((g) => <GoalCard key={g.goal.id} info={g} />)
        )}
      </Section>

      {(snap.upcoming.length > 0 || p.fixedItems.length > 0) && (
        <Section title="Próximos pagos" action={<button className="link" onClick={() => go('recurring')}>Fijos</button>}>
          <div className="card flush">
            {snap.upcoming.length === 0 ? (
              <ListRow title="Nada en los próximos 7 días" subtitle={p.fixedItems[0] ? `Siguiente: ${p.fixedItems[0].label}, ${formatShort(p.fixedItems[0].date, today)}` : undefined} />
            ) : (
              snap.upcoming.slice(0, 4).map((u, i) => {
                const c = ds.categories.find((x) => x.id === u.rule.categoryId)
                return (
                  <ListRow
                    key={u.rule.id + u.date + i}
                    icon={<IconBubble name={u.rule.type === 'income' ? 'arrow-in' : c?.icon ?? 'repeat'} color={u.rule.type === 'income' ? '#C6F24E' : c?.color ?? '#B28DFF'} />}
                    title={u.rule.name}
                    subtitle={capitalize(formatIn(u.date, today))}
                    trail={<Money cents={u.rule.type === 'income' ? u.rule.amount : -u.rule.amount} sign className={u.rule.type === 'income' ? 'accent' : ''} />}
                  />
                )
              })
            )}
          </div>
        </Section>
      )}

      <CategorySection />

      {snap.insights.length > 0 && (
        <Section title="Consejos" action={snap.insights.length > 2 ? <button className="link" onClick={() => go('plan')}>Ver {snap.insights.length}</button> : undefined}>
          <InsightList items={snap.insights.slice(0, 2)} />
        </Section>
      )}

      <Section title="Últimos 6 meses" action={<button className="link" onClick={() => push('reports')}>Informes</button>}>
        <div className="card">
          <MonthBars
            data={snap.history.map((h, i) => ({
              label: monthShort(parts(h.period.start)[1]),
              income: h.income,
              expense: h.expense,
              current: i === snap.history.length - 1,
            }))}
          />
          <div className="row-flex tiny muted" style={{ marginTop: 10, gap: 14 }}>
            <span className="row-flex" style={{ gap: 6 }}>
              <span style={{ width: 10, height: 10, borderRadius: 3, background: '#C6F24E' }} /> Entra
            </span>
            <span className="row-flex" style={{ gap: 6 }}>
              <span style={{ width: 10, height: 10, borderRadius: 3, background: 'var(--text)' }} /> Sale
            </span>
          </div>
        </div>
      </Section>
    </Page>
  )
}

function Tile({ label, value, accent, onClick }: { label: string; value: number; accent?: boolean; onClick?: () => void }) {
  return (
    <button className="tile" onClick={onClick}>
      <div className="tlabel">{label}</div>
      <div className={'tvalue num ' + (accent ? (value < 0 ? 'bad' : 'accent') : '')}>{formatMoney(value, { decimals: 'none' })}</div>
    </button>
  )
}

export function GoalCard({ info, onClick }: { info: GoalInfo; onClick?: () => void }) {
  const { today, go } = useApp()
  const g = info.goal
  const tone = goalTone(info)
  const mark = expectedMark(info, today)
  return (
    <button className="card tap" onClick={onClick ?? (() => go('goal', g.id))} style={{ width: '100%' }}>
      <div className="row-flex" style={{ marginBottom: 12 }}>
        <IconBubble name={g.icon} color={g.color} size={36} />
        <div className="grow">
          <div className="ellipsis" style={{ fontWeight: 600 }}>
            {g.name}
          </div>
          <div className="tiny muted num">
            {formatMoney(info.saved, { decimals: 'none' })} de {formatMoney(g.target, { decimals: 'none' })}
          </div>
        </div>
        <Badge tone={tone}>{GOAL_STATE_LABEL[info.state]}</Badge>
      </div>
      <MarginBar value={info.saved} max={g.target} mark={mark} tone="ok" color={info.state === 'atRisk' || info.state === 'unfeasible' ? '#FFB020' : undefined} />
      <div className="tiny muted" style={{ marginTop: 8 }}>
        {goalLine(info, today)}
      </div>
    </button>
  )
}

export function goalTone(info: GoalInfo): 'ok' | 'tight' | 'over' | 'neutral' {
  switch (info.state) {
    case 'onTrack':
    case 'reached':
    case 'done':
      return 'ok'
    case 'tight':
    case 'atRisk':
      return 'tight'
    case 'unfeasible':
      return 'over'
    default:
      return 'neutral'
  }
}

/** Dónde deberías ir hoy para llegar a tiempo (marca de margen). */
export function expectedMark(info: GoalInfo, today: string): number | null {
  const g = info.goal
  if (!g.targetDate || info.state === 'done') return null
  const start = new Date(g.createdAt).toISOString().slice(0, 10)
  const total = diffDays(start, g.targetDate)
  if (total <= 0) return g.target
  const elapsed = Math.max(0, Math.min(total, diffDays(start, today)))
  return Math.round((g.target * elapsed) / total)
}

export function goalLine(info: GoalInfo, today: string): string {
  const g = info.goal
  if (info.state === 'reached') return 'Tienes todo el dinero. ¡Márcala como cumplida!'
  if (info.state === 'done') return info.saved > 0 ? `Cumplida · quedan ${formatMoney(info.saved)} apartados` : 'Cumplida'
  if (info.state === 'paused') return 'Pausada: no cuenta en tu plan'
  if (info.state === 'cancelled') return 'Cancelada'
  if (g.targetDate && info.needed) {
    const eta = info.eta ? ` · a tu ritmo llegas el ${formatShort(info.eta, today)}` : ''
    return `Aporta ${formatMoney(info.needed, { decimals: 'none' })}/mes para el ${formatShort(g.targetDate, today)}${eta}`
  }
  if (info.eta) return `A tu ritmo llegas el ${formatShort(info.eta, today)}`
  return info.plan ? `Plan: ${formatMoney(info.plan, { decimals: 'none' })}/mes` : 'Aporta cuando quieras'
}

function CategorySection() {
  const { snap, push } = useApp()
  const cats = snap.categories.filter((c) => c.spent > 0).sort((a, b) => b.spent - a.spent)
  const total = cats.reduce((a, c) => a + c.spent, 0)
  if (!cats.length) return null
  const top = cats.slice(0, 4)
  const rest = cats.slice(4).reduce((a, c) => a + c.spent, 0)
  const slices = [...top.map((c) => ({ key: c.category.id, value: c.spent, color: c.category.color, label: c.category.name })), ...(rest ? [{ key: 'rest', value: rest, color: '#A0A7B4', label: 'Otras' }] : [])]
  return (
    <Section title="Gasto del mes" action={<button className="link" onClick={() => push('reports')}>Detalle</button>}>
      <div className="card row-flex" style={{ gap: 16, alignItems: 'center' }}>
        <Donut
          slices={slices}
          size={124}
          center={
            <>
              <div className="tiny muted">Total</div>
              <Money cents={total} decimals="none" className="" />
            </>
          }
        />
        <div className="grow stack gap-s">
          {slices.map((s) => (
            <div key={s.key} className="spread small">
              <span className="row-flex ellipsis" style={{ gap: 8, minWidth: 0 }}>
                <span style={{ width: 10, height: 10, borderRadius: 3, background: s.color, flex: '0 0 auto' }} />
                <span className="ellipsis">{s.label}</span>
              </span>
              <Money cents={s.value} decimals="none" className="muted" />
            </div>
          ))}
        </div>
      </div>
    </Section>
  )
}

const TONE_ICON: Record<Insight['tone'], { color: string }> = {
  bad: { color: '#FF5A4F' },
  warn: { color: '#FFB020' },
  good: { color: '#8AD36B' },
  info: { color: '#7C9CFF' },
}

const INSIGHT_ICON: Record<string, string> = {
  alert: 'alert',
  trending: 'trending',
  tag: 'tag',
  trophy: 'trophy',
  target: 'target',
  sparkles: 'sparkles',
  piggy: 'piggy',
  repeat: 'repeat',
  copy: 'copy',
  calendar: 'calendar',
  handshake: 'handshake',
  heart: 'heart',
  pencil: 'pencil',
  shield: 'shield',
}

export function InsightList({ items }: { items: Insight[] }) {
  const { go } = useApp()
  return (
    <div className="card flush">
      {items.map((i) => (
        <button key={i.id} className="insight" onClick={() => i.action && go(i.action.to, i.action.param)} disabled={!i.action}>
          <IconBubble name={INSIGHT_ICON[i.icon] ?? 'info'} color={TONE_ICON[i.tone].color} size={34} />
          <div className="grow">
            <div className="ititle">{i.title}</div>
            <div className="ibody">{i.body}</div>
            {i.action && (
              <div className="link" style={{ marginTop: 6, fontSize: 14 }}>
                {i.action.label} →
              </div>
            )}
          </div>
        </button>
      ))}
    </div>
  )
}

function DueCard() {
  const { snap, toast } = useApp()
  return (
    <div className="card">
      <div className="spread" style={{ marginBottom: 6 }}>
        <div style={{ fontWeight: 600 }}>Pendientes de confirmar</div>
        <Badge tone="tight">{snap.due.length}</Badge>
      </div>
      {snap.due.slice(0, 3).map((d) => (
        <div key={d.rule.id + d.date} className="spread" style={{ padding: '8px 0', borderTop: '1px solid var(--separator)' }}>
          <div className="grow">
            <div style={{ fontWeight: 500 }}>{d.rule.name}</div>
            <div className="tiny muted">
              {formatShort(d.date)} · <Money cents={d.rule.amount} />
            </div>
          </div>
          <Button small onClick={() => skipOccurrence(d.rule.id, d.date).then(() => toast('Saltado'))}>
            Saltar
          </Button>
          <Button small variant="primary" onClick={() => confirmOccurrence(d.rule.id, d.date).then(() => toast(`${d.rule.name} apuntado`))}>
            Apuntar
          </Button>
        </div>
      ))}
    </div>
  )
}

function InstallBanner() {
  const { openSheet } = useApp()
  return (
    <button className="banner amber" style={{ textAlign: 'left' }} onClick={() => openSheet((c) => <InstallSheet close={c} />, { title: 'Instalar Margen' })}>
      <Icon name="download" />
      <div className="grow small">
        <strong>Instala Margen en tu pantalla de inicio</strong>
        <div className="muted">Así tus datos se guardan como en una app. Toca para ver cómo.</div>
      </div>
    </button>
  )
}

export function InstallSheet({ close }: { close: () => void }) {
  return (
    <>
      <SheetHeader title="Instalar Margen" onClose={close} />
      <SheetBody>
        <ol className="stack" style={{ paddingLeft: 20, margin: 0 }}>
          <li>Abre esta página en <strong>Safari</strong>.</li>
          <li>
            Toca <strong>Compartir</strong> <Icon name="share" size={16} /> (si no lo ves, toca primero <strong>⋯</strong>).
          </li>
          <li>
            Elige <strong>Añadir a pantalla de inicio</strong>.
          </li>
          <li>
            Deja activado <strong>Abrir como app web</strong> y toca <strong>Añadir</strong>.
          </li>
          <li>Abre Margen desde el icono y apunta tus datos allí (la pestaña de Safari guarda los datos aparte).</li>
        </ol>
        <p className="small muted" style={{ marginTop: 16 }}>
          Tus datos se quedan en tu iPhone. Guarda una copia de vez en cuando en Ajustes → Copia de seguridad.
        </p>
      </SheetBody>
    </>
  )
}

export function AllowanceSheet({ close }: { close: () => void }) {
  const { snap, today, go, ds } = useApp()
  const p = snap.plan
  return (
    <>
      <SheetHeader title="Cómo se calcula" onClose={close} />
      <SheetBody>
        <div className="stack">
          <p className="muted small">
            {p.usesHorizon
              ? `No tienes ingresos fijos, así que repartimos tu dinero para que dure hasta el ${formatShort(p.windowEnd, today)} (${pluralDays(p.daysInWindow)}).`
              : `Repartimos lo disponible entre los ${pluralDays(p.daysInWindow)} que quedan de ${periodLabel(p.period).toLowerCase()}.`}
          </p>
          <div className="card">
            <KVRow label="Dinero libre" value={p.free} />
            <KVRow label="+ Ingresos previstos" value={p.expectedIncome} />
            <KVRow label="− Gastos fijos pendientes" value={-p.pendingFixed} />
            <KVRow label="− Ahorro planificado para metas" value={-p.plannedSavings} />
            <KVRow label="+ Lo gastado hoy (se descuenta abajo)" value={p.spentToday} />
            <KVRow label={`÷ ${pluralDays(p.daysInWindow)}`} value={p.dailyAllowance} total />
            <KVRow label="− Gastado hoy" value={-p.spentToday} />
            <KVRow label="Te queda hoy" value={p.remainingToday} total />
          </div>
          <p className="tiny faint">
            Lo que no gastes hoy se reparte entre los días que quedan. Los gastos pagados con dinero de una meta y los gastos fijos no cuentan aquí.
          </p>
          {ds.settings.incomeMode === 'none' && (
            <Button
              block
              onClick={() => {
                close()
                go('plan')
              }}
            >
              Cambiar hasta cuándo debe durar
            </Button>
          )}
        </div>
      </SheetBody>
    </>
  )
}

function KVRow({ label, value, total }: { label: string; value: number; total?: boolean }) {
  return (
    <div className={'kv' + (total ? ' total' : '')}>
      <span className={total ? '' : 'muted'}>{label}</span>
      <Money cents={value} className={value < 0 && total ? 'bad' : ''} />
    </div>
  )
}

export function MoneyExplainSheet({ close }: { close: () => void }) {
  const { snap } = useApp()
  const [open] = useState(true)
  return (
    <>
      <SheetHeader title="Tu dinero" onClose={close} />
      <SheetBody>
        {open && (
          <div className="stack">
            <div className="card">
              <KVRow label="Total en tus cuentas" value={snap.totals.total} />
              <KVRow label="− Apartado en metas" value={-snap.totals.setAside} />
              <KVRow label="Libre" value={snap.totals.free} total />
            </div>
            <p className="small muted">
              <strong>Total</strong> es todo lo que tienes en efectivo, tarjeta y demás cuentas. <strong>Apartado</strong> es lo que has reservado para tus metas: sigue en tus
              cuentas, pero no cuenta para gastar. <strong>Libre</strong> es lo que queda.
            </p>
            {snap.debts.some((d) => d.outstanding > 0) && (
              <p className="small muted">
                Además te deben {formatMoney(snap.debts.filter((d) => d.debt.direction === 'theyOwe').reduce((a, d) => a + d.outstanding, 0))} y debes{' '}
                {formatMoney(snap.debts.filter((d) => d.debt.direction === 'iOwe').reduce((a, d) => a + d.outstanding, 0))}. No cuenta en el total hasta que se devuelva.
              </p>
            )}
          </div>
        )}
      </SheetBody>
    </>
  )
}

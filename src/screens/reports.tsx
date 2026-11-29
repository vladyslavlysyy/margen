import { useMemo, useState } from 'react'
import { transactionsCSV, shareOrDownload } from '../db/backup'
import { netWorthSeries, sumIncome, sumExpenses } from '../engine/core'
import { addDays, monthShort, nextPeriod, parts, periodFor, periodLabel, previousPeriod } from '../engine/dates'
import { formatMoney } from '../engine/money'
import { Icon, IconBubble } from '../lib/icons'
import { useApp } from '../state/app'
import { Donut, LineChart, MarginBar, MonthBars } from '../ui/charts'
import { Button, KV, ListRow, Money, NavHeader, Page, Section } from '../ui/kit'
import { INCOME_SOURCES } from './txEditor'

export function ReportsScreen() {
  const { ds, snap, today, toast } = useApp()
  const sd = ds.settings.monthStartDay
  const [period, setPeriod] = useState(() => periodFor(today, sd))
  const prev = previousPeriod(period, sd)
  const isCurrent = period.start === periodFor(today, sd).start

  const data = useMemo(() => {
    const byCat = new Map<string, number>()
    const byCatPrev = new Map<string, number>()
    const bySource = new Map<string, number>()
    for (const t of ds.transactions) {
      if (t.type === 'expense' && t.categoryId) {
        if (t.date >= period.start && t.date <= period.end) byCat.set(t.categoryId, (byCat.get(t.categoryId) ?? 0) + t.amount)
        if (t.date >= prev.start && t.date <= prev.end) byCatPrev.set(t.categoryId, (byCatPrev.get(t.categoryId) ?? 0) + t.amount)
      }
      if (t.type === 'income' && t.date >= period.start && t.date <= period.end) bySource.set(t.incomeSource ?? 'extra', (bySource.get(t.incomeSource ?? 'extra') ?? 0) + t.amount)
    }
    const income = sumIncome(ds.transactions, period.start, period.end)
    const expense = sumExpenses(ds.transactions, period.start, period.end)
    return { byCat, byCatPrev, bySource, income, expense }
  }, [ds, period, prev])

  const cats = ds.categories
    .map((c) => ({ c, v: data.byCat.get(c.id) ?? 0, p: data.byCatPrev.get(c.id) ?? 0 }))
    .filter((x) => x.v || x.p)
    .sort((a, b) => b.v - a.v)
  const maxCat = Math.max(1, ...cats.map((x) => Math.max(x.v, x.p)))
  const series = useMemo(() => netWorthSeries(ds, addDays(today, -180), today, 36), [ds, today])

  return (
    <Page>
      <NavHeader title="Informes" />
      <div className="spread card" style={{ padding: 8 }}>
        <button className="icon-btn" onClick={() => setPeriod(prev)} aria-label="Mes anterior">
          <Icon name="chevron-left" />
        </button>
        <strong>{periodLabel(period)}</strong>
        <button className="icon-btn" onClick={() => !isCurrent && setPeriod(nextPeriod(period, sd))} style={{ opacity: isCurrent ? 0.3 : 1 }} aria-label="Mes siguiente">
          <Icon name="chevron-right" />
        </button>
      </div>

      <div className="tiles" style={{ marginTop: 12 }}>
        <div className="tile">
          <div className="tlabel">Entró</div>
          <div className="tvalue num accent">{formatMoney(data.income, { decimals: 'none' })}</div>
        </div>
        <div className="tile">
          <div className="tlabel">Salió</div>
          <div className="tvalue num">{formatMoney(data.expense, { decimals: 'none' })}</div>
        </div>
        <div className="tile">
          <div className="tlabel">Balance</div>
          <div className={'tvalue num ' + (data.income - data.expense < 0 ? 'bad' : 'accent')}>{formatMoney(data.income - data.expense, { decimals: 'none', sign: true })}</div>
        </div>
      </div>

      <Section title="Por categoría">
        {cats.length === 0 ? (
          <div className="card small muted">Sin gastos este mes.</div>
        ) : (
          <div className="card">
            <div className="row-flex" style={{ justifyContent: 'center', marginBottom: 14 }}>
              <Donut
                slices={cats.filter((x) => x.v).map((x) => ({ key: x.c.id, value: x.v, color: x.c.color, label: x.c.name }))}
                size={150}
                stroke={20}
                center={
                  <>
                    <div className="tiny muted">Gastos</div>
                    <Money cents={data.expense} decimals="none" />
                  </>
                }
              />
            </div>
            <div className="stack" style={{ gap: 14 }}>
              {cats.map((x) => {
                const diff = x.v - x.p
                return (
                  <div key={x.c.id}>
                    <div className="spread small" style={{ marginBottom: 6 }}>
                      <span className="row-flex" style={{ gap: 8 }}>
                        <IconBubble name={x.c.icon} color={x.c.color} size={26} />
                        {x.c.name}
                      </span>
                      <span className="num">
                        {formatMoney(x.v, { decimals: 'none' })}{' '}
                        {x.p > 0 && <span className={'tiny ' + (diff > 0 ? 'warn' : 'accent')}>{diff > 0 ? '▲' : '▼'} {formatMoney(Math.abs(diff), { decimals: 'none' })}</span>}
                      </span>
                    </div>
                    <MarginBar value={x.v} max={maxCat} mark={x.p || null} color={x.c.color} />
                  </div>
                )
              })}
              <p className="tiny faint">La marca indica lo que gastaste en {periodLabel(prev).toLowerCase()}.</p>
            </div>
          </div>
        )}
      </Section>

      {data.bySource.size > 0 && (
        <Section title="De dónde entró">
          <div className="card flush">
            {[...data.bySource.entries()].map(([k, v]) => {
              const s = INCOME_SOURCES.find((x) => x.value === k)
              return <ListRow key={k} icon={<IconBubble name={s?.icon ?? 'arrow-in'} color="#C6F24E" size={34} />} title={s?.label ?? 'Otros'} trail={<Money cents={v} className="accent" />} />
            })}
          </div>
        </Section>
      )}

      <Section title="Mes a mes">
        <div className="card">
          <MonthBars data={snap.history.map((h, i) => ({ label: monthShort(parts(h.period.start)[1]), income: h.income, expense: h.expense, current: i === snap.history.length - 1 }))} />
          <div style={{ marginTop: 12 }}>
            {[...snap.history].reverse().map((h) => (
              <KV key={h.period.start} label={periodLabel(h.period)} value={formatMoney(h.net, { sign: true, decimals: 'none' })} tone={h.net < 0 ? 'bad' : 'accent'} />
            ))}
          </div>
        </div>
      </Section>

      <Section title="Tu dinero en 6 meses">
        <div className="card">
          <LineChart points={series.map((p) => ({ label: `${parts(p.date)[2]} ${monthShort(parts(p.date)[1])}`, value: p.total }))} />
        </div>
      </Section>

      {snap.goals.length > 0 && (
        <Section title="Metas">
          <div className="card stack" style={{ gap: 14 }}>
            {snap.goals
              .filter((g) => g.goal.status !== 'cancelled')
              .map((g) => (
                <div key={g.goal.id}>
                  <div className="spread small" style={{ marginBottom: 6 }}>
                    <span>{g.goal.name}</span>
                    <span className="num muted">{Math.round(g.pct * 100)} %</span>
                  </div>
                  <MarginBar value={g.saved} max={g.goal.target} color={g.goal.color} />
                </div>
              ))}
          </div>
        </Section>
      )}

      <Section>
        <Button
          block
          icon="download"
          onClick={async () => {
            const r = await shareOrDownload(transactionsCSV(ds), `margen-movimientos-${today}.csv`, 'text/csv')
            if (r !== 'cancelled') toast('CSV listo')
          }}
        >
          Exportar movimientos (CSV)
        </Button>
      </Section>
    </Page>
  )
}

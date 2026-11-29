import { useMemo, useState } from 'react'
import type { Transaction } from '../db/types'
import { formatRelative, nextPeriod, periodFor, periodLabel, previousPeriod } from '../engine/dates'
import { formatMoney } from '../engine/money'
import { normalizeName } from '../engine/advice'
import { Icon, IconBubble } from '../lib/icons'
import { useApp, useLookups } from '../state/app'
import { Chip, Empty, LargeHeader, Money, Page } from '../ui/kit'
import { INCOME_SOURCES, TxEditor } from './txEditor'

type Filter = 'all' | 'expense' | 'income' | 'transfer'

export function TransactionsScreen() {
  const { ds, today, openSheet } = useApp()
  const lk = useLookups()
  const sd = ds.settings.monthStartDay
  const [period, setPeriod] = useState(() => periodFor(today, sd))
  const [filter, setFilter] = useState<Filter>('all')
  const [accountId, setAccountId] = useState<string | null>(null)
  const [categoryId, setCategoryId] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [searching, setSearching] = useState(false)

  const list = useMemo(() => {
    const q = normalizeName(query)
    return ds.transactions
      .filter((t) => {
        if (!q && (t.date < period.start || t.date > period.end)) return false
        if (filter === 'expense' && t.type !== 'expense') return false
        if (filter === 'income' && t.type !== 'income') return false
        if (filter === 'transfer' && t.type !== 'transfer' && t.type !== 'debt' && t.type !== 'adjustment') return false
        if (accountId && t.accountId !== accountId && t.toAccountId !== accountId) return false
        if (categoryId && t.categoryId !== categoryId) return false
        if (q) {
          const hay = normalizeName(`${t.note} ${lk.category.get(t.categoryId ?? '')?.name ?? ''} ${lk.account.get(t.accountId)?.name ?? ''} ${(t.amount / 100).toFixed(2)}`)
          if (!hay.includes(q)) return false
        }
        return true
      })
      .sort((a, b) => (a.date === b.date ? b.createdAt - a.createdAt : a.date < b.date ? 1 : -1))
  }, [ds.transactions, period, filter, accountId, categoryId, query, lk])

  const groups = useMemo(() => {
    const map = new Map<string, Transaction[]>()
    for (const t of list) {
      const arr = map.get(t.date) ?? []
      arr.push(t)
      map.set(t.date, arr)
    }
    return [...map.entries()]
  }, [list])

  const totals = useMemo(() => {
    let inc = 0
    let exp = 0
    for (const t of list) {
      if (t.type === 'income') inc += t.amount
      if (t.type === 'expense') exp += t.amount
    }
    return { inc, exp }
  }, [list])

  const isCurrent = period.start === periodFor(today, sd).start

  return (
    <Page>
      <LargeHeader
        eyebrow={query ? 'Buscando en todo' : periodLabel(period)}
        title="Movimientos"
        right={
          <button className="icon-btn round" onClick={() => setSearching((s) => !s)} aria-label="Buscar">
            <Icon name={searching ? 'x' : 'search'} size={20} />
          </button>
        }
      />
      {searching && (
        <input className="input" autoFocus placeholder="Buscar nota, categoría o importe" value={query} onChange={(e) => setQuery(e.target.value)} style={{ marginBottom: 12 }} />
      )}

      {!query && (
        <div className="spread card" style={{ padding: '8px 8px', marginBottom: 12 }}>
          <button className="icon-btn" onClick={() => setPeriod(previousPeriod(period, sd))} aria-label="Mes anterior">
            <Icon name="chevron-left" />
          </button>
          <div className="center">
            <div style={{ fontWeight: 600 }}>{periodLabel(period)}</div>
            <div className="tiny muted num">
              <span className="accent">+{formatMoney(totals.inc, { decimals: 'none' })}</span> · −{formatMoney(totals.exp, { decimals: 'none' })}
            </div>
          </div>
          <button className="icon-btn" onClick={() => !isCurrent && setPeriod(nextPeriod(period, sd))} aria-label="Mes siguiente" style={{ opacity: isCurrent ? 0.3 : 1 }}>
            <Icon name="chevron-right" />
          </button>
        </div>
      )}

      <div className="chips" style={{ marginBottom: 4 }}>
        {(
          [
            ['all', 'Todo'],
            ['expense', 'Gastos'],
            ['income', 'Ingresos'],
            ['transfer', 'Movimientos internos'],
          ] as const
        ).map(([v, l]) => (
          <Chip key={v} selected={filter === v} onClick={() => setFilter(v)}>
            {l}
          </Chip>
        ))}
        {ds.accounts.map((a) => (
          <Chip key={a.id} icon={a.icon} color={a.color} selected={accountId === a.id} onClick={() => setAccountId(accountId === a.id ? null : a.id)}>
            {a.name}
          </Chip>
        ))}
      </div>
      {filter === 'expense' && (
        <div className="chips" style={{ marginTop: 6 }}>
          {ds.categories
            .filter((c) => !c.archived)
            .map((c) => (
              <Chip key={c.id} icon={c.icon} color={c.color} selected={categoryId === c.id} onClick={() => setCategoryId(categoryId === c.id ? null : c.id)}>
                {c.name}
              </Chip>
            ))}
        </div>
      )}

      {groups.length === 0 ? (
        <Empty
          icon="inbox"
          title={query ? 'Nada coincide con tu búsqueda' : 'Sin movimientos este mes'}
          body={query ? undefined : 'Toca + para apuntar tu primer gasto o ingreso.'}
        />
      ) : (
        groups.map(([date, txs]) => {
          const net = txs.reduce((a, t) => a + (t.type === 'expense' ? -t.amount : t.type === 'income' ? t.amount : 0), 0)
          return (
            <div key={date}>
              <div className="day-head">
                <span>{formatRelative(date, today)}</span>
                <span className="num">{net ? formatMoney(net, { sign: true }) : ''}</span>
              </div>
              <div className="card flush">
                {txs.map((t) => (
                  <TxRow key={t.id} tx={t} onClick={() => openSheet((c) => <TxEditor close={c} tx={t} />, { tall: t.type !== 'adjustment' && t.type !== 'debt' })} />
                ))}
              </div>
            </div>
          )
        })
      )}
    </Page>
  )
}

export function TxRow({ tx, onClick }: { tx: Transaction; onClick?: () => void }) {
  const lk = useLookups()
  const acc = lk.account.get(tx.accountId)
  let icon = 'tag'
  let color = '#A0A7B4'
  let title = tx.note
  let sub = acc?.name ?? ''
  let amount = 0
  let tone = ''
  switch (tx.type) {
    case 'expense': {
      const c = lk.category.get(tx.categoryId ?? '')
      icon = c?.icon ?? 'tag'
      color = c?.color ?? color
      title = tx.note || c?.name || 'Gasto'
      sub = [tx.note ? c?.name : null, acc?.name, tx.goalId ? `de ${lk.goal.get(tx.goalId)?.name ?? 'meta'}` : null, tx.recurringId ? 'fijo' : null].filter(Boolean).join(' · ')
      amount = -tx.amount
      break
    }
    case 'income': {
      const s = INCOME_SOURCES.find((x) => x.value === tx.incomeSource)
      icon = s?.icon ?? 'arrow-in'
      color = '#C6F24E'
      title = tx.note || s?.label || 'Ingreso'
      sub = [tx.note ? s?.label : null, acc?.name].filter(Boolean).join(' · ')
      amount = tx.amount
      tone = 'accent'
      break
    }
    case 'transfer':
      icon = 'transfer'
      color = '#7C9CFF'
      title = tx.note || 'Movimiento entre cuentas'
      sub = `${acc?.name ?? ''} → ${lk.account.get(tx.toAccountId ?? '')?.name ?? ''}`
      amount = tx.amount
      tone = 'muted'
      break
    case 'adjustment':
      icon = 'sliders'
      title = tx.note || 'Ajuste de saldo'
      amount = tx.amount
      tone = 'muted'
      break
    case 'debt':
      icon = 'handshake'
      title = tx.note || 'Préstamo'
      amount = tx.amount
      tone = 'muted'
      break
  }
  return (
    <button className="list-row" onClick={onClick}>
      <IconBubble name={icon} color={color} />
      <div className="grow">
        <div className="title ellipsis">{title}</div>
        {sub && <div className="subtitle ellipsis">{sub}</div>}
      </div>
      <div className="trail">
        <Money cents={amount} sign={tx.type !== 'transfer'} className={tone} />
        {tx.excludeFromPace && <div className="tiny faint">excepcional</div>}
      </div>
    </button>
  )
}

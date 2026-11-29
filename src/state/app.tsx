import { useLiveQuery } from 'dexie-react-hooks'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { db } from '../db/db'
import { DEFAULT_SETTINGS, type DataSet } from '../db/types'
import { todayISO } from '../engine/dates'
import { computeSnapshot, type Snapshot } from '../engine/snapshot'

export type Tab = 'home' | 'tx' | 'goals' | 'plan'

export interface Route {
  name: string
  params?: Record<string, string | number | undefined>
  key: number
}

export interface SheetOpts {
  tall?: boolean
  title?: string
}

export interface SheetEntry extends SheetOpts {
  key: number
  render: (close: () => void) => ReactNode
}

export interface ToastEntry {
  key: number
  text: ReactNode
  action?: { label: string; onClick: () => void }
}

interface AppCtx {
  ds: DataSet
  snap: Snapshot
  today: string
  tab: Tab
  setTab: (t: Tab) => void
  stacks: Record<Tab, Route[]>
  push: (name: string, params?: Route['params']) => void
  pop: () => void
  sheets: SheetEntry[]
  openSheet: (render: SheetEntry['render'], opts?: SheetOpts) => void
  closeSheet: () => void
  toasts: ToastEntry[]
  toast: (text: ReactNode, action?: ToastEntry['action']) => void
  dismissToast: (key: number) => void
  celebrateKey: number
  celebrate: () => void
  go: (to: string, param?: string) => void
  registerGo: (fn: (to: string, param?: string) => void) => void
}

const Ctx = createContext<AppCtx | null>(null)

export function useApp(): AppCtx {
  const c = useContext(Ctx)
  if (!c) throw new Error('useApp fuera de AppProvider')
  return c
}

export function useDataSet(): DataSet | undefined {
  return useLiveQuery(async () => {
    const [accounts, categories, transactions, goals, goalEntries, recurring, debts, wishlist, templates, settings] = await Promise.all([
      db.accounts.orderBy('order').toArray(),
      db.categories.orderBy('order').toArray(),
      db.transactions.toArray(),
      db.goals.orderBy('priority').toArray(),
      db.goalEntries.toArray(),
      db.recurring.toArray(),
      db.debts.toArray(),
      db.wishlist.toArray(),
      db.templates.orderBy('order').toArray(),
      db.settings.get('main'),
    ])
    const ds: DataSet = {
      accounts,
      categories,
      transactions: transactions.filter((t) => !t.deletedAt),
      goals,
      goalEntries,
      recurring,
      debts,
      wishlist,
      templates,
      settings: { ...DEFAULT_SETTINGS, ...(settings ?? {}) },
    }
    return ds
  }, [])
}

/** Fecha de hoy que cambia sola a medianoche y al volver a la app. */
export function useToday(): string {
  const [today, setToday] = useState(todayISO())
  useEffect(() => {
    const tick = () => setToday((t) => (t === todayISO() ? t : todayISO()))
    const id = setInterval(tick, 30_000)
    document.addEventListener('visibilitychange', tick)
    window.addEventListener('focus', tick)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', tick)
      window.removeEventListener('focus', tick)
    }
  }, [])
  return today
}

let keySeq = 1

export function AppProvider({ ds, today, children }: { ds: DataSet; today: string; children: ReactNode }) {
  const snap = useMemo(() => computeSnapshot(ds, today), [ds, today])
  const [tab, setTabState] = useState<Tab>('home')
  const [stacks, setStacks] = useState<Record<Tab, Route[]>>({ home: [], tx: [], goals: [], plan: [] })
  const [sheets, setSheets] = useState<SheetEntry[]>([])
  const [toasts, setToasts] = useState<ToastEntry[]>([])
  const [celebrateKey, setCelebrateKey] = useState(0)
  const goRef = useRef<(to: string, param?: string) => void>(() => {})

  const tabRef = useRef<Tab>('home')
  const setTab = useCallback((t: Tab) => {
    // tocar la pestaña en la que ya estás vuelve al principio
    if (tabRef.current === t) setStacks((s) => ({ ...s, [t]: [] }))
    tabRef.current = t
    setTabState(t)
  }, [])

  const push = useCallback((name: string, params?: Route['params']) => {
    const t = tabRef.current
    setStacks((s) => ({ ...s, [t]: [...s[t], { name, params, key: keySeq++ }] }))
  }, [])

  const pop = useCallback(() => {
    const t = tabRef.current
    setStacks((s) => ({ ...s, [t]: s[t].slice(0, -1) }))
  }, [])

  const openSheet = useCallback((render: SheetEntry['render'], opts?: SheetOpts) => {
    setSheets((s) => [...s, { key: keySeq++, render, ...opts }])
  }, [])
  const closeSheet = useCallback(() => setSheets((s) => s.slice(0, -1)), [])

  const dismissToast = useCallback((key: number) => setToasts((t) => t.filter((x) => x.key !== key)), [])
  const toast = useCallback(
    (text: ReactNode, action?: ToastEntry['action']) => {
      const key = keySeq++
      setToasts((t) => [...t.slice(-1), { key, text, action }])
      setTimeout(() => dismissToast(key), action ? 5000 : 3200)
    },
    [dismissToast],
  )

  const celebrate = useCallback(() => setCelebrateKey((k) => k + 1), [])
  const registerGo = useCallback((fn: (to: string, param?: string) => void) => {
    goRef.current = fn
  }, [])
  const go = useCallback((to: string, param?: string) => goRef.current(to, param), [])

  const value: AppCtx = {
    ds,
    snap,
    today,
    tab,
    setTab,
    stacks,
    push,
    pop,
    sheets,
    openSheet,
    closeSheet,
    toasts,
    toast,
    dismissToast,
    celebrateKey,
    celebrate,
    go,
    registerGo,
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

/** Utilidades de búsqueda rápida */
export function useLookups() {
  const { ds } = useApp()
  return useMemo(
    () => ({
      account: new Map(ds.accounts.map((a) => [a.id, a])),
      category: new Map(ds.categories.map((c) => [c.id, c])),
      goal: new Map(ds.goals.map((g) => [g.id, g])),
      debt: new Map(ds.debts.map((d) => [d.id, d])),
    }),
    [ds],
  )
}

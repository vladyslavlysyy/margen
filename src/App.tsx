import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState, type ComponentType } from 'react'
import { postDueRecurring, purgeTrash, updateSettings } from './db/repo'
import type { Settings } from './db/types'
import { Icon } from './lib/icons'
import { verifyPasskey, verifyPin } from './lib/lock'
import { haptic, isStandalone, requestPersistence, setBadge, setHapticsEnabled } from './lib/platform'
import { AppProvider, useApp, useDataSet, useToday, type Tab } from './state/app'
import { Confetti, SheetHost, ToastHost } from './ui/sheet'
import { HomeScreen } from './screens/home'
import { TransactionsScreen } from './screens/transactions'
import { AllocateSheet, GoalDetail, GoalsScreen } from './screens/goals'
import { CapScreen, PlanScreen, RecurringScreen, SimulatorScreen } from './screens/plan'
import { ReportsScreen } from './screens/reports'
import {
  AccountsScreen,
  AppearanceScreen,
  BackupScreen,
  CategoriesScreen,
  DebtsScreen,
  DiagnosticsScreen,
  FreelanceScreen,
  IncomeScreen,
  LockSettingsScreen,
  PinPad,
  RemindersScreen,
  SavingScreen,
  SettingsScreen,
  TemplatesScreen,
  TrashScreen,
  WishlistScreen,
} from './screens/settings'
import { Onboarding } from './screens/onboarding'
import { TxEditor } from './screens/txEditor'
import { UpdatePrompt } from './ui/update'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ROUTES: Record<string, ComponentType<any>> = {
  settings: SettingsScreen,
  accounts: AccountsScreen,
  categories: CategoriesScreen,
  templates: TemplatesScreen,
  debts: DebtsScreen,
  wishlist: WishlistScreen,
  income: IncomeScreen,
  saving: SavingScreen,
  reminders: RemindersScreen,
  appearance: AppearanceScreen,
  lock: LockSettingsScreen,
  backup: BackupScreen,
  trash: TrashScreen,
  diagnostics: DiagnosticsScreen,
  freelance: FreelanceScreen,
  recurring: RecurringScreen,
  simulator: SimulatorScreen,
  cap: CapScreen,
  reports: ReportsScreen,
  goal: GoalDetail,
}

const ROOTS: Record<Tab, ComponentType> = { home: HomeScreen, tx: TransactionsScreen, goals: GoalsScreen, plan: PlanScreen }

function applyTheme(theme: Settings['theme']) {
  const dark = theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', dark ? '#0B0C0E' : '#F6F7F4'))
}

export default function App() {
  const ds = useDataSet()
  const today = useToday()
  const [unlocked, setUnlocked] = useState(false)
  const booted = useRef(false)
  const hiddenAt = useRef<number | null>(null)

  // Tareas al arrancar y cada día nuevo
  useEffect(() => {
    if (!ds?.settings.onboardingDone) return
    if (!booted.current) {
      booted.current = true
      purgeTrash(30)
      updateSettings({ lastOpenedAt: Date.now() })
      if (isStandalone()) requestPersistence()
    }
    postDueRecurring(today)
  }, [today, ds?.settings.onboardingDone]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!ds) return
    applyTheme(ds.settings.theme)
    setHapticsEnabled(ds.settings.hapticsEnabled)
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const on = () => applyTheme(ds.settings.theme)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [ds?.settings.theme, ds?.settings.hapticsEnabled]) // eslint-disable-line react-hooks/exhaustive-deps

  // Volver a bloquear si la app pasa más de 1 minuto en segundo plano
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === 'hidden') hiddenAt.current = Date.now()
      else if (hiddenAt.current && Date.now() - hiddenAt.current > 60_000) setUnlocked(false)
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])

  let content
  if (!ds) content = <Splash />
  else if (!ds.settings.onboardingDone) content = <Onboarding onDone={() => setUnlocked(true)} />
  else if (ds.settings.lockEnabled && ds.settings.pinHash && !unlocked) content = <LockScreen settings={ds.settings} onUnlock={() => setUnlocked(true)} />
  else
    content = (
      <AppProvider ds={ds} today={today}>
        <Shell />
      </AppProvider>
    )

  // El service worker se registra desde el primer momento, para que funcione sin internet aunque no hayas terminado la bienvenida
  return (
    <>
      {content}
      <UpdatePrompt />
    </>
  )
}

function Splash() {
  return (
    <div className="fullscreen dark" style={{ alignItems: 'center', justifyContent: 'center' }}>
      <img src={`${import.meta.env.BASE_URL}icons/icon-192.png`} width={84} height={84} alt="Margen" style={{ borderRadius: 20 }} />
    </div>
  )
}

function Shell() {
  const app = useApp()
  const { tab, setTab, stacks, openSheet, push, snap, ds, registerGo } = app

  useEffect(() => {
    registerGo((to, param) => {
      switch (to) {
        case 'goals':
          setTab('goals')
          break
        case 'goal':
          setTab('goals')
          setTimeout(() => push('goal', { id: param }), 0)
          break
        case 'plan':
          setTab('plan')
          break
        case 'recurring':
        case 'reports':
        case 'simulator':
        case 'cap':
          push(to)
          break
        case 'allocate':
          openSheet((c) => <AllocateSheet close={c} amount={param ? Number(param) : undefined} />, { tall: true })
          break
        case 'add':
          openSheet((c) => <TxEditor close={c} />, { tall: true })
          break
        default:
          if (ROUTES[to]) push(to, param ? { id: param } : undefined)
      }
    })
  }, [registerGo, setTab, push, openSheet])

  // Número en el icono (si se activó)
  useEffect(() => {
    if (!ds.settings.badgeEnabled) return
    setBadge(snap.due.length + snap.insights.filter((i) => i.tone === 'bad' || i.tone === 'warn').length)
  }, [snap, ds.settings.badgeEnabled])

  return (
    <div className="app">
      {(Object.keys(ROOTS) as Tab[]).map((t) => {
        const Root = ROOTS[t]
        const stack = stacks[t]
        return (
          <div key={t} style={{ display: t === tab ? 'block' : 'none', position: 'absolute', inset: 0 }} aria-hidden={t !== tab}>
            <Root />
            <AnimatePresence initial={false}>
              {stack.map((r) => {
                const C = ROUTES[r.name]
                return (
                  <motion.div
                    key={r.key}
                    style={{ position: 'absolute', inset: 0, zIndex: 2, background: 'var(--bg)' }}
                    initial={{ x: '100%' }}
                    animate={{ x: 0 }}
                    exit={{ x: '100%' }}
                    transition={{ type: 'spring', stiffness: 380, damping: 40 }}
                  >
                    {C ? <C {...(r.params ?? {})} /> : null}
                  </motion.div>
                )
              })}
            </AnimatePresence>
          </div>
        )
      })}
      <TabBar />
      <SheetHost />
      <ToastHost />
      <Confetti />
    </div>
  )
}

const TABS: { tab: Tab; label: string; icon: string }[] = [
  { tab: 'home', label: 'Inicio', icon: 'house' },
  { tab: 'tx', label: 'Movimientos', icon: 'receipt' },
  { tab: 'goals', label: 'Metas', icon: 'target' },
  { tab: 'plan', label: 'Plan', icon: 'pie' },
]

function TabBar() {
  const { tab, setTab, openSheet } = useApp()
  const btn = (t: (typeof TABS)[number]) => (
    <button
      key={t.tab}
      className="tab"
      aria-current={tab === t.tab ? 'page' : undefined}
      onClick={() => {
        if (tab !== t.tab) haptic('light')
        setTab(t.tab)
      }}
    >
      <Icon name={t.icon} size={24} strokeWidth={tab === t.tab ? 2.4 : 2} />
      {t.label}
      {tab === t.tab && <motion.span layoutId="tabdot" className="dot" transition={{ type: 'spring', stiffness: 500, damping: 35 }} />}
    </button>
  )
  return (
    <nav className="tabbar" aria-label="Secciones">
      {btn(TABS[0])}
      {btn(TABS[1])}
      <motion.button
        className="plus-btn"
        whileTap={{ scale: 0.9 }}
        aria-label="Añadir movimiento"
        onClick={() => {
          haptic('light')
          openSheet((c) => <TxEditor close={c} />, { tall: true })
        }}
      >
        <Icon name="plus" size={28} strokeWidth={2.6} />
      </motion.button>
      {btn(TABS[2])}
      {btn(TABS[3])}
    </nav>
  )
}

function LockScreen({ settings, onUnlock }: { settings: Settings; onUnlock: () => void }) {
  const [pin, setPin] = useState('')
  const [error, setError] = useState(false)
  const tried = useRef(false)

  async function tryPasskey() {
    if (!settings.passkeyId) return
    if (await verifyPasskey(settings.passkeyId)) {
      haptic('success')
      onUnlock()
    }
  }
  useEffect(() => {
    if (!tried.current && settings.passkeyId) {
      tried.current = true
      tryPasskey()
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="fullscreen dark" style={{ justifyContent: 'center', alignItems: 'center', gap: 8 }}>
      <img src={`${import.meta.env.BASE_URL}icons/icon-192.png`} width={64} height={64} alt="" style={{ borderRadius: 16 }} />
      <p style={{ fontWeight: 600, marginTop: 12 }}>Introduce tu PIN</p>
      <motion.div animate={error ? { x: [0, -10, 10, -6, 6, 0] } : {}} transition={{ duration: 0.35 }} style={{ width: '100%' }}>
        <PinPad
          dark
          value={pin}
          onChange={async (v) => {
            setPin(v)
            setError(false)
            if (v.length === 4) {
              if (await verifyPin(v, settings.pinHash!, settings.pinSalt!)) {
                haptic('success')
                onUnlock()
              } else {
                haptic('warning')
                setError(true)
                setPin('')
              }
            }
          }}
        />
      </motion.div>
      {settings.passkeyId && (
        <button className="btn ghost" style={{ color: '#C6F24E', marginTop: 12 }} onClick={tryPasskey}>
          <Icon name="scan-face" /> Usar Face ID
        </button>
      )}
    </div>
  )
}

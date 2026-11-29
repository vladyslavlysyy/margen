import { AnimatePresence, motion } from 'motion/react'
import { useRef, useState } from 'react'
import { db } from '../db/db'
import { BackupError, readBackup, restoreBackup } from '../db/backup'
import { saveGoal, saveRecurring } from '../db/repo'
import { defaultAccounts, defaultCategories, loadSampleData } from '../db/seed'
import { DEFAULT_SETTINGS, type IncomeMode } from '../db/types'
import { addMonths, todayISO } from '../engine/dates'
import { formatMoney, parseMoney } from '../engine/money'
import { Icon } from '../lib/icons'
import { haptic, isIOS, isStandalone, requestPersistence } from '../lib/platform'
import { Chip, Field } from '../ui/kit'

const RECURRING_QUICK = [
  { name: 'Alquiler', amount: '', cat: 'Casa', essential: true, sub: false },
  { name: 'Spotify', amount: '11,99', cat: 'Suscripciones', essential: false, sub: true },
  { name: 'Móvil', amount: '', cat: 'Móvil e internet', essential: true, sub: false },
  { name: 'Gimnasio', amount: '', cat: 'Salud', essential: false, sub: true },
  { name: 'Netflix', amount: '12,99', cat: 'Suscripciones', essential: false, sub: true },
]

export function Onboarding({ onDone }: { onDone: () => void }) {
  const today = todayISO()
  const [step, setStep] = useState(0)
  const [cash, setCash] = useState('')
  const [card, setCard] = useState('')
  const [mode, setMode] = useState<IncomeMode>('none')
  const [income, setIncome] = useState('')
  const [payDay, setPayDay] = useState(1)
  const [until, setUntil] = useState(addMonths(today, 4))
  const [goalName, setGoalName] = useState('')
  const [goalTarget, setGoalTarget] = useState('')
  const [goalDate, setGoalDate] = useState(addMonths(today, 6))
  const [fixed, setFixed] = useState<Record<string, { on: boolean; amount: string; day: number }>>(() =>
    Object.fromEntries(RECURRING_QUICK.map((r) => [r.name, { on: false, amount: r.amount, day: 1 }])),
  )
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const next = () => {
    haptic('light')
    setError(null)
    setStep((s) => s + 1)
  }

  async function finish() {
    setBusy(true)
    const cats = defaultCategories()
    const accounts = defaultAccounts(parseMoney(cash || '0') ?? 0, parseMoney(card || '0') ?? 0)
    await db.transaction('rw', [db.accounts, db.categories, db.settings], async () => {
      await db.accounts.bulkAdd(accounts)
      await db.categories.bulkAdd(cats)
      await db.settings.put({
        ...DEFAULT_SETTINGS,
        onboardingDone: true,
        incomeMode: mode,
        incomeAmount: mode === 'none' ? 0 : parseMoney(income || '0') ?? 0,
        incomePayDay: payDay,
        monthStartDay: mode === 'none' || payDay > 28 ? 1 : payDay,
        planUntil: mode === 'none' ? until : null,
        createdAt: Date.now(),
        lastOpenedAt: Date.now(),
      })
    })
    for (const r of RECURRING_QUICK) {
      const f = fixed[r.name]
      const amt = parseMoney(f.amount || '0') ?? 0
      if (!f.on || amt <= 0) continue
      const [y, m] = today.split('-').map(Number)
      const day = Math.min(28, Math.max(1, f.day))
      let anchor = `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`
      if (anchor < today) anchor = addMonths(anchor, 1)
      await saveRecurring({
        name: r.name,
        type: 'expense',
        amount: amt,
        frequency: 'monthly',
        every: 1,
        anchorDate: anchor,
        accountId: accounts[1].id,
        categoryId: cats.find((c) => c.name === r.cat)?.id ?? null,
        essential: r.essential,
        subscription: r.sub,
      })
    }
    const target = parseMoney(goalTarget || '0') ?? 0
    if (goalName.trim() && target > 0) {
      await saveGoal({ name: goalName.trim(), target, targetDate: goalDate > today ? goalDate : null, icon: GOAL_ICON[goalName] ?? 'target', color: '#7C9CFF' })
    }
    if (isStandalone()) await requestPersistence()
    haptic('success')
    onDone()
  }

  async function sample() {
    setBusy(true)
    await loadSampleData()
    onDone()
  }

  async function restoreFrom(file: File) {
    const text = await file.text()
    try {
      let pw: string | undefined
      let preview
      try {
        preview = await readBackup(text)
      } catch (e) {
        if (e instanceof BackupError && e.needsPassword) {
          pw = window.prompt('Contraseña de la copia') ?? undefined
          preview = await readBackup(text, pw)
        } else throw e
      }
      await restoreBackup(preview)
      onDone()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const steps = [
    // 0 — Bienvenida
    <div key="w" className="stack" style={{ flex: 1, justifyContent: 'center', alignItems: 'center', textAlign: 'center', gap: 18 }}>
      <motion.img
        src={`${import.meta.env.BASE_URL}icons/icon-512.png`}
        alt="Logo de Margen"
        width={112}
        height={112}
        style={{ borderRadius: 26 }}
        initial={{ scale: 0.6, opacity: 0, rotate: -8 }}
        animate={{ scale: 1, opacity: 1, rotate: 0 }}
        transition={{ type: 'spring', stiffness: 260, damping: 18 }}
      />
      <div>
        <h1 style={{ fontFamily: 'var(--font-round)', fontSize: 40, fontWeight: 700, letterSpacing: '-0.03em' }}>Margen</h1>
        <p style={{ color: '#A3A8B0', marginTop: 6 }}>Tu margen para gastar, claro cada día.</p>
      </div>
      <ul style={{ textAlign: 'left', color: '#D6D9DE', padding: 0, listStyle: 'none', display: 'grid', gap: 10, marginTop: 8 }}>
        {['Efectivo, tarjeta y ahorros en un solo sitio', 'Metas con fecha: te digo cuánto apartar', 'Cada día, cuánto puedes gastar sin romper tus planes', 'Todo se queda en tu iPhone'].map((t) => (
          <li key={t} className="row-flex" style={{ gap: 10 }}>
            <span style={{ color: '#C6F24E', display: 'inline-flex' }}>
              <Icon name="check" size={18} />
            </span>
            {t}
          </li>
        ))}
      </ul>
    </div>,

    // 1 — Dinero actual
    <div key="m" className="stack" style={{ gap: 16 }}>
      <h2 style={{ fontSize: 28, fontWeight: 700 }}>¿Cuánto tienes ahora?</h2>
      <p style={{ color: '#A3A8B0' }}>Lo que tengas hoy. Luego puedes añadir más cuentas (ahorro, hucha, PayPal…).</p>
      <Field label="Efectivo">
        <input className="input money dark-input" inputMode="decimal" value={cash} onChange={(e) => setCash(e.target.value)} placeholder="0 €" />
      </Field>
      <Field label="Tarjeta / cuenta del banco">
        <input className="input money dark-input" inputMode="decimal" value={card} onChange={(e) => setCard(e.target.value)} placeholder="0 €" />
      </Field>
    </div>,

    // 2 — Ingresos
    <div key="i" className="stack" style={{ gap: 16 }}>
      <h2 style={{ fontSize: 28, fontWeight: 700 }}>¿Cómo entra tu dinero?</h2>
      <div className="stack gap-s">
        {(
          [
            ['none', 'Ahora no tengo ingresos fijos', 'Regalos, dinero que me dan…'],
            ['fixed', 'Sueldo fijo', 'Cobro lo mismo cada mes'],
            ['variable', 'Sueldo variable', 'Cada mes cobro algo distinto'],
          ] as const
        ).map(([v, t, s]) => (
          <button key={v} className="card tap dark-card" onClick={() => setMode(v)} aria-pressed={mode === v} style={{ borderColor: mode === v ? '#C6F24E' : undefined }}>
            <div className="spread">
              <div>
                <div style={{ fontWeight: 600 }}>{t}</div>
                <div className="small" style={{ color: '#A3A8B0' }}>
                  {s}
                </div>
              </div>
              {mode === v && <Icon name="check" />}
            </div>
          </button>
        ))}
      </div>
      {mode === 'none' ? (
        <Field label="¿Hasta cuándo debe durarte el dinero?">
          <input className="input dark-input" type="date" value={until} min={today} onChange={(e) => e.target.value && setUntil(e.target.value)} />
        </Field>
      ) : (
        <>
          <Field label={mode === 'fixed' ? 'Sueldo neto al mes' : 'Lo que sueles ganar al mes'}>
            <input className="input money dark-input" inputMode="decimal" value={income} onChange={(e) => setIncome(e.target.value)} placeholder="1.200 €" />
          </Field>
          <Field label="Día de cobro (tu mes empezará ese día)">
            <input className="input dark-input" type="number" min={1} max={31} value={payDay} onChange={(e) => setPayDay(Math.min(31, Math.max(1, Number(e.target.value) || 1)))} />
          </Field>
        </>
      )}
    </div>,

    // 3 — Primera meta
    <div key="g" className="stack" style={{ gap: 16 }}>
      <h2 style={{ fontSize: 28, fontWeight: 700 }}>Tu primera meta</h2>
      <p style={{ color: '#A3A8B0' }}>Opcional. Te diré cuánto apartar al mes.</p>
      <div className="chips wrap">
        {Object.keys(GOAL_ICON).map((n) => (
          <Chip key={n} icon={GOAL_ICON[n]} selected={goalName === n} onClick={() => setGoalName(n)}>
            {n}
          </Chip>
        ))}
      </div>
      <Field label="Nombre">
        <input className="input dark-input" value={goalName} onChange={(e) => setGoalName(e.target.value)} placeholder="Viaje a Lisboa" />
      </Field>
      <Field label="¿Cuánto?">
        <input className="input money dark-input" inputMode="decimal" value={goalTarget} onChange={(e) => setGoalTarget(e.target.value)} placeholder="500 €" />
      </Field>
      <Field label="¿Para cuándo?">
        <input className="input dark-input" type="date" value={goalDate} min={today} onChange={(e) => e.target.value && setGoalDate(e.target.value)} />
      </Field>
    </div>,

    // 4 — Fijos
    <div key="f" className="stack" style={{ gap: 14 }}>
      <h2 style={{ fontSize: 28, fontWeight: 700 }}>Gastos fijos</h2>
      <p style={{ color: '#A3A8B0' }}>Opcional. Se descuentan solos de lo que puedes gastar. Puedes añadir más luego.</p>
      {RECURRING_QUICK.map((r) => {
        const f = fixed[r.name]
        return (
          <div key={r.name} className="card dark-card">
            <div className="spread">
              <span style={{ fontWeight: 600 }}>{r.name}</span>
              <input type="checkbox" className="switch" checked={f.on} onChange={(e) => setFixed({ ...fixed, [r.name]: { ...f, on: e.target.checked } })} aria-label={r.name} />
            </div>
            {f.on && (
              <div className="row-flex" style={{ marginTop: 10 }}>
                <input className="input money dark-input grow" inputMode="decimal" placeholder="Importe" value={f.amount} onChange={(e) => setFixed({ ...fixed, [r.name]: { ...f, amount: e.target.value } })} />
                <input className="input dark-input" style={{ width: 92 }} type="number" min={1} max={28} value={f.day} onChange={(e) => setFixed({ ...fixed, [r.name]: { ...f, day: Number(e.target.value) || 1 } })} aria-label="Día del mes" />
              </div>
            )}
          </div>
        )
      })}
    </div>,

    // 5 — Listo
    <div key="d" className="stack" style={{ flex: 1, justifyContent: 'center', textAlign: 'center', gap: 16 }}>
      <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 300, damping: 14 }} style={{ margin: '0 auto', width: 84, height: 84, borderRadius: 42, background: '#C6F24E', color: '#14161A', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="check" size={44} strokeWidth={2.6} />
      </motion.div>
      <h2 style={{ fontSize: 28, fontWeight: 700 }}>Todo listo</h2>
      <p style={{ color: '#A3A8B0' }}>
        Total: {formatMoney((parseMoney(cash || '0') ?? 0) + (parseMoney(card || '0') ?? 0))}. Apunta cada gasto con el botón <strong style={{ color: '#C6F24E' }}>+</strong>.
      </p>
      {isIOS() && !isStandalone() && (
        <div className="card dark-card" style={{ textAlign: 'left' }}>
          <strong>Instálala ahora</strong>
          <p className="small" style={{ color: '#A3A8B0', marginTop: 4 }}>
            Safari → Compartir → «Añadir a pantalla de inicio» con «Abrir como app web» activado. Después abre Margen desde el icono: los datos de esta pestaña no pasan a la app.
          </p>
        </div>
      )}
    </div>,
  ]

  const isLast = step === steps.length - 1
  return (
    <div className="fullscreen dark" data-onboarding>
      <style>{`
        [data-onboarding] .dark-input { background:#1C1F24; border-color:#262A30; color:#F4F5F7 }
        [data-onboarding] .dark-card { background:#1C1F24; border-color:#262A30; color:#F4F5F7 }
        [data-onboarding] .field > span { color:#A3A8B0 }
        [data-onboarding] .chip { background:#1C1F24; color:#F4F5F7 }
        [data-onboarding] .chip[aria-pressed='true'] { border-color:#C6F24E; background:#14161A }
        [data-onboarding] .switch { background:#262A30; border-color:#262A30 }
        [data-onboarding] .switch:checked { background:#C6F24E; border-color:#C6F24E }
      `}</style>
      <div className="spread" style={{ minHeight: 44 }}>
        {step > 0 && step < steps.length ? (
          <button className="icon-btn" style={{ color: '#F4F5F7' }} onClick={() => setStep(step - 1)} aria-label="Atrás">
            <Icon name="chevron-left" size={24} />
          </button>
        ) : (
          <span />
        )}
        {step > 0 && (
          <div className="row-flex" style={{ gap: 6 }}>
            {steps.slice(1).map((_, i) => (
              <span key={i} style={{ width: i + 1 === step ? 22 : 8, height: 8, borderRadius: 4, background: i + 1 <= step ? '#C6F24E' : '#2E333A', transition: 'all .3s' }} />
            ))}
          </div>
        )}
        <span style={{ width: 44 }} />
      </div>
      <AnimatePresence mode="wait">
        <motion.div
          key={step}
          initial={{ opacity: 0, x: 30 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -30 }}
          transition={{ duration: 0.25 }}
          style={{ flex: 1, display: 'flex', flexDirection: 'column', paddingTop: 12, paddingBottom: 16 }}
        >
          {steps[step]}
        </motion.div>
      </AnimatePresence>
      {error && <p className="error-text center">{error}</p>}
      <div className="stack gap-s">
        {step === 0 ? (
          <>
            <button className="btn primary block" onClick={next}>
              Empezar
            </button>
            <button className="btn block" style={{ background: '#1C1F24', color: '#F4F5F7' }} onClick={() => fileRef.current?.click()}>
              Restaurar una copia
            </button>
            <button className="btn ghost block" style={{ color: '#A3A8B0' }} onClick={sample} disabled={busy}>
              Probar con datos de ejemplo
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              style={{ display: 'none' }}
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) restoreFrom(f)
                e.target.value = ''
              }}
            />
          </>
        ) : isLast ? (
          <button className="btn primary block" onClick={finish} disabled={busy}>
            {busy ? 'Preparando…' : 'Entrar en Margen'}
          </button>
        ) : (
          <>
            <button className="btn primary block" onClick={next}>
              Continuar
            </button>
            {(step === 3 || step === 4) && (
              <button
                className="btn ghost block"
                style={{ color: '#A3A8B0' }}
                onClick={() => {
                  if (step === 3) {
                    setGoalName('')
                    setGoalTarget('')
                  }
                  next()
                }}
              >
                Ahora no
              </button>
            )}
          </>
        )}
      </div>
    </div>
  )
}

const GOAL_ICON: Record<string, string> = {
  Viaje: 'plane',
  'Carnet de conducir': 'car',
  Beca: 'graduation-cap',
  'Fondo de emergencia': 'umbrella',
}

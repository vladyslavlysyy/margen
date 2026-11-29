import { AnimatePresence, motion, useDragControls } from 'motion/react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Icon } from '../lib/icons'
import { useApp, type SheetEntry } from '../state/app'
import { keypadPress } from '../engine/money'
import { haptic } from '../lib/platform'

const SPRING = { type: 'spring', stiffness: 420, damping: 40, mass: 0.9 } as const

function SheetFrame({ entry, onClose, depth }: { entry: SheetEntry; onClose: () => void; depth: number }) {
  const controls = useDragControls()
  return (
    <>
      <motion.div className="backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} style={{ zIndex: 40 + depth * 2 }} />
      <motion.div
        className={'sheet' + (entry.tall ? ' tall' : '')}
        role="dialog"
        aria-modal="true"
        aria-label={entry.title}
        initial={{ y: '100%' }}
        animate={{ y: 0 }}
        exit={{ y: '100%' }}
        transition={SPRING}
        drag="y"
        dragListener={false}
        dragControls={controls}
        dragConstraints={{ top: 0, bottom: 0 }}
        dragElastic={{ top: 0, bottom: 0.6 }}
        onDragEnd={(_, info) => {
          if (info.offset.y > 120 || info.velocity.y > 600) onClose()
        }}
        style={{ zIndex: 41 + depth * 2 }}
      >
        <div onPointerDown={(e) => controls.start(e)} style={{ touchAction: 'none', paddingBottom: 2 }}>
          <div className="grab" />
        </div>
        {entry.render(onClose)}
      </motion.div>
    </>
  )
}

export function SheetHost() {
  const { sheets, closeSheet } = useApp()
  return (
    <AnimatePresence>
      {sheets.map((s, i) => (
        <SheetFrame key={s.key} entry={s} depth={i} onClose={closeSheet} />
      ))}
    </AnimatePresence>
  )
}

export function SheetHeader({ title, left, right, onClose }: { title?: ReactNode; left?: ReactNode; right?: ReactNode; onClose?: () => void }) {
  return (
    <div className="sheet-head">
      <div style={{ justifySelf: 'start' }}>
        {left ??
          (onClose && (
            <button className="icon-btn" onClick={onClose} style={{ color: 'var(--text2)' }}>
              Cerrar
            </button>
          ))}
      </div>
      <h2>{title}</h2>
      <div style={{ justifySelf: 'end' }}>{right}</div>
    </div>
  )
}

export function SheetBody({ children, style }: { children: ReactNode; style?: React.CSSProperties }) {
  return (
    <div className="sheet-body" style={style}>
      {children}
    </div>
  )
}

export function ToastHost() {
  const { toasts, dismissToast } = useApp()
  return (
    <div className="toast-host" aria-live="polite">
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.div
            key={t.key}
            className="toast"
            initial={{ opacity: 0, y: 24, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.98 }}
            transition={SPRING}
            onClick={() => dismissToast(t.key)}
          >
            <span className="grow">{t.text}</span>
            {t.action && (
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  t.action!.onClick()
                  dismissToast(t.key)
                }}
              >
                {t.action.label}
              </button>
            )}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  )
}

export function Keypad({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', ',', '0', 'back']
  return (
    <div className="keypad">
      {keys.map((k) => (
        <button
          key={k}
          className="key"
          aria-label={k === 'back' ? 'Borrar' : k}
          onClick={() => {
            haptic('light')
            onChange(keypadPress(value, k))
          }}
        >
          {k === 'back' ? <Icon name="delete" size={24} /> : k}
        </button>
      ))}
    </div>
  )
}

export function AmountDisplay({ text, tone }: { text: string; tone?: string }) {
  const [int, dec] = text.split(',')
  const shown = (int || '0').replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return (
    <div className="amount-display" style={{ color: tone }}>
      {shown}
      {dec !== undefined && <>,{dec}</>}
      <span className="caret" />
      <span className="cur">€</span>
    </div>
  )
}

/** Confeti sutil lima y marfil al cumplir una meta. */
export function Confetti() {
  const { celebrateKey } = useApp()
  const [active, setActive] = useState(0)
  useEffect(() => {
    if (!celebrateKey) return
    setActive(celebrateKey)
    const id = setTimeout(() => setActive(0), 1600)
    return () => clearTimeout(id)
  }, [celebrateKey])
  const pieces = useMemo(
    () =>
      Array.from({ length: 36 }, (_, i) => ({
        x: (Math.random() - 0.5) * 340,
        y: -240 - Math.random() * 260,
        r: Math.random() * 540,
        c: i % 3 === 0 ? '#F4F5F7' : i % 3 === 1 ? '#C6F24E' : '#9CCB2A',
        w: 6 + Math.random() * 6,
        d: Math.random() * 0.15,
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [active],
  )
  if (!active || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return null
  return (
    <div style={{ position: 'fixed', left: '50%', top: '55%', zIndex: 90, pointerEvents: 'none' }} aria-hidden="true">
      {pieces.map((p, i) => (
        <motion.span
          key={`${active}-${i}`}
          style={{ position: 'absolute', width: p.w, height: p.w * 0.5, background: p.c, borderRadius: 2 }}
          initial={{ x: 0, y: 0, rotate: 0, opacity: 1 }}
          animate={{ x: p.x, y: [0, p.y, p.y + 420], rotate: p.r, opacity: [1, 1, 0] }}
          transition={{ duration: 1.3, delay: p.d, ease: 'easeOut', times: [0, 0.4, 1] }}
        />
      ))}
    </div>
  )
}

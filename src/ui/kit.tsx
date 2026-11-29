import { animate, motion, useMotionValue, useMotionValueEvent } from 'motion/react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import type { Cents } from '../db/types'
import { formatMoney, moneyParts, type MoneyFormat } from '../engine/money'
import { Icon } from '../lib/icons'
import { haptic, prefersReducedMotion } from '../lib/platform'
import { useApp } from '../state/app'

// ============ Cifras ============

export function Money({ cents, className, ...fmt }: { cents: Cents; className?: string } & MoneyFormat) {
  return <span className={'num ' + (className ?? '')}>{formatMoney(cents, fmt)}</span>
}

/** Cifra que "cuenta" al cambiar. */
export function AnimatedMoney({ cents, className, small = true }: { cents: Cents; className?: string; small?: boolean }) {
  const mv = useMotionValue(cents)
  const [shown, setShown] = useState(cents)
  const first = useRef(true)
  useMotionValueEvent(mv, 'change', (v) => setShown(Math.round(v)))
  useEffect(() => {
    if (first.current || prefersReducedMotion()) {
      first.current = false
      mv.set(cents)
      setShown(cents)
      return
    }
    const c = animate(mv, cents, { duration: 0.6, ease: [0.22, 1, 0.36, 1] })
    return () => c.stop()
  }, [cents, mv])
  const p = moneyParts(shown)
  return (
    <span className={'num ' + (className ?? '')} aria-label={formatMoney(cents)}>
      {p.sign}
      {p.euros}
      {small ? <small>,{p.cents}&nbsp;€</small> : <>,{p.cents}&nbsp;€</>}
    </span>
  )
}

// ============ Cabeceras y páginas ============

export function Page({ children, className, noTabbar }: { children: ReactNode; className?: string; noTabbar?: boolean }) {
  return <div className={'page ' + (noTabbar ? 'no-tabbar ' : '') + (className ?? '')}>{children}</div>
}

export function LargeHeader({ eyebrow, title, right }: { eyebrow?: ReactNode; title: ReactNode; right?: ReactNode }) {
  return (
    <header className="large-header">
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
      </div>
      {right && <div className="row-flex" style={{ gap: 8 }}>{right}</div>}
    </header>
  )
}

export function NavHeader({ title, right, onBack }: { title: ReactNode; right?: ReactNode; onBack?: () => void }) {
  const { pop } = useApp()
  return (
    <header className="nav-header">
      <div className="left">
        <button className="icon-btn back-btn" onClick={onBack ?? pop} aria-label="Atrás">
          <Icon name="chevron-left" size={24} />
          Atrás
        </button>
      </div>
      <h2 className="ellipsis">{title}</h2>
      <div className="right">{right}</div>
    </header>
  )
}

export function Section({ title, action, children }: { title?: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="section">
      {(title || action) && (
        <div className="section-head">
          {title ? <h3>{title}</h3> : <span />}
          {action}
        </div>
      )}
      {children}
    </section>
  )
}

// ============ Botones y controles ============

export function Button({
  children,
  onClick,
  variant = 'secondary',
  block,
  small,
  disabled,
  icon,
  type = 'button',
  label,
}: {
  children?: ReactNode
  onClick?: () => void
  variant?: 'primary' | 'secondary' | 'dark' | 'danger' | 'ghost'
  block?: boolean
  small?: boolean
  disabled?: boolean
  icon?: string
  type?: 'button' | 'submit'
  label?: string
}) {
  return (
    <button
      type={type}
      aria-label={label}
      aria-disabled={disabled || undefined}
      className={`btn ${variant} ${block ? 'block' : ''} ${small ? 'small' : ''}`}
      onClick={() => {
        if (disabled) return
        haptic('light')
        onClick?.()
      }}
    >
      {icon && <Icon name={icon} size={small ? 16 : 20} />}
      {children}
    </button>
  )
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label?: string }) {
  const id = useId()
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          aria-pressed={o.value === value}
          onClick={() => {
            if (o.value !== value) haptic('light')
            onChange(o.value)
          }}
        >
          {o.value === value && <motion.span layoutId={'seg-' + id} className="pill" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Chip({ selected, onClick, icon, color, children }: { selected?: boolean; onClick?: () => void; icon?: string; color?: string; children: ReactNode }) {
  return (
    <button
      className={'chip' + (icon ? '' : ' no-icon')}
      aria-pressed={!!selected}
      onClick={() => {
        haptic('light')
        onClick?.()
      }}
    >
      {icon && (
        <span style={{ color: color ?? 'inherit', display: 'inline-flex' }}>
          <Icon name={icon} size={18} />
        </span>
      )}
      {children}
    </button>
  )
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <input
      type="checkbox"
      className="switch"
      role="switch"
      aria-label={label}
      checked={checked}
      onChange={(e) => {
        haptic('light')
        onChange(e.target.checked)
      }}
    />
  )
}

export function Badge({ tone, children, icon }: { tone: 'ok' | 'tight' | 'over' | 'neutral'; children: ReactNode; icon?: string }) {
  return (
    <span className={'badge ' + tone}>
      {icon && <Icon name={icon} size={12} strokeWidth={2.5} />}
      {children}
    </span>
  )
}

// ============ Listas ============

export function ListRow({
  icon,
  title,
  subtitle,
  trail,
  onClick,
  chevron,
  plain,
}: {
  icon?: ReactNode
  title: ReactNode
  subtitle?: ReactNode
  trail?: ReactNode
  onClick?: () => void
  chevron?: boolean
  plain?: boolean
}) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag className={'list-row' + (plain || !icon ? ' plain' : '')} onClick={onClick}>
      {icon}
      <div className="grow">
        <div className="title ellipsis">{title}</div>
        {subtitle && <div className="subtitle ellipsis">{subtitle}</div>}
      </div>
      {trail !== undefined && <div className="trail">{trail}</div>}
      {chevron && <Icon name="chevron-right" size={18} className="faint" />}
    </Tag>
  )
}

export function SettingRow({ icon, color, title, subtitle, trail, onClick }: { icon: string; color?: string; title: string; subtitle?: string; trail?: ReactNode; onClick?: () => void }) {
  return (
    <ListRow
      icon={
        <span className="ico sq" style={{ width: 32, height: 32, borderRadius: 9, background: color ?? 'var(--surface-alt)', color: color ? '#14161A' : 'var(--text)' }}>
          <Icon name={icon} size={18} />
        </span>
      }
      title={title}
      subtitle={subtitle}
      trail={trail}
      onClick={onClick}
      chevron={!!onClick && trail === undefined}
    />
  )
}

export function Empty({ icon, title, body, action }: { icon: string; title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="empty">
      <span className="ico">
        <Icon name={icon} size={26} />
      </span>
      <div style={{ fontWeight: 600 }}>{title}</div>
      {body && <div className="muted small">{body}</div>}
      {action && <div style={{ marginTop: 8 }}>{action}</div>}
    </div>
  )
}

export function Field({ label, children, error }: { label: string; children: ReactNode; error?: string | null }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {error && <div className="error-text">{error}</div>}
    </label>
  )
}

export function KV({ label, value, total, tone }: { label: ReactNode; value: ReactNode; total?: boolean; tone?: string }) {
  return (
    <div className={'kv' + (total ? ' total' : '')}>
      <span className={total ? '' : 'muted'}>{label}</span>
      <span className={'num ' + (tone ?? '')}>{value}</span>
    </div>
  )
}

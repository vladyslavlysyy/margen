import { motion } from 'motion/react'
import type { Cents } from '../db/types'
import { formatMoney } from '../engine/money'

const EASE = [0.22, 1, 0.36, 1] as const

export type Tone = 'ok' | 'tight' | 'over'
export const TONE_FILL: Record<Tone, string> = { ok: '#C6F24E', tight: '#FFB020', over: '#FF5A4F' }

/**
 * Anillo con "marca de margen": `value` es la parte llena (0..1) y `mark` la posición del límite.
 */
export function MarginRing({
  value,
  mark,
  size = 104,
  stroke = 10,
  tone = 'ok',
  track = 'var(--hero-track)',
  markColor = 'var(--hero-text)',
  children,
}: {
  value: number
  mark?: number | null
  size?: number
  stroke?: number
  tone?: Tone
  track?: string
  markColor?: string
  children?: React.ReactNode
}) {
  const r = (size - stroke) / 2 - 3
  const c = 2 * Math.PI * r
  const v = Math.max(0, Math.min(1, value))
  const cx = size / 2
  let tick: { x1: number; y1: number; x2: number; y2: number } | null = null
  if (mark !== undefined && mark !== null) {
    const a = Math.max(0, Math.min(1, mark)) * 2 * Math.PI - Math.PI / 2
    const inner = r - stroke / 2 - 3
    const outer = r + stroke / 2 + 3
    tick = { x1: cx + inner * Math.cos(a), y1: cx + inner * Math.sin(a), x2: cx + outer * Math.cos(a), y2: cx + outer * Math.sin(a) }
  }
  return (
    <div style={{ position: 'relative', width: size, height: size, flex: '0 0 auto' }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="presentation">
        <circle cx={cx} cy={cx} r={r} fill="none" stroke={track} strokeWidth={stroke} />
        <motion.circle
          cx={cx}
          cy={cx}
          r={r}
          fill="none"
          stroke={TONE_FILL[tone]}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          initial={{ strokeDashoffset: c }}
          animate={{ strokeDashoffset: c * (1 - v), stroke: TONE_FILL[tone] }}
          transition={{ duration: 0.9, ease: EASE }}
          transform={`rotate(-90 ${cx} ${cx})`}
        />
        {tick && (
          <motion.line
            {...tick}
            stroke={markColor}
            strokeWidth={3}
            strokeLinecap="round"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.7, duration: 0.3 }}
          />
        )}
      </svg>
      {children && (
        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column' }}>{children}</div>
      )}
    </div>
  )
}

/** Barra con marca de margen: `mark` suele ser dónde deberías ir hoy. */
export function MarginBar({ value, max, mark, tone = 'ok', color }: { value: number; max: number; mark?: number | null; tone?: Tone; color?: string }) {
  const pct = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0
  const m = mark !== undefined && mark !== null && max > 0 ? Math.max(0, Math.min(1, mark / max)) : null
  return (
    <div className="mbar" role="progressbar" aria-valuemin={0} aria-valuemax={max} aria-valuenow={value}>
      <motion.div
        className="fill"
        style={{ background: color ?? TONE_FILL[tone] }}
        initial={{ width: 0 }}
        animate={{ width: `${pct * 100}%` }}
        transition={{ duration: 0.8, ease: EASE }}
      />
      {m !== null && (
        <motion.div
          className="tick"
          style={{ left: `${m * 100}%` }}
          animate={pct >= m ? { scaleY: [1, 1.35, 1] } : {}}
          transition={{ duration: 0.4, delay: 0.8 }}
        />
      )}
    </div>
  )
}

export interface DonutSlice {
  key: string
  value: number
  color: string
  label: string
}

export function Donut({ slices, size = 132, stroke = 18, center }: { slices: DonutSlice[]; size?: number; stroke?: number; center?: React.ReactNode }) {
  const total = slices.reduce((a, s) => a + s.value, 0)
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const gap = slices.length > 1 ? 3 : 0
  let acc = 0
  return (
    <div style={{ position: 'relative', width: size, height: size, flex: '0 0 auto' }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label="Gasto por categoría">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-alt)" strokeWidth={stroke} />
        {total > 0 &&
          slices.map((s, i) => {
            const len = (s.value / total) * c
            const off = acc
            acc += len
            return (
              <motion.circle
                key={s.key}
                cx={size / 2}
                cy={size / 2}
                r={r}
                fill="none"
                stroke={s.color}
                strokeWidth={stroke}
                strokeDasharray={`${Math.max(0, len - gap)} ${c}`}
                initial={{ strokeDashoffset: -off + len, opacity: 0 }}
                animate={{ strokeDashoffset: -off, opacity: 1 }}
                transition={{ duration: 0.7, delay: i * 0.05, ease: EASE }}
                transform={`rotate(-90 ${size / 2} ${size / 2})`}
              />
            )
          })}
      </svg>
      {center && (
        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', textAlign: 'center' }}>{center}</div>
      )}
    </div>
  )
}

/** Barras dobles por mes: ingresos (lima) y gastos (grafito/marfil). */
export function MonthBars({ data, height = 140 }: { data: { label: string; income: Cents; expense: Cents; current?: boolean }[]; height?: number }) {
  const max = Math.max(1, ...data.map((d) => Math.max(d.income, d.expense)))
  const w = 100 / data.length
  return (
    <div>
      <svg width="100%" height={height} viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" role="img" aria-label="Ingresos y gastos por mes">
        {data.map((d, i) => {
          const hi = ((height - 4) * d.income) / max
          const he = ((height - 4) * d.expense) / max
          const x = i * w + w * 0.18
          const bw = w * 0.3
          return (
            <g key={d.label}>
              <motion.rect
                x={x}
                width={bw}
                rx={1.5}
                fill="#C6F24E"
                initial={{ height: 0, y: height }}
                animate={{ height: hi, y: height - hi }}
                transition={{ duration: 0.7, delay: i * 0.05, ease: EASE }}
              />
              <motion.rect
                x={x + bw + w * 0.04}
                width={bw}
                rx={1.5}
                fill="var(--text)"
                opacity={d.current ? 1 : 0.75}
                initial={{ height: 0, y: height }}
                animate={{ height: he, y: height - he }}
                transition={{ duration: 0.7, delay: i * 0.05 + 0.05, ease: EASE }}
              />
            </g>
          )
        })}
      </svg>
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${data.length}, 1fr)`, marginTop: 6 }}>
        {data.map((d) => (
          <div key={d.label} className="tiny center" style={{ color: d.current ? 'var(--text)' : 'var(--text3)' }}>
            {d.label}
          </div>
        ))}
      </div>
    </div>
  )
}

export function LineChart({ points, height = 120 }: { points: { label: string; value: number }[]; height?: number }) {
  if (points.length < 2) return null
  const vals = points.map((p) => p.value)
  const min = Math.min(...vals)
  const max = Math.max(...vals)
  const span = max - min || 1
  const xy = points.map((p, i) => [(i / (points.length - 1)) * 100, height - 8 - ((p.value - min) / span) * (height - 16)] as const)
  const d = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(2)},${y.toFixed(2)}`).join(' ')
  const area = `${d} L100,${height} L0,${height} Z`
  return (
    <div>
      <svg width="100%" height={height} viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" role="img" aria-label="Evolución de tu dinero">
        <path d={area} fill="rgba(198,242,78,0.18)" />
        <motion.path
          d={d}
          fill="none"
          stroke="var(--accent-text)"
          strokeWidth={2}
          vectorEffect="non-scaling-stroke"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 1, ease: EASE }}
        />
      </svg>
      <div className="spread tiny faint" style={{ marginTop: 4 }}>
        <span>{points[0].label}</span>
        <span>
          {formatMoney(min, { decimals: 'none' })} – {formatMoney(max, { decimals: 'none' })}
        </span>
        <span>{points[points.length - 1].label}</span>
      </div>
    </div>
  )
}

import type { Cents } from '../db/types'

const NBSP = ' '

function group(intPart: string): string {
  // Separador de miles con punto también para 4 cifras (1.250), como se escribe a mano en España.
  return intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}

export interface MoneyFormat {
  /** 'auto' oculta ",00"; 'always' muestra siempre céntimos; 'none' redondea a euros */
  decimals?: 'auto' | 'always' | 'none'
  /** muestra + en positivos */
  sign?: boolean
  /** sin símbolo € */
  bare?: boolean
}

export function formatMoney(cents: Cents, opts: MoneyFormat = {}): string {
  const { decimals = 'auto', sign = false, bare = false } = opts
  const neg = cents < 0
  let abs = Math.abs(Math.round(cents))
  let out: string
  if (decimals === 'none') {
    out = group(String(Math.round(abs / 100)))
  } else {
    const euros = Math.floor(abs / 100)
    const c = abs % 100
    out = group(String(euros))
    if (decimals === 'always' || c !== 0) out += ',' + String(c).padStart(2, '0')
  }
  const prefix = neg ? '−' : sign && cents > 0 ? '+' : ''
  return prefix + out + (bare ? '' : NBSP + '€')
}

/** Partes para la cifra protagonista: entero y céntimos por separado. */
export function moneyParts(cents: Cents): { sign: string; euros: string; cents: string } {
  const neg = cents < 0
  const abs = Math.abs(Math.round(cents))
  return {
    sign: neg ? '−' : '',
    euros: group(String(Math.floor(abs / 100))),
    cents: String(abs % 100).padStart(2, '0'),
  }
}

/** "12,5" | "12.50" | "1.250,40" → céntimos. Devuelve null si no es válido. */
export function parseMoney(input: string): Cents | null {
  let s = input.trim().replace(/\s|€/g, '')
  if (!s) return null
  const neg = s.startsWith('-') || s.startsWith('−')
  s = s.replace(/^[-−+]/, '')
  const lastComma = s.lastIndexOf(',')
  const lastDot = s.lastIndexOf('.')
  let decimalSep: string | null = null
  if (lastComma > -1 && lastDot > -1) decimalSep = lastComma > lastDot ? ',' : '.'
  else if (lastComma > -1) decimalSep = ','
  else if (lastDot > -1) {
    // "1.250" → miles; "12.5" → decimal
    const after = s.length - lastDot - 1
    decimalSep = after === 3 && s.indexOf('.') === lastDot ? null : '.'
    if (decimalSep === null) s = s.replace(/\./g, '')
  }
  let intPart = s
  let decPart = ''
  if (decimalSep) {
    const idx = s.lastIndexOf(decimalSep)
    intPart = s.slice(0, idx).replace(/[.,]/g, '')
    decPart = s.slice(idx + 1)
  }
  if (!/^\d*$/.test(intPart) || !/^\d*$/.test(decPart) || decPart.length > 2) return null
  if (!intPart && !decPart) return null
  const cents = Number(intPart || '0') * 100 + Number((decPart + '00').slice(0, 2))
  if (!Number.isSafeInteger(cents)) return null
  return neg ? -cents : cents
}

/** Estado del teclado numérico → céntimos. El teclado trabaja con texto "123,4". */
export function keypadToCents(text: string): Cents {
  if (!text) return 0
  const [i, d = ''] = text.split(',')
  return Number(i || '0') * 100 + Number((d + '00').slice(0, 2))
}

export function centsToKeypad(cents: Cents): string {
  if (!cents) return ''
  const abs = Math.abs(cents)
  const e = Math.floor(abs / 100)
  const c = abs % 100
  if (c === 0) return String(e)
  return `${e},${String(c).padStart(2, '0').replace(/0$/, '')}`
}

export function keypadPress(text: string, key: string): string {
  if (key === 'back') return text.slice(0, -1)
  if (key === ',') {
    if (text.includes(',')) return text
    return (text || '0') + ','
  }
  if (!/^\d$/.test(key)) return text
  const [i, d] = text.split(',')
  if (d !== undefined && d.length >= 2) return text
  if (d === undefined && i.length >= 7) return text // máximo 9.999.999 €
  if (text === '0') return key
  return text + key
}

/** Reparte `total` en partes proporcionales a `weights` sin perder céntimos (método del mayor resto). */
export function splitProportional(total: Cents, weights: number[]): Cents[] {
  const sum = weights.reduce((a, b) => a + Math.max(0, b), 0)
  if (sum <= 0 || total <= 0) return weights.map(() => 0)
  const raw = weights.map((w) => (Math.max(0, w) / sum) * total)
  const base = raw.map(Math.floor)
  let rest = total - base.reduce((a, b) => a + b, 0)
  const order = raw.map((r, i) => ({ i, frac: r - Math.floor(r) })).sort((a, b) => b.frac - a.frac)
  for (let k = 0; k < order.length && rest > 0; k++, rest--) base[order[k].i]++
  return base
}

export function sum(values: number[]): number {
  let s = 0
  for (const v of values) s += v
  return s
}

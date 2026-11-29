// Pequeñas utilidades del sistema: vibración, modo app, almacenamiento persistente, insignia.

let hapticsOn = true
export function setHapticsEnabled(v: boolean) {
  hapticsOn = v
}

/**
 * Vibración en iPhone: Safari no tiene navigator.vibrate, pero el control
 * <input type="checkbox" switch> produce la vibración del sistema al cambiar.
 * Debe llamarse dentro de un toque del usuario.
 */
export function haptic(kind: 'light' | 'success' | 'warning' = 'light') {
  if (!hapticsOn) return
  try {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator && typeof navigator.vibrate === 'function') {
      navigator.vibrate(kind === 'light' ? 8 : kind === 'success' ? [10, 40, 10] : [20, 60, 20])
      return
    }
    const pulse = () => {
      const label = document.createElement('label')
      label.ariaHidden = 'true'
      label.style.display = 'none'
      const input = document.createElement('input')
      input.type = 'checkbox'
      input.setAttribute('switch', '')
      label.appendChild(input)
      document.body.appendChild(label)
      label.click()
      label.remove()
    }
    pulse()
    if (kind !== 'light') setTimeout(pulse, 90)
  } catch {
    /* sin vibración */
  }
}

export function isStandalone(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean }
  return nav.standalone === true || window.matchMedia('(display-mode: standalone)').matches
}

export function isIOS(): boolean {
  const ua = navigator.userAgent
  return /iPhone|iPad|iPod/.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1)
}

export function iosVersion(): string | null {
  const m = navigator.userAgent.match(/OS (\d+)[_.](\d+)(?:[_.](\d+))? like Mac OS X/)
  if (m) return [m[1], m[2], m[3]].filter(Boolean).join('.')
  const v = navigator.userAgent.match(/Version\/(\d+(?:\.\d+)*)/)
  return v ? v[1] : null
}

export async function requestPersistence(): Promise<boolean | null> {
  try {
    if (!navigator.storage?.persist) return null
    if (await navigator.storage.persisted()) return true
    return await navigator.storage.persist()
  } catch {
    return null
  }
}

export async function storageInfo(): Promise<{ persisted: boolean | null; usage: number | null; quota: number | null }> {
  try {
    const persisted = navigator.storage?.persisted ? await navigator.storage.persisted() : null
    const est = navigator.storage?.estimate ? await navigator.storage.estimate() : null
    return { persisted, usage: est?.usage ?? null, quota: est?.quota ?? null }
  } catch {
    return { persisted: null, usage: null, quota: null }
  }
}

export async function setBadge(count: number) {
  const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> }
  try {
    if (count > 0) await nav.setAppBadge?.(count)
    else await nav.clearAppBadge?.()
  } catch {
    /* no soportado */
  }
}

export function formatBytes(n: number | null): string {
  if (n === null) return '—'
  if (n < 1024) return `${n} B`
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1).replace('.', ',')} KB`
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1).replace('.', ',')} MB`
  return `${(n / 1024 ** 3).toFixed(1).replace('.', ',')} GB`
}

export function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

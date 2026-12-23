// Theme preference: 'light' | 'dark' | 'system' (default). Stored per browser; applied as <html class="dark|light">.
// src/theme.css styles html.dark explicitly and html:not(.light) under prefers-color-scheme: dark, so the system
// default needs no JavaScript before first paint (the dashboard ships no inline scripts: strict CSP).
export type Theme = 'light' | 'dark' | 'system'
export const THEMES: Theme[] = ['light', 'dark', 'system']
const KEY = 'envfront:theme'

export function parseTheme(v: unknown): Theme {
  return v === 'light' || v === 'dark' ? v : 'system'
}

export function getTheme(): Theme {
  try {
    return parseTheme(localStorage.getItem(KEY))
  } catch {
    return 'system'
  }
}

/** The class list html gets for a preference: an explicit choice pins one class, system clears both. */
export function htmlClass(t: Theme): 'light' | 'dark' | null {
  return t === 'system' ? null : t
}

export function applyTheme(t: Theme): void {
  const el = document.documentElement
  el.classList.remove('light', 'dark')
  const c = htmlClass(t)
  if (c) el.classList.add(c)
}

export function setTheme(t: Theme): void {
  try {
    if (t === 'system') localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, t)
  } catch {
    /* private mode */
  }
  applyTheme(t)
  for (const l of listeners) l()
}

const listeners = new Set<() => void>()
export function subscribeTheme(cb: () => void): () => void {
  listeners.add(cb)
  return () => {
    listeners.delete(cb)
  }
}

/** What is effectively shown right now (for the toggle's icon). */
export function effectiveTheme(t: Theme = getTheme()): 'light' | 'dark' {
  if (t !== 'system') return t
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

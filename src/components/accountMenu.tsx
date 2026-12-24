// Header account popup: who you are, Account / Key / CLI tokens, theme choice, Logout.
import { Link, useNavigate } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react'
import { api } from '@/api/client'
import { dropUserKey, type Me } from '@/api/hooks'
import { keystore } from '@/crypto/keystore'
import { THEMES, getTheme, setTheme, subscribeTheme, type Theme } from '@/lib/theme'

const THEME_LABEL: Record<Theme, string> = { light: 'Light', dark: 'Dark', system: 'System' }

export function AccountMenu({ me }: { me: Me }) {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const wrap = useRef<HTMLDivElement>(null)
  const btn = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<CSSProperties>({})
  const theme = useSyncExternalStore(subscribeTheme, getTheme, () => 'system' as Theme)
  const initials = (me.user.name || me.user.email).trim().slice(0, 1).toUpperCase()

  const place = () => {
    const r = btn.current?.getBoundingClientRect()
    if (r) setPos({ position: 'fixed', top: r.bottom + 6, right: Math.max(8, window.innerWidth - r.right) })
  }
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    window.addEventListener('resize', place)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', place)
    }
  }, [open])

  const logout = async () => {
    setOpen(false)
    await api.post('/auth/logout')
    keystore.lock('logout')
    dropUserKey()
    qc.clear()
    await navigate({ to: '/login', search: { next: undefined, error: undefined } })
  }
  const item = 'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-ink-2 transition-colors hover:bg-wash hover:text-ink'
  return (
    <div ref={wrap} className="relative" data-account-menu>
      <button
        ref={btn}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Account menu"
        className="-mr-1.5 flex h-8 items-center gap-2 rounded-md pr-1.5 pl-1 text-sm text-ink-2 transition-colors hover:bg-wash hover:text-ink"
        onClick={() => {
          place()
          setOpen((v) => !v)
        }}
        data-account-open
      >
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-wash-2 text-xs font-medium text-ink">{initials}</span>
        <span className="hidden max-w-[12rem] truncate sm:inline">{me.user.name || me.user.email}</span>
        <svg className={`h-3.5 w-3.5 text-muted transition-transform ${open ? 'rotate-180' : ''}`} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M6 8l4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open ? (
        <div role="menu" style={pos} className="popover z-[60] w-64 p-1.5" data-account-popup>
          <div className="px-2 py-1.5">
            <div className="truncate text-sm font-medium text-ink">{me.user.name}</div>
            <div className="truncate text-xs text-muted">{me.user.email}</div>
          </div>
          <div className="my-1 border-t border-rule-soft" />
          <Link to="/me" className={item} role="menuitem" onClick={() => setOpen(false)}>
            Account
          </Link>
          <Link to="/me/security" className={item} role="menuitem" onClick={() => setOpen(false)}>
            Security
          </Link>
          <Link to="/me/key" className={item} role="menuitem" onClick={() => setOpen(false)}>
            {me.user.has_user_key ? 'Your key' : 'Set up your key'}
          </Link>
          <Link to="/me/tokens" className={item} role="menuitem" onClick={() => setOpen(false)}>
            CLI tokens
          </Link>
          <div className="my-1 border-t border-rule-soft" />
          <div className="px-2 py-1.5">
            <div className="mb-1.5 text-xs text-muted">Theme</div>
            <div className="seg flex!" role="group" aria-label="theme">
              {THEMES.map((t) => (
                <button key={t} type="button" className={`seg-item flex-1 px-1! text-xs! leading-5! ${theme === t ? 'seg-on' : ''}`} onClick={() => setTheme(t)} aria-pressed={theme === t} data-theme-choice={t}>
                  {THEME_LABEL[t]}
                </button>
              ))}
            </div>
          </div>
          <div className="my-1 border-t border-rule-soft" />
          <button type="button" className={item} role="menuitem" onClick={() => void logout()} data-logout>
            Log out
          </button>
        </div>
      ) : null}
    </div>
  )
}

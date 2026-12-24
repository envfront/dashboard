import { Link, Outlet, useNavigate, useRouteContext } from '@tanstack/react-router'
import type { useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { fetchMe, qk } from '@/api/hooks'
import { keystore } from '@/crypto/keystore'
import { useKeystore } from '@/crypto/useKeystore'
import { ErrorBox, Field, Modal } from './ui'
import { api, ApiError, errMsg } from '@/api/client'
import { unlockRequest, useUnlockRequest } from './unlock'
import { Breadcrumb } from './breadcrumb'
import { AccountMenu } from './accountMenu'
import { ConfirmHost } from './confirm'
import { ToastHost } from './toast'
import { ReauthHost } from './prove'
import { LogoMark, Wordmark } from './logo'
import { useDocumentTitle } from './title'
import { SUPPORT_EMAIL } from '@/lib/links'

export function Layout() {
  const { me } = useRouteContext({ from: '__root__' })
  const ks = useKeystore()
  const [unlockOpen, setUnlockOpen] = useState(false)
  const req = useUnlockRequest()

  useDocumentTitle()

  return (
    <div className="flex min-h-screen flex-col">
      <a href="#main" className="sr-only rounded-md border border-field bg-raised px-3 py-2 text-sm font-medium text-ink focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[80]">
        Skip to content
      </a>
      {me ? (
        <header className="topbar sticky top-0 z-40">
          <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4">
            <Link to="/" className="flex shrink-0 items-center gap-2 rounded-md" aria-label="envfront home">
              <LogoMark className="h-6 w-6" />
              <Wordmark className="h-3.5" />
            </Link>
            <div className="flex shrink-0 items-center gap-2 text-sm">
              <KeyPill hasKey={me.user.has_user_key} unlocked={ks.unlocked} onUnlock={() => setUnlockOpen(true)} />
              <AccountMenu me={me} />
            </div>
          </div>
        </header>
      ) : null}
      {me && me.user.email_verified === false ? <VerifyBanner /> : null}
      {me ? (
        <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 pt-6 pb-12">
          <Breadcrumb />
          <Outlet />
        </main>
      ) : (
        // Signed out (login, signup, password reset, invite, verify): no app bar. Each of these pages already links
        // to the others, so the bar would only repeat them.
        <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 pt-12 pb-10 sm:pt-20 sm:pb-16" data-auth-shell>
          <div className="mb-8 flex items-center justify-center gap-2.5">
            <LogoMark className="h-7 w-7" />
            <Wordmark className="h-4" />
          </div>
          <Outlet />
        </main>
      )}
      <footer className="border-t border-rule-soft">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-4 text-xs text-muted">
          <span>Releases are signed in your browser or CLI. The server stores and forwards them; it never holds a private key.</span>
          <a href={`mailto:${SUPPORT_EMAIL}`} className="shrink-0 transition-colors hover:text-ink">
            {SUPPORT_EMAIL}
          </a>
        </div>
      </footer>
      <ConfirmHost />
      <ToastHost />
      {unlockOpen || req.open ? (
        <UnlockModal
          onClose={() => {
            setUnlockOpen(false)
            unlockRequest.done(keystore.isUnlocked())
          }}
        />
      ) : null}
      <ReauthHost />
    </div>
  )
}

/** Unknown URL. Rendered inside the shell, so the header and account menu still work. */
export function NotFoundPage() {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center py-16 text-center" data-not-found>
      <div className="text-sm text-muted tabular-nums">404</div>
      <h1 className="mt-1 text-xl tracking-tight">This page does not exist</h1>
      <p className="mt-2 text-sm leading-relaxed text-muted">The link may be old, or the organization or project was renamed or deleted. Nothing happened to your data.</p>
      <Link to="/" className="btn btn-primary mt-5">
        Back to organizations
      </Link>
    </div>
  )
}

/** A route threw while loading or rendering. Shows the message and the two things that usually fix it. */
export function RouteErrorPage({ error, reset }: { error: unknown; reset?: () => void }) {
  return (
    <div className="mx-auto max-w-md space-y-4 py-16 text-center" data-route-error>
      <h1 className="text-xl tracking-tight">Something went wrong</h1>
      <p className="text-sm leading-relaxed text-muted">The page could not be shown. Your keys and drafts are not affected.</p>
      <div className="text-left">
        <ErrorBox error={error} />
      </div>
      <div className="flex justify-center gap-2">
        {reset ? (
          <button type="button" className="btn btn-primary" onClick={reset}>
            Try again
          </button>
        ) : null}
        <button type="button" className="btn" onClick={() => window.location.reload()}>
          Reload
        </button>
      </div>
    </div>
  )
}

const KeyIcon = ({ className = '' }: { className?: string }) => (
  <svg className={`h-4 w-4 shrink-0 ${className}`} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="6.75" cy="13.25" r="3.25" />
    <path d="M9.2 10.8l6.3-6.3M13 7l2.2 2.2M15.5 4.5l1 1" />
  </svg>
)

/** Signing-key status in the header: set up → locked (Unlock) → unlocked (Lock). Key material lives only in this tab. */
function KeyPill({ hasKey, unlocked, onUnlock }: { hasKey: boolean; unlocked: boolean; onUnlock: () => void }) {
  const pill = 'flex h-8 items-center rounded-md border border-rule text-[0.8125rem] whitespace-nowrap text-ink-2'
  const side = 'rounded-md px-2.5 py-1 font-medium text-ink transition-colors hover:bg-wash'
  if (!hasKey)
    return (
      <Link to="/me/key" className={`${pill} gap-2 px-2.5 font-medium transition-colors hover:bg-wash hover:text-ink`} data-key-pill="none">
        <span className="h-1.5 w-1.5 rounded-full bg-warn" aria-hidden="true" /> Set up your key
      </Link>
    )
  return (
    <span className={pill} data-key-pill={unlocked ? 'unlocked' : 'locked'}>
      <Link to="/me/key" className="flex items-center gap-1.5 rounded-md py-1 pr-2 pl-2.5 transition-colors hover:text-ink" title="Your key">
        <KeyIcon className={`max-[359px]:hidden ${unlocked ? 'text-go' : 'text-muted'}`} />
        <span>{unlocked ? 'Unlocked' : 'Locked'}</span>
      </Link>
      <span className="h-4 w-px bg-rule" aria-hidden="true" />
      {unlocked ? (
        <button type="button" className={side} onClick={() => keystore.lock('manual')} title="Wipe key material from this tab" data-key-lock>
          Lock
        </button>
      ) : (
        <button type="button" className={side} onClick={onUnlock} data-key-unlock>
          Unlock
        </button>
      )}
    </span>
  )
}

export function UnlockModal({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate()
  const [pass, setPass] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<unknown>(null)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setErr(null)
    try {
      await keystore.unlock(pass)
      setPass('')
      onClose()
    } catch (e) {
      setErr(e instanceof Error && e.message.startsWith('decrypt_failed') ? new Error('Wrong passphrase') : e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title="Unlock signing keys" onClose={onClose}>
      <form onSubmit={(e) => void submit(e)} className="space-y-3" data-unlock>
        <p className="text-sm leading-relaxed text-ink-2">Your key passphrase is used locally to decrypt your user key. It is never sent to the server.</p>
        <Field label="Key passphrase">
          <input className="input" type="password" autoFocus autoComplete="current-password" value={pass} onChange={(e) => setPass(e.target.value)} />
        </Field>
        <ErrorBox error={err} />
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            className="text-xs text-muted underline"
            data-forgot-passphrase
            onClick={() => {
              onClose()
              void navigate({ to: '/me/key' })
            }}
          >
            Forgot passphrase?
          </button>
          <span className="flex gap-2">
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy || !pass}>
              {busy ? 'Deriving key…' : 'Unlock'}
            </button>
          </span>
        </div>
      </form>
    </Modal>
  )
}

export const invalidateMe = (qc: ReturnType<typeof useQueryClient>) => qc.fetchQuery({ queryKey: qk.me, queryFn: fetchMe, staleTime: 0 })

/** Shown while the account email is unverified: publishing, invites, tokens and new orgs are blocked until then. */
export function VerifyBanner() {
  const [state, setState] = useState<'idle' | 'busy' | 'sent' | 'error'>('idle')
  const [msg, setMsg] = useState('')
  const resend = async () => {
    setState('busy')
    try {
      await api.post('/auth/verify/resend')
      setState('sent')
      setMsg('Verification email sent. Check your inbox.')
    } catch (e) {
      setState('error')
      setMsg(e instanceof ApiError && e.status === 429 ? 'Please wait a minute before requesting another email.' : errMsg(e))
    }
  }
  return (
    <div className="border-b border-warn/25 bg-warn/8 text-[0.8125rem] text-ink" data-verify-banner>
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-2">
        <span>
          <b>Verify your email.</b> Publishing releases, creating tokens, orgs and invites stay disabled until you open the link we sent you.
        </span>
        <span className="flex items-center gap-2">
          {msg ? <span className="text-xs">{msg}</span> : null}
          <button type="button" className="btn btn-sm" onClick={() => void resend()} disabled={state === 'busy' || state === 'sent'}>
            {state === 'busy' ? 'Sending…' : state === 'sent' ? 'Sent' : 'Resend email'}
          </button>
        </span>
      </div>
    </div>
  )
}

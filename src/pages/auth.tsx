import { useNavigate, useRouter, useSearch, Link } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { API_URL, ApiError, api } from '@/api/client'
import { fetchMe, qk, useProviders } from '@/api/hooks'
import { ErrorBox, Field, Notice, PanelHead, Steps } from '@/components/ui'
import { safeNext } from '@/lib/safeNext'
import { oauthErrorMessage, oauthStartUrl, providerLabel } from '@/lib/oauth'
import { ssoErrorMessage, ssoStartUrl } from '@/lib/sso'
import type { SSOLookup } from '@/api/types'
import { cleanCode, resendWait, signupErrorMessage, signupErrorStep, type SignupStep } from '@/lib/signup'
import { isHosted, PRIVACY_URL, TERMS_URL } from '@/lib/legal'
import { proofError, type Pending } from '@/lib/security'
import { autofillSupported, forgetPasskey, getPasskey, passkeysSupported, type RequestOptions } from '@/lib/webauthn'

const Or = () => (
  <div className="flex items-center gap-3 text-xs text-muted" role="separator">
    <span className="h-px flex-1 bg-rule" /> or <span className="h-px flex-1 bg-rule" />
  </div>
)

export function OAuthButtons({ next, bare }: { next: string; bare?: boolean }) {
  const providers = useProviders()
  if (!providers.data?.length) return null
  return (
    <div className="space-y-2">
      {bare ? null : <Or />}
      {providers.data.map((p) => (
        <a key={p} className="btn w-full justify-center" href={oauthStartUrl(API_URL, p, next)} data-oauth={p}>
          Continue with {providerLabel(p)}
        </a>
      ))}
    </div>
  )
}

/** "Continue with SSO": email → GET /auth/sso/lookup → redirect to the org's OIDC start URL. */
export function SSOButton({ next }: { next: string }) {
  const [open, setOpen] = useState(false)
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<unknown>(null)
  const go = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setErr(null)
    try {
      const r = await api.get<SSOLookup>(`/auth/sso/lookup?email=${encodeURIComponent(email.trim())}`)
      if (!r.enabled) throw new Error('SSO is configured for this domain but currently disabled. Ask your organization owner.')
      window.location.assign(ssoStartUrl(API_URL, r.org_slug, next))
    } catch (e) {
      setErr(e instanceof ApiError && e.status === 404 ? new Error('No organization uses SSO for this email domain. Log in with a password or a linked provider.') : e)
      setBusy(false)
    }
  }
  if (!open)
    return (
      <button type="button" className="btn w-full justify-center" onClick={() => setOpen(true)} data-sso-open>
        Continue with SSO
      </button>
    )
  return (
    <form onSubmit={(e) => void go(e)} className="space-y-2 rounded-lg border border-rule p-3" data-sso-form>
      <Field label="Work email">
        <input className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
      </Field>
      <ErrorBox error={err} />
      <div className="flex gap-2">
        <button className="btn btn-primary flex-1 justify-center" disabled={busy}>
          {busy ? 'Looking up…' : 'Continue'}
        </button>
        <button type="button" className="btn" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  )
}

export function useAfterAuth() {
  const qc = useQueryClient()
  const router = useRouter()
  const navigate = useNavigate()
  return async (next?: string) => {
    // fetchQuery (not invalidate): the me query may have no observer on auth pages,
    // so invalidate would leave the cached null in place and the guard would bounce to /login.
    await qc.fetchQuery({ queryKey: qk.me, queryFn: fetchMe, staleTime: 0 })
    // Navigate first: reloading this page while signed in would send it to `/` (skipWhenSignedIn), not to `next`.
    await navigate({ href: safeNext(next, '/') })
    await router.invalidate()
  }
}

type SignInOptions = { state: string; options: RequestOptions }
const askSignIn = () => api.post<SignInOptions>('/auth/passkey/options')

/** Signs in with a passkey alone. The answer names the account, so nobody types an email address. */
async function signInWithPasskey(o: SignInOptions, more?: Parameters<typeof getPasskey>[1]): Promise<void> {
  const credential = await getPasskey(o.options, more)
  try {
    await api.post('/auth/passkey', { state: o.state, credential })
  } catch (e) {
    if (e instanceof ApiError && e.code === 'unknown_passkey') forgetPasskey(o.options, credential)
    throw e
  }
}

/** The question kept open behind the email field is good for five minutes on the server. */
const AUTOFILL_MS = 4 * 60_000

/**
 * Offers passkeys in the autofill list of the email field and signs in with the one that is picked. A browser runs one
 * passkey request at a time, so the button pauses this one and resumes it when its own came to nothing.
 */
function usePasskeyAutofill(done: () => Promise<void>, failed: (e: unknown) => void) {
  const cb = useRef({ done, failed })
  cb.current = { done, failed }
  const [offer] = useState(() => {
    // one at a time: a new run or a pause ends the one before, whatever it was waiting for
    let current: AbortController | null = null
    const pause = () => {
      current?.abort()
      current = null
    }
    const run = async () => {
      pause()
      const mine = (current = new AbortController())
      const live = () => !mine.signal.aborted
      if (!(await autofillSupported())) return
      while (live()) {
        const o = await askSignIn().catch(() => null) // no passkeys on this server, or no network: no offer
        if (!o || !live()) return
        const old = new AbortController()
        const end = () => old.abort()
        mine.signal.addEventListener('abort', end)
        const timer = setTimeout(end, AUTOFILL_MS)
        try {
          await signInWithPasskey(o, { mediation: 'conditional', signal: old.signal })
          return void (await cb.current.done())
        } catch (e) {
          if (old.signal.aborted) continue // paused, or time for a new question
          if (!(e instanceof ApiError)) return // the browser withdrew the offer
          cb.current.failed(e)
        } finally {
          clearTimeout(timer)
          mine.signal.removeEventListener('abort', end)
        }
      }
    }
    return { run, pause }
  })
  useEffect(() => {
    void offer.run()
    return offer.pause
  }, [offer])
  return offer
}

export function LoginPage() {
  const { next, error } = useSearch({ from: '/login' })
  const after = useAfterAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [err, setErr] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setErr(null)
    try {
      const r = await api.post<{ mfa?: Pending }>('/auth/login', { email, password })
      if (r.mfa) return await navigate({ to: '/login/verify', search: { next } })
      await after(next)
    } catch (e) {
      setErr(e)
    } finally {
      setBusy(false)
    }
  }
  const refused = (e: unknown) => {
    const m = proofError(e)
    setErr(m ? new Error(m) : null)
  }
  const autofill = usePasskeyAutofill(() => after(next), refused)
  const passkey = async () => {
    autofill.pause()
    setBusy(true)
    setErr(null)
    try {
      await signInWithPasskey(await askSignIn())
      await after(next)
    } catch (e) {
      refused(e)
      void autofill.run()
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="mx-auto max-w-sm">
      <form onSubmit={(e) => void submit(e)} className="card space-y-4 p-6">
        <PanelHead title="Log in" as="h1" size="lg" />
        <p className="-mt-2.5 text-sm leading-relaxed text-ink-2">Welcome back. Your signing keys stay locked until you enter the key passphrase.</p>
        {error ? <Notice tone="warn">{ssoErrorMessage(error) ?? oauthErrorMessage(error)}</Notice> : null}
        <Field label="Email">
          <input className="input" type="email" autoComplete="username webauthn" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
        </Field>
        <Field label="Password">
          <input className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </Field>
        <div className="-mt-1 text-right text-xs">
          <Link to="/forgot-password" className="text-muted underline" data-forgot-link>
            Forgot password?
          </Link>
        </div>
        <ErrorBox error={err} />
        <button className="btn btn-primary w-full justify-center py-2" disabled={busy} data-login-submit>
          {busy ? 'Logging in…' : 'Log in'}
        </button>
        {passkeysSupported() ? (
          <>
            <Or />
            <button type="button" className="btn w-full justify-center" onClick={() => void passkey()} disabled={busy} data-login-passkey>
              Log in with a passkey
            </button>
          </>
        ) : null}
        <OAuthButtons next={safeNext(next, '/')} bare={passkeysSupported()} />
        <SSOButton next={safeNext(next, '/')} />
        <p className="text-center text-xs text-muted">
          No account?{' '}
          <Link to="/signup" className="underline">
            Sign up
          </Link>
        </p>
      </form>
    </div>
  )
}

/** Sign-up in three steps: email → 6-digit code from the mail → name + password. No account exists until the code is right. */
/** Only on the hosted service: someone who runs envfront themselves has terms of their own. */
function LegalNote() {
  if (!isHosted(location.hostname)) return null
  return (
    <p className="text-center text-xs text-muted" data-signup-legal>
      By creating an account you agree to the{' '}
      <a href={TERMS_URL} target="_blank" rel="noreferrer" className="underline">
        terms
      </a>
      . The{' '}
      <a href={PRIVACY_URL} target="_blank" rel="noreferrer" className="underline">
        privacy page
      </a>{' '}
      says what we store.
    </p>
  )
}

export function SignupPage() {
  const { next } = useSearch({ from: '/signup' })
  const after = useAfterAuth()
  const [step, setStep] = useState<SignupStep>({ at: 'email' })
  const [usedCode, setUsedCode] = useState(true)
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [err, setErr] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const [resendAt, setResendAt] = useState(0)
  const [now, setNow] = useState(() => Date.now())
  const wait = resendWait(resendAt, now)
  useEffect(() => {
    if (wait <= 0) return
    const t = setTimeout(() => setNow(Date.now()), 1000)
    return () => clearTimeout(t)
  }, [wait, now])

  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    setErr(null)
    try {
      await fn()
    } catch (e) {
      if (signupErrorStep(e) === 'email') setStep({ at: 'email' })
      setErr(e)
    } finally {
      setBusy(false)
    }
  }
  const sendCode = (addr: string) =>
    run(async () => {
      const r = await api.post<{ code_required: boolean }>('/auth/signup/code', { email: addr })
      setUsedCode(r.code_required)
      if (!r.code_required) {
        setStep({ at: 'details', email: addr, ticket: '' })
        return
      }
      setCode('')
      setResendAt(Date.now() + 60_000)
      setNow(Date.now())
      setStep({ at: 'code', email: addr })
    })
  const checkCode = (addr: string, c: string) =>
    run(async () => {
      const r = await api.post<{ ticket: string; email: string }>('/auth/signup/verify', { email: addr, code: c })
      setStep({ at: 'details', email: r.email, ticket: r.ticket })
    })
  const create = (addr: string, ticket: string) =>
    run(async () => {
      await api.post('/auth/signup', ticket ? { ticket, name, password } : { email: addr, name, password })
      await after(safeNext(next, '/me/key'))
    })
  const restart = () => {
    setErr(null)
    setCode('')
    setStep({ at: 'email' })
  }

  const steps = usedCode ? ['Email', 'Code', 'Account'] : ['Email', 'Account']
  const current = step.at === 'email' ? 0 : step.at === 'code' ? 1 : steps.length - 1
  const taken = err instanceof ApiError && err.code === 'email_taken'
  const message = signupErrorMessage(err)
  const errorView = taken ? (
    <Notice tone="warn">
      <b>{email.trim()}</b> already has an account.{' '}
      <Link to="/login" search={{ next: next ?? undefined }} className="underline">
        Log in
      </Link>{' '}
      or{' '}
      <Link to="/forgot-password" className="underline">
        reset the password
      </Link>
      .
    </Notice>
  ) : message ? (
    <ErrorBox error={new Error(message)} />
  ) : (
    <ErrorBox error={err} />
  )

  return (
    <div className="mx-auto max-w-sm" data-signup-step={step.at}>
      <div className="card p-6">
      <Steps label="Sign-up steps" steps={steps} current={current} />

      {step.at === 'email' ? (
        <>
          <PanelHead title="Create account" as="h1" size="lg" className="mb-1.5" />
          <p className="mb-5 text-sm leading-relaxed text-ink-2">Free for personal projects. End-to-end signing is included on every plan.</p>
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault()
              void sendCode(email.trim())
            }}
            className="space-y-3"
          >
            <Field label="Email" hint="We email you a 6-digit code to confirm the address before the account is created.">
              <input className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
            </Field>
            {errorView}
            <button className="btn btn-primary w-full justify-center py-2" disabled={busy} data-signup-continue>
              {busy ? 'Sending code…' : 'Continue'}
            </button>
            <OAuthButtons next={safeNext(next, '/me/key')} />
            <LegalNote />
            <p className="text-center text-xs text-muted">
              Have an account?{' '}
              <Link to="/login" search={{ next: undefined }} className="underline">
                Log in
              </Link>
            </p>
          </form>
        </>
      ) : step.at === 'code' ? (
        <>
          <PanelHead title="Check your email" as="h1" size="lg" className="mb-1.5" />
          <p className="mb-5 text-sm leading-relaxed text-ink-2">
            We sent a 6-digit code to <b className="text-ink">{step.email}</b>. It expires in 15 minutes.
          </p>
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault()
              if (code.length === 6) void checkCode(step.email, code)
            }}
            className="space-y-3"
          >
            <Field label="Code">
              <input
                className="input mono text-center text-lg! tracking-[0.5em]"
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="000000"
                spellCheck={false}
                autoFocus
                value={code}
                onChange={(e) => {
                  const c = cleanCode(e.target.value)
                  setCode(c)
                  if (c.length === 6 && !busy) void checkCode(step.email, c)
                }}
                aria-describedby="signup-code-help"
                data-signup-code
              />
            </Field>
            {errorView}
            <button className="btn btn-primary w-full justify-center py-2" disabled={busy || code.length !== 6}>
              {busy ? 'Checking…' : 'Verify'}
            </button>
            <div id="signup-code-help" className="flex items-center justify-between text-xs text-muted">
              <button type="button" className="underline disabled:no-underline disabled:opacity-60" disabled={busy || wait > 0} onClick={() => void sendCode(step.email)} data-signup-resend>
                {wait > 0 ? `Send a new code in ${wait}s` : 'Send a new code'}
              </button>
              <button type="button" className="underline" onClick={restart}>
                Use another email
              </button>
            </div>
            <p className="text-xs text-muted">No email? Look in the spam folder; it comes from no-reply@envfront.app.</p>
          </form>
        </>
      ) : (
        <>
          <PanelHead title="Set up your account" as="h1" size="lg" className="mb-1.5" />
          <p className="mb-5 text-sm leading-relaxed text-ink-2">
            {usedCode ? 'Email confirmed: ' : 'Signing up as '}
            <b className="text-ink">{step.email}</b>
            {usedCode ? <span className="text-go"> ✓</span> : null}
          </p>
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault()
              void create(step.email, step.ticket)
            }}
            className="space-y-3"
          >
            <Field label="Name">
              <input className="input" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} required autoFocus />
            </Field>
            {/* lets password managers save the login under the right address */}
            <input type="email" autoComplete="username" value={step.email} readOnly hidden />
            <Field label="Password" hint="This is your login password. You will set a separate key passphrase next; that one never leaves your browser.">
              <input className="input" type="password" autoComplete="new-password" minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} required />
            </Field>
            {errorView}
            <button className="btn btn-primary w-full justify-center py-2" disabled={busy} data-signup-submit>
              {busy ? 'Creating account…' : 'Create account'}
            </button>
            <p className="text-center text-xs text-muted">
              <button type="button" className="underline" onClick={restart}>
                Use another email
              </button>
            </p>
          </form>
        </>
      )}
      </div>
    </div>
  )
}

export function DevicePage() {
  const { code } = useSearch({ from: '/_authed/device' })
  const [userCode, setUserCode] = useState(code ?? '')
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle')
  const [err, setErr] = useState<unknown>(null)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setState('busy')
    setErr(null)
    try {
      await api.post('/auth/device/approve', { user_code: userCode.trim().toUpperCase() })
      setState('done')
    } catch (e) {
      setErr(e)
      setState('idle')
    }
  }
  return (
    <div className="mx-auto max-w-sm pt-4 sm:pt-10">
      <div className="card p-6">
        <PanelHead title="Approve CLI login" as="h1" size="lg" className="mb-4" />
        {state === 'done' ? (
          <Notice tone="ok">Approved. You can return to the terminal.</Notice>
        ) : (
          <form onSubmit={(e) => void submit(e)} className="space-y-3">
            <p className="text-sm leading-relaxed text-ink-2">
              Enter the code shown by <code>envfront login</code>. Approving creates a CLI token for that machine; revoke it any time under CLI tokens.
            </p>
            <Field label="Code">
              <input className="input mono text-center text-lg! tracking-widest uppercase" placeholder="XXXX-XXXX" autoComplete="off" spellCheck={false} autoFocus value={userCode} onChange={(e) => setUserCode(e.target.value)} required />
            </Field>
            <ErrorBox error={err} />
            <button className="btn btn-primary w-full justify-center py-2" disabled={state === 'busy' || !userCode.trim()}>
              {state === 'busy' ? 'Approving…' : 'Approve'}
            </button>
          </form>
        )}
      </div>
    </div>
  )
}

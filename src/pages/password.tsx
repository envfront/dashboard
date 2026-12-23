import { Link, useNavigate, useParams } from '@tanstack/react-router'
import { useEffect, useState, type FormEvent } from 'react'
import { api } from '@/api/client'
import { ErrorBox, Field, Notice, PanelHead } from '@/components/ui'
import { passwordProblem, resetMessage, resetStateFromError, type ResetState } from '@/lib/password'
import { stashToken, takeToken } from '@/lib/tokenStash'

/** /forgot-password — public. Always "sent" on 204: the server never says whether the address exists. */
export function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [state, setState] = useState<'form' | 'busy' | 'sent'>('form')
  const [err, setErr] = useState<unknown>(null)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setState('busy')
    setErr(null)
    try {
      await api.post('/auth/password/forgot', { email: email.trim() })
      setState('sent')
    } catch (e) {
      setErr(e)
      setState('form')
    }
  }
  return (
    <div className="card mx-auto max-w-sm p-6">
      <PanelHead title="Reset password" as="h1" size="lg" className="mb-4" />
      {state === 'sent' ? (
        <div className="space-y-3">
          <Notice tone="ok">
            <span data-forgot-sent>If an account exists for {email.trim()}, a reset link is on its way. It lasts one hour and works once.</span>
          </Notice>
          <p className="text-xs leading-relaxed text-muted">
            Resetting the login password does not touch your key passphrase. If you forgot that one too, use your recovery key on the key page after logging in.
          </p>
          <Link to="/login" search={{ next: undefined }} className="btn w-full justify-center">
            Back to log in
          </Link>
        </div>
      ) : (
        <form onSubmit={(e) => void submit(e)} className="space-y-3" data-forgot-form>
          <p className="text-sm leading-relaxed text-ink-2">Enter the email of your account. We send a link to choose a new login password.</p>
          <Field label="Email">
            <input className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
          </Field>
          <ErrorBox error={err} />
          <button className="btn btn-primary w-full justify-center" disabled={state === 'busy'}>
            {state === 'busy' ? 'Sending…' : 'Send reset link'}
          </button>
          <p className="text-center text-xs text-muted">
            <Link to="/login" search={{ next: undefined }} className="underline">
              Back to log in
            </Link>
          </p>
        </form>
      )}
    </div>
  )
}

/** /reset-password/:token — public. Parks the single-use token in memory and replaces the URL with the tokenless page. */
export function ResetPasswordTokenPage() {
  const { token } = useParams({ from: '/reset-password/$token' })
  const navigate = useNavigate()
  useEffect(() => {
    stashToken('reset', token)
    void navigate({ to: '/reset-password', replace: true })
  }, [token, navigate])
  return null
}

/** /reset-password — the form; the token is sent once, with the new password. A direct visit without a token is "invalid". */
export function ResetPasswordPage() {
  const [token] = useState(() => takeToken('reset'))
  const [pass, setPass] = useState('')
  const [pass2, setPass2] = useState('')
  const [state, setState] = useState<ResetState>(token ? 'form' : 'invalid')
  const [err, setErr] = useState<unknown>(null)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const problem = passwordProblem(pass, pass2)
    if (problem) return setErr(new Error(problem))
    setErr(null)
    setState('busy')
    try {
      await api.post('/auth/password/reset', { token, password: pass })
      setPass('')
      setPass2('')
      setState('ok')
    } catch (e) {
      setState(resetStateFromError(e))
    }
  }
  if (state === 'ok' || state === 'expired' || state === 'invalid' || state === 'error') {
    return (
      <div className="card mx-auto max-w-sm space-y-4 p-6">
        <PanelHead title="Reset password" as="h1" size="lg" />
        <Notice tone={state === 'ok' ? 'ok' : 'warn'}>
          <span data-reset-state={state}>{resetMessage(state)}</span>
        </Notice>
        {state === 'ok' ? (
          <Link to="/login" search={{ next: undefined }} className="btn btn-primary w-full justify-center py-2">
            Log in
          </Link>
        ) : state === 'error' ? (
          <button className="btn w-full justify-center" onClick={() => setState('form')}>
            Try again
          </button>
        ) : (
          <Link to="/forgot-password" className="btn btn-primary w-full justify-center py-2">
            Request a new link
          </Link>
        )}
      </div>
    )
  }
  return (
    <div className="card mx-auto max-w-sm p-6">
      <PanelHead title="Choose a new password" as="h1" size="lg" className="mb-4" />
      <form onSubmit={(e) => void submit(e)} className="space-y-3" data-reset-form>
        <Field label="New password" hint="At least 8 characters. Every other session of your account is logged out.">
          <input className="input" type="password" autoComplete="new-password" minLength={8} value={pass} onChange={(e) => setPass(e.target.value)} required autoFocus />
        </Field>
        <Field label="Confirm new password">
          <input className="input" type="password" autoComplete="new-password" minLength={8} value={pass2} onChange={(e) => setPass2(e.target.value)} required />
        </Field>
        <ErrorBox error={err} />
        <button className="btn btn-primary w-full justify-center" disabled={state === 'busy'}>
          {state === 'busy' ? '…' : 'Set new password'}
        </button>
        <p className="text-xs text-muted">Your key passphrase is a different secret and is not affected.</p>
      </form>
    </div>
  )
}

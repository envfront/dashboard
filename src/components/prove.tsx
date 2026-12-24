// "Is it you?": one form for every way to answer, used by the second step of signing in and by <ReauthHost/>, which
// asks again before a dangerous action.
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, useSyncExternalStore, type FormEvent } from 'react'
import { API_URL, api } from '@/api/client'
import { qk } from '@/api/hooks'
import { proveWithRecoveryKey, type KeyOptions } from '@/crypto/keyProof'
import { oauthStartUrl, providerLabel } from '@/lib/oauth'
import { cleanCode } from '@/lib/signup'
import { cleanRecoveryCode, methodLabel, orderMethods, proofError, reauth, type Method, type Reauth } from '@/lib/security'
import { ssoStartUrl } from '@/lib/sso'
import { getPasskey, passkeysSupported, type RequestOptions } from '@/lib/webauthn'
import { ErrorBox, Field, Modal, Notice, Spinner } from './ui'

type Props = {
  methods: Method[]
  /** /auth/2fa while signing in, /me/reauth afterwards. */
  base: '/auth/2fa' | '/me/reauth'
  ssoOrg?: string
  onDone: () => void | Promise<void>
  /** An error that ends the attempt (the sign-in has expired). Return true when handled. */
  onError?: (e: unknown) => boolean
}

export function Prove({ methods, base, ssoOrg, onDone, onError }: Props) {
  const list = orderMethods(methods, passkeysSupported())
  const [picked, setPicked] = useState<Method | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const method = picked ?? list[0]

  const run = async (fn: () => Promise<unknown>) => {
    if (busy) return
    setBusy(true)
    setErr('')
    try {
      await fn()
      await onDone()
    } catch (e) {
      if (!onError?.(e)) setErr(proofError(e))
    } finally {
      setBusy(false)
    }
  }
  const pick = (m: Method) => {
    setErr('')
    setPicked(m)
  }

  if (!method)
    return (
      <Notice tone="warn">
        {methods.includes('passkey') ? 'Your only second step is a passkey, and this browser cannot use passkeys here. Use a browser on a device that has it.' : 'There is nothing left to confirm with. Write to support.'}
      </Notice>
    )
  return (
    <div className="space-y-4" data-prove={method}>
      <Ask key={method} method={method} base={base} ssoOrg={ssoOrg} busy={busy} err={err} run={run} />
      {list.length > 1 ? (
        <ul className="space-y-1.5 border-t border-rule-soft pt-3 text-[0.8125rem]">
          {list
            .filter((m) => m !== method)
            .map((m) => (
              <li key={m}>
                <button type="button" className="text-ink-2 underline decoration-rule underline-offset-2 hover:text-ink" onClick={() => pick(m)} disabled={busy} data-prove-with={m}>
                  {methodLabel(m)}
                </button>
              </li>
            ))}
        </ul>
      ) : null}
    </div>
  )
}

function Ask({ method, base, ssoOrg, busy, err, run }: { method: Method; base: Props['base']; ssoOrg?: string; busy: boolean; err: string; run: (fn: () => Promise<unknown>) => Promise<void> }) {
  const [value, setValue] = useState('')
  const error = err ? <ErrorBox error={new Error(err)} /> : null
  const send = (v: string) => {
    if (method === 'key') return run(() => answerWithRecoveryKey(base, v))
    return run(() => api.post(`${base}/${method}`, method === 'password' ? { password: v } : { code: v }))
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void send(value)
  }

  switch (method) {
    case 'passkey':
      return (
        <div className="space-y-3">
          <p className="text-sm leading-relaxed text-ink-2">Use the passkey of your envfront account: your fingerprint, face or device PIN, or a security key.</p>
          {error}
          <button
            type="button"
            className="btn btn-primary w-full justify-center py-2"
            autoFocus
            disabled={busy}
            onClick={() => void run(async () => api.post(`${base}/passkey`, { credential: await getPasskey(await api.post<RequestOptions>(`${base}/passkey/options`)) }))}
            data-prove-submit
          >
            {busy ? 'Waiting for the passkey…' : 'Use passkey'}
          </button>
        </div>
      )
    case 'google':
    case 'github':
    case 'sso': {
      const next = window.location.pathname + window.location.search
      const href = method === 'sso' ? ssoStartUrl(API_URL, ssoOrg ?? '', next) : oauthStartUrl(API_URL, method, next)
      return (
        <div className="space-y-3">
          <p className="text-sm leading-relaxed text-ink-2">
            Your account has no password, so you confirm by signing in with {method === 'sso' ? 'your organization' : providerLabel(method)} again. You come back to this page; anything typed here and not saved is lost.
          </p>
          {error}
          <a className="btn btn-primary w-full justify-center py-2" href={href} data-prove-submit>
            {methodLabel(method)}
          </a>
        </div>
      )
    }
    case 'totp':
      return (
        <form onSubmit={submit} className="space-y-3">
          <Field label="Code from your authenticator app">
            <input
              className="input mono text-center text-lg! tracking-[0.5em]"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="000000"
              spellCheck={false}
              autoFocus
              value={value}
              onChange={(e) => {
                const c = cleanCode(e.target.value)
                setValue(c)
                if (c.length === 6 && c !== value && !busy) void send(c)
              }}
              data-prove-input
            />
          </Field>
          {error}
          <button className="btn btn-primary w-full justify-center py-2" disabled={busy || value.length !== 6} data-prove-submit>
            {busy ? 'Checking…' : 'Confirm'}
          </button>
        </form>
      )
    case 'recovery':
      return (
        <form onSubmit={submit} className="space-y-3">
          <Field label="Recovery code" hint="One of the ten codes you saved when you turned on two-factor authentication. Each works once.">
            <input className="input mono" autoComplete="off" autoCapitalize="none" placeholder="xxxx-xxxx-xxxx-xxxx" spellCheck={false} autoFocus value={value} onChange={(e) => setValue(cleanRecoveryCode(e.target.value))} data-prove-input />
          </Field>
          {error}
          <button className="btn btn-primary w-full justify-center py-2" disabled={busy || value.length !== 19} data-prove-submit>
            {busy ? 'Checking…' : 'Confirm'}
          </button>
        </form>
      )
    case 'key':
      return <RecoveryKeyForm busy={busy} err={err} onKey={(v) => void send(v)} />
    case 'password':
      return (
        <form onSubmit={submit} className="space-y-3">
          <Field label="Login password">
            <input className="input" type="password" autoComplete="current-password" autoFocus value={value} onChange={(e) => setValue(e.target.value)} data-prove-input />
          </Field>
          {error}
          <button className="btn btn-primary w-full justify-center py-2" disabled={busy || !value} data-prove-submit>
            {busy ? 'Checking…' : 'Confirm'}
          </button>
        </form>
      )
  }
}

/** Shows the server that this browser holds the recovery key, without sending it. */
export async function answerWithRecoveryKey(base: Props['base'] | '/me/two-factor', recoveryKey: string) {
  const o = await api.post<KeyOptions>(`${base}/key/options`)
  await api.post(`${base}/key`, { answer: await proveWithRecoveryKey(o, recoveryKey) })
}

export function RecoveryKeyForm({ busy, err, onKey }: { busy: boolean; err: string; onKey: (v: string) => void }) {
  const [value, setValue] = useState('')
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        onKey(value)
      }}
      className="space-y-3"
    >
      <Field label="Recovery key of your envfront key" hint="The 32 characters you saved when you set up your key. They stay in this browser: it opens your key with them and answers a question only that key can answer.">
        <input className="input mono" autoComplete="off" autoCapitalize="characters" placeholder="XXXX-XXXX-…" spellCheck={false} autoFocus value={value} onChange={(e) => setValue(e.target.value)} data-prove-input />
      </Field>
      {err ? <ErrorBox error={new Error(err)} /> : null}
      <button className="btn btn-primary w-full justify-center py-2" disabled={busy || !value.trim()} data-prove-submit>
        {busy ? 'Checking…' : 'Confirm'}
      </button>
    </form>
  )
}

/** Mounted once in the Layout, last: the question lies over whatever asked for it. */
export function ReauthHost() {
  const open = useSyncExternalStore(reauth.subscribe, reauth.isOpen, reauth.isOpen)
  return open ? <ReauthModal /> : null
}

function ReauthModal() {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['me', 'reauth'] as const, queryFn: () => api.get<Reauth>('/me/reauth'), staleTime: 0, gcTime: 0 })
  return (
    <Modal title="Confirm it is you" onClose={() => reauth.done(false)}>
      <div className="space-y-3" data-reauth>
        <p className="text-sm leading-relaxed text-ink-2">This action needs a confirmation from the last 15 minutes.</p>
        {q.isLoading ? <Spinner /> : null}
        <ErrorBox error={q.error} />
        {q.data ? (
          <Prove
            methods={q.data.methods}
            base="/me/reauth"
            ssoOrg={q.data.sso_org}
            onDone={() => {
              reauth.done(true)
              void qc.invalidateQueries({ queryKey: qk.security })
            }}
          />
        ) : null}
      </div>
    </Modal>
  )
}

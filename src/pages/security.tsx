import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useRouteContext, useRouter } from '@tanstack/react-router'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { encode } from 'uqr'
import { api } from '@/api/client'
import { fetchMe, qk, useApiMutation } from '@/api/hooks'
import { confirmThen } from '@/components/confirm'
import { CopyText } from '@/components/copy'
import { RecoveryKeyForm, answerWithRecoveryKey } from '@/components/prove'
import { toast } from '@/components/toast'
import { Badge, Code, ErrorBox, Field, Modal, Notice, PanelHead, Spinner, fmtDate, plural } from '@/components/ui'
import { relTime } from '@/lib/audit'
import { proofError, reauth, type Passkey, type Security } from '@/lib/security'
import { cleanCode, resendWait } from '@/lib/signup'
import { createPasskey, passkeysSupported, type CreationOptions } from '@/lib/webauthn'

type Kind = 'passkey' | 'totp'

/** /me/security: what it takes to sign in to this account. */
export function MeSecurityPage() {
  const { me } = useRouteContext({ from: '/_authed' })
  const q = useQuery({ queryKey: qk.security, queryFn: () => api.get<Security>('/me/security'), staleTime: 0 })
  const refresh = useRefresh()
  const [adding, setAdding] = useState<Kind | null>(null)
  const [codes, setCodes] = useState<string[] | null>(null)
  const off = useApiMutation(() => api.del('/me/two-factor'))
  const renew = useApiMutation(() => api.post<{ recovery_codes: string[] }>('/me/recovery-codes'))
  if (!me) return null
  if (q.isLoading) return <Spinner />
  if (q.error || !q.data) return <ErrorBox error={q.error} />
  const s = q.data
  const mine = s.passkeys.filter((k) => k.realm === '')
  const console_ = s.passkeys.filter((k) => k.realm === 'console')
  const canPasskey = s.passkeys_available && passkeysSupported()
  return (
    <div className="grid items-start gap-x-8 gap-y-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]" data-security={s.two_factor ? 'on' : 'off'}>
      <div className="min-w-0 space-y-4">
        <section className="card text-sm">
          <PanelHead title="Two-factor authentication" as="h1" aside={s.two_factor ? <Badge tone="green">On</Badge> : <Badge>Off</Badge>} />
          {s.two_factor ? (
            <p className="mt-2 leading-relaxed text-ink-2">
              {s.enabled_at ? <>Since {new Date(s.enabled_at).toLocaleDateString()}. </> : null}After your password, logging in takes a second step; a passkey does both at once.
            </p>
          ) : (
            <>
              <p className="mt-2 leading-relaxed text-ink-2">
                {me.user.has_password === false ? 'Whoever gets into your linked login gets into this account.' : 'Whoever learns your password gets into this account.'} They could not sign a release without your key passphrase, but they could delete
                projects and create tokens. Add a passkey or an authenticator app to stop them.
              </p>
              <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-rule-soft pt-4">
                <button type="button" className={`btn ${canPasskey ? '' : 'btn-primary'}`} onClick={() => setAdding('totp')} data-add-totp>
                  Set up an authenticator app
                </button>
                {canPasskey ? (
                  <button type="button" className="btn btn-primary" onClick={() => setAdding('passkey')} data-add-passkey>
                    Add a passkey
                  </button>
                ) : null}
              </div>
            </>
          )}
        </section>

        {s.two_factor ? (
          <>
            <section className="card text-sm">
              <PanelHead
                title="Passkeys"
                count={mine.length || null}
                aside={
                  canPasskey ? (
                    <button type="button" className="btn btn-sm" onClick={() => setAdding('passkey')} data-add-passkey>
                      Add a passkey
                    </button>
                  ) : null
                }
              />
              {mine.length ? (
                <ul className="mt-2 divide-y divide-rule-soft">
                  {mine.map((k) => (
                    <PasskeyRow key={k.id} k={k} last={mine.length === 1 && !s.totp} onChanged={refresh} />
                  ))}
                </ul>
              ) : (
                <p className="mt-2 leading-relaxed text-muted">None. A passkey is a fingerprint, face or device PIN instead of a code, and it only answers on the real envfront address, so a fake login page gets nothing.</p>
              )}
            </section>

            <section className="card text-sm">
              <PanelHead
                title="Authenticator app"
                aside={
                  <>
                    <button type="button" className="btn btn-sm" onClick={() => setAdding('totp')} data-add-totp>
                      {s.totp ? 'Move to another app' : 'Set up'}
                    </button>
                    {s.totp ? <RemoveTOTP last={mine.length === 0} onChanged={refresh} /> : null}
                  </>
                }
              />
              <p className="mt-2 leading-relaxed text-muted">{s.totp ? <>Set up on {fmtDate(s.totp.created_at)}.</> : 'Not set up. Six-digit codes from an app such as 1Password, Google Authenticator or Aegis.'}</p>
            </section>

            <section className="card text-sm">
              <PanelHead
                title="Recovery codes"
                aside={
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={renew.isPending}
                    onClick={() =>
                      confirmThen({ title: 'Make new recovery codes?', body: 'The codes you saved before stop working.', confirmLabel: 'Make new codes' }, () =>
                        renew.mutate(undefined, {
                          onSuccess: (r) => {
                            setCodes(r.recovery_codes)
                            void refresh()
                          },
                        }),
                      )
                    }
                    data-new-codes
                  >
                    New codes
                  </button>
                }
              />
              <p className="mt-2 leading-relaxed text-muted" data-codes-left={s.recovery_codes?.left ?? 0}>
                {s.recovery_codes?.left ? (
                  <>
                    {plural(s.recovery_codes.left, 'code')} left. Each one works once, when you have neither your passkey nor your app.
                    {s.recovery_codes.left <= 3 ? <span className="text-warn"> Make new ones before they run out.</span> : null}
                  </>
                ) : (
                  <span className="text-warn">None left. Make new ones now: without them, a lost device means a lost account.</span>
                )}
              </p>
              <ErrorBox error={renew.error} />
            </section>

            {s.recovery_key.available ? <RecoveryKeyCard accepted={s.recovery_key.accepted} onChanged={refresh} /> : null}

            <section className="card flex flex-wrap items-center justify-between gap-3 text-sm">
              <span className="min-w-0 text-ink-2">Turning it off removes your passkeys, the app and the recovery codes.</span>
              <button
                type="button"
                className="btn btn-sm btn-danger"
                disabled={off.isPending}
                onClick={() =>
                  confirmThen(
                    { title: 'Turn off two-factor authentication?', body: 'Your passkeys, the authenticator app and the recovery codes are removed. Organizations that require two-factor authentication close to you.', confirmLabel: 'Turn off', danger: true },
                    () => off.mutate(undefined, { onSuccess: () => void refresh('Two-factor authentication is off') }),
                  )
                }
                data-2fa-off
              >
                {off.isPending ? 'Turning off…' : 'Turn off'}
              </button>
              <ErrorBox error={off.error} />
            </section>
          </>
        ) : null}

        {console_.length ? (
          <section className="card text-sm">
            <PanelHead title="Operator console" count={console_.length} />
            <p className="mt-2 leading-relaxed text-muted">{console_.map((k) => k.name).join(', ')}. These open the operator console and nothing here; add and remove them at the console.</p>
          </section>
        ) : null}
      </div>

      <Notice>
        <p>
          <b>If you lose every device</b>, a recovery code gets you in{s.recovery_key.accepted ? ', and so does the recovery key of your envfront key' : ''}. Support does not turn this off on request: someone pretending to be you would ask for exactly that.
        </p>
        <p className="mt-2">The CLI and CI tokens keep working as they are. A new CLI login is approved here, after your second step.</p>
      </Notice>

      {adding ? (
        <AddFactor
          kind={adding}
          first={!s.two_factor}
          mail={s.reauth.mail_needed}
          email={me.user.email}
          fresh={!!s.reauth.fresh_until}
          onClose={() => setAdding(null)}
          onAdded={(c) => {
            setAdding(null)
            if (c?.length) setCodes(c)
            void refresh(c?.length ? undefined : adding === 'passkey' ? 'Passkey added' : 'Authenticator app set up')
          }}
        />
      ) : null}
      {codes ? <SaveCodes codes={codes} email={me.user.email} onClose={() => setCodes(null)} /> : null}
    </div>
  )
}

function useRefresh() {
  const qc = useQueryClient()
  const router = useRouter()
  return async (say?: string) => {
    if (say) toast(say)
    await Promise.all([qc.invalidateQueries({ queryKey: qk.security }), qc.fetchQuery({ queryKey: qk.me, queryFn: fetchMe, staleTime: 0 }).catch(() => null)])
    // an org that was closed for want of a second factor may be open now
    void qc.invalidateQueries({ queryKey: qk.orgs })
    await router.invalidate()
  }
}

function PasskeyRow({ k, last, onChanged }: { k: Passkey; last: boolean; onChanged: (say?: string) => Promise<void> }) {
  const [name, setName] = useState<string | null>(null)
  const rename = useApiMutation((v: string) => api.patch(`/me/passkeys/${k.id}`, { name: v }))
  const remove = useApiMutation(() => api.del(`/me/passkeys/${k.id}`))
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3" data-passkey={k.id}>
      {name === null ? (
        <span className="min-w-0">
          <span className="block font-medium break-words">{k.name}</span>
          <span className="block text-xs text-muted">
            {k.synced ? 'Synced by its password manager' : 'On one device only'} · added {new Date(k.created_at).toLocaleDateString()} · {k.last_used_at ? <>used {relTime(k.last_used_at)}</> : 'never used'}
          </span>
        </span>
      ) : (
        <form
          className="flex min-w-0 flex-1 gap-2"
          onSubmit={(e: FormEvent) => {
            e.preventDefault()
            rename.mutate(name.trim(), {
              onSuccess: () => {
                setName(null)
                void onChanged()
              },
            })
          }}
        >
          <input className="input max-w-64" aria-label="Passkey name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required autoFocus onKeyDown={(e) => e.key === 'Escape' && setName(null)} data-passkey-name />
          <button className="btn btn-sm" disabled={rename.isPending || !name.trim()}>
            Save
          </button>
        </form>
      )}
      {name === null ? (
        <span className="flex gap-1">
          <button type="button" className="btn btn-sm btn-quiet" onClick={() => setName(k.name)} data-passkey-rename>
            Rename
          </button>
          <button
            type="button"
            className="btn btn-sm btn-quiet btn-danger"
            disabled={remove.isPending}
            onClick={() =>
              confirmThen({ title: `Remove ${k.name}?`, body: last ? LAST_FACTOR : 'It no longer signs you in. Your password manager may still show it; delete it there too.', confirmLabel: 'Remove', danger: true }, () =>
                remove.mutate(undefined, { onSuccess: () => void onChanged(last ? 'Two-factor authentication is off' : 'Passkey removed') }),
              )
            }
            data-passkey-remove
          >
            Remove
          </button>
        </span>
      ) : null}
      <ErrorBox error={rename.error ?? remove.error} />
    </li>
  )
}

/** The recovery key opens the envfront key. It opens the account too, but only when its owner says so and shows that they have it. */
function RecoveryKeyCard({ accepted, onChanged }: { accepted: boolean; onChanged: (say?: string) => Promise<void> }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const drop = useApiMutation(() => api.del('/me/two-factor/key'))
  const accept = async (key: string) => {
    setBusy(true)
    setErr('')
    try {
      await answerWithRecoveryKey('/me/two-factor', key)
      setOpen(false)
      await onChanged('Recovery key accepted as a second step')
    } catch (e) {
      setErr(proofError(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="card text-sm" data-recovery-key={accepted ? 'accepted' : 'unused'}>
      <PanelHead
        title="Recovery key"
        aside={
          accepted ? (
            <button
              type="button"
              className="btn btn-sm btn-quiet btn-danger"
              disabled={drop.isPending}
              onClick={() =>
                confirmThen({ title: 'Stop accepting the recovery key?', body: 'It no longer gets you into your account. It still opens your envfront key.', confirmLabel: 'Stop accepting', danger: true }, () =>
                  drop.mutate(undefined, { onSuccess: () => void onChanged('Recovery key no longer accepted') }),
                )
              }
              data-recovery-key-drop
            >
              Stop accepting
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                setErr('')
                setOpen(true)
              }}
              data-recovery-key-accept
            >
              Accept it here
            </button>
          )
        }
      />
      <p className="mt-2 leading-relaxed text-muted">
        {accepted ? (
          'The recovery key of your envfront key works as a second step when you have nothing else.'
        ) : (
          <>
            The recovery key of{' '}
            <Link to="/me/key" className="underline">
              your envfront key
            </Link>{' '}
            opens the key, not this account. If you accept it here, it also works as a second step.
          </>
        )}
      </p>
      <ErrorBox error={drop.error} />
      {open ? (
        <Modal title="Accept your recovery key" onClose={() => setOpen(false)}>
          <RecoveryKeyForm busy={busy} err={err} onKey={(v) => void accept(v)} />
        </Modal>
      ) : null}
    </section>
  )
}

const LAST_FACTOR = 'It is your only second step, so this turns two-factor authentication off and removes your recovery codes.'

function RemoveTOTP({ last, onChanged }: { last: boolean; onChanged: (say?: string) => Promise<void> }) {
  const remove = useApiMutation(() => api.del('/me/totp'))
  return (
    <>
      <button
        type="button"
        className="btn btn-sm btn-quiet btn-danger"
        disabled={remove.isPending}
        onClick={() =>
          confirmThen({ title: 'Remove the authenticator app?', body: last ? LAST_FACTOR : 'Its codes stop working.', confirmLabel: 'Remove', danger: true }, () =>
            remove.mutate(undefined, { onSuccess: () => void onChanged(last ? 'Two-factor authentication is off' : 'Authenticator app removed') }),
          )
        }
        data-totp-remove
      >
        Remove
      </button>
      <ErrorBox error={remove.error} />
    </>
  )
}

/** Adding a factor: who you are (if that was a while ago), a mailed code (the first time), then the factor itself. */
function AddFactor({ kind, first, mail, email, fresh, onClose, onAdded }: { kind: Kind; first: boolean; mail: boolean; email: string; fresh: boolean; onClose: () => void; onAdded: (codes?: string[]) => void }) {
  const [ready, setReady] = useState(fresh)
  const [mailed, setMailed] = useState(!mail)
  const close = useRef(onClose)
  close.current = onClose
  const asked = useRef(false)
  useEffect(() => {
    if (ready || asked.current) return
    asked.current = true
    void reauth.ask().then((ok) => (ok ? setReady(true) : close.current()))
  }, [ready])
  if (!ready) return null
  return (
    <Modal title={kind === 'passkey' ? 'Add a passkey' : 'Set up an authenticator app'} onClose={onClose}>
      {!mailed ? <MailCode email={email} onDone={() => setMailed(true)} /> : kind === 'passkey' ? <NewPasskey onAdded={onAdded} /> : <NewTOTP onAdded={onAdded} />}
      {first && mailed ? <p className="mt-4 border-t border-rule-soft pt-3 text-xs leading-relaxed text-muted">Next you get ten recovery codes. Your other browsers are logged out.</p> : null}
    </Modal>
  )
}

/** Without this, a stolen password would be enough to lock the owner out for good. */
function MailCode({ email, onDone }: { email: string; onDone: () => void }) {
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [resendAt, setResendAt] = useState(0)
  const [now, setNow] = useState(() => Date.now())
  const wait = resendWait(resendAt, now)
  useEffect(() => {
    if (wait <= 0) return
    const t = setTimeout(() => setNow(Date.now()), 1000)
    return () => clearTimeout(t)
  }, [wait, now])
  const send = async () => {
    setErr('')
    setResendAt(Date.now() + 60_000)
    setNow(Date.now())
    try {
      await api.post('/me/reauth/mail')
    } catch (e) {
      setErr(proofError(e))
    }
  }
  const sent = useRef(false)
  useEffect(() => {
    if (sent.current) return
    sent.current = true
    void send()
  })
  const check = async (c: string) => {
    setBusy(true)
    setErr('')
    try {
      await api.post('/me/reauth/mail/confirm', { code: c })
      onDone()
    } catch (e) {
      setErr(proofError(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault()
        void check(code)
      }}
      data-mail-code
    >
      <p className="text-sm leading-relaxed text-ink-2">
        We sent a 6-digit code to <b className="text-ink">{email}</b>. It makes sure that nobody who only has your password can put their own device on your account.
      </p>
      <Field label="Code from the email">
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
            if (c.length === 6 && c !== code && !busy) void check(c)
          }}
          data-mail-code-input
        />
      </Field>
      {err ? <ErrorBox error={new Error(err)} /> : null}
      <button className="btn btn-primary w-full justify-center" disabled={busy || code.length !== 6}>
        {busy ? 'Checking…' : 'Continue'}
      </button>
      <button type="button" className="text-xs text-muted underline disabled:no-underline disabled:opacity-60" disabled={busy || wait > 0} onClick={() => void send()}>
        {wait > 0 ? `Send a new code in ${wait}s` : 'Send a new code'}
      </button>
    </form>
  )
}

function NewPasskey({ onAdded }: { onAdded: (codes?: string[]) => void }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const create = async () => {
    setBusy(true)
    setErr('')
    try {
      const credential = await createPasskey(await api.post<CreationOptions>('/me/passkeys/options'))
      const r = await api.post<{ recovery_codes?: string[] }>('/me/passkeys', { credential })
      onAdded(r.recovery_codes)
    } catch (e) {
      setErr(proofError(e))
      setBusy(false)
    }
  }
  return (
    <div className="space-y-3" data-new-passkey>
      <p className="text-sm leading-relaxed text-ink-2">Your browser asks where to keep it: a password manager that syncs to your other devices, this computer, your phone, or a security key.</p>
      {err ? <ErrorBox error={new Error(err)} /> : null}
      <button type="button" className="btn btn-primary w-full justify-center" onClick={() => void create()} disabled={busy} autoFocus data-create-passkey>
        {busy ? 'Waiting for the browser…' : 'Create passkey'}
      </button>
    </div>
  )
}

function NewTOTP({ onAdded }: { onAdded: (codes?: string[]) => void }) {
  const setup = useQuery({ queryKey: ['me', 'totp', 'setup'] as const, queryFn: () => api.post<{ secret: string; url: string }>('/me/totp'), staleTime: Infinity, gcTime: 0, retry: false })
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const check = async (c: string) => {
    setBusy(true)
    setErr('')
    try {
      onAdded((await api.post<{ recovery_codes: string[] | null }>('/me/totp/confirm', { code: c })).recovery_codes ?? undefined)
    } catch (e) {
      setErr(proofError(e))
      setBusy(false)
    }
  }
  if (setup.isLoading) return <Spinner />
  if (!setup.data) return <ErrorBox error={setup.error} />
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault()
        void check(code)
      }}
      data-new-totp
    >
      <p className="text-sm leading-relaxed text-ink-2">Scan this with your authenticator app, then enter the code it shows.</p>
      <QR text={setup.data.url} />
      <p className="text-center text-xs text-muted">
        On this device?{' '}
        <a href={setup.data.url} className="underline">
          Open the app
        </a>{' '}
        or enter the key by hand:
        <CopyText value={setup.data.secret} max={40} className="mt-1 justify-center" data-totp-secret />
      </p>
      <Field label="Code from the app">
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
            if (c.length === 6 && c !== code && !busy) void check(c)
          }}
          data-totp-code
        />
      </Field>
      {err ? <ErrorBox error={new Error(err)} /> : null}
      <button className="btn btn-primary w-full justify-center" disabled={busy || code.length !== 6}>
        {busy ? 'Checking…' : 'Confirm'}
      </button>
    </form>
  )
}

/** Black on white whatever the theme: some scanners fail on inverted codes. */
function QR({ text }: { text: string }) {
  const { data, size } = encode(text, { ecc: 'M', border: 2 })
  let d = ''
  data.forEach((row, y) => row.forEach((on, x) => on && (d += `M${x} ${y}h1v1h-1z`)))
  return (
    <svg viewBox={`0 0 ${size} ${size}`} className="mx-auto h-44 w-44 rounded-lg border border-rule" role="img" aria-label="QR code for the authenticator app" shapeRendering="crispEdges" data-qr>
      <rect width={size} height={size} fill="#fff" />
      <path d={d} fill="#000" />
    </svg>
  )
}

/** Shown once: the server keeps only hashes. */
function SaveCodes({ codes, email, onClose }: { codes: string[]; email: string; onClose: () => void }) {
  const [saved, setSaved] = useState(false)
  const text = codes.join('\n')
  const file = `envfront recovery codes for ${email}\nMade ${new Date().toISOString().slice(0, 10)}. Each code works once.\n\n${text}\n`
  const guarded = () => {
    if (saved) onClose()
    else confirmThen({ title: 'Close without saving the codes?', body: 'They are not shown again. You can make new ones on this page.', confirmLabel: 'Close anyway', danger: true }, onClose)
  }
  return (
    <Modal title="Save your recovery codes" onClose={guarded}>
      <div className="space-y-3" data-recovery-codes>
        <p className="text-sm leading-relaxed text-ink-2">If you lose your devices, one of these gets you in. Keep them where you keep important papers or in a password manager. They are shown this once.</p>
        <Code text={text} />
        <Row>
          <a className="btn btn-sm" href={`data:text/plain;charset=utf-8,${encodeURIComponent(file)}`} download="envfront-recovery-codes.txt" data-codes-download>
            Download as a text file
          </a>
        </Row>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} data-codes-saved /> I saved these codes.
        </label>
        <button type="button" className="btn btn-primary w-full justify-center" disabled={!saved} onClick={onClose} data-codes-done>
          Done
        </button>
      </div>
    </Modal>
  )
}

const Row = ({ children }: { children: ReactNode }) => <div className="flex justify-end">{children}</div>

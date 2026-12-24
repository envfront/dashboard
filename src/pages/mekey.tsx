import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useRouteContext, useRouter } from '@tanstack/react-router'
import { useState, type FormEvent } from 'react'
import type { KeyResetImpact, KeyResetProject, KeyResetResult, UserKey } from '@/api/types'
import { ApiError, api } from '@/api/client'
import { fetchUserKey, fetchUserKeyInfo, fetchMe, qk } from '@/api/hooks'
import { RESET_PHRASE, impactLine, phraseOK, splitImpact } from '@/lib/keyReset'
import { confirmFirst } from '@/lib/security'
import { encryptUserKey, formatRecoveryKey, generateX25519, newRecoveryKey } from '@/crypto/keys'
import { recoverUserKey, reencryptUserKey } from '@/crypto/rekey'
import { keystore } from '@/crypto/keystore'
import { useKeystore } from '@/crypto/useKeystore'
import { Badge, Code, ErrorBox, Field, Modal, Mono, Notice, Skeleton, Spinner, Facts, Fact, PanelHead, Steps } from '@/components/ui'
import { CopyText } from '@/components/copy'
import { UnlockModal } from '@/components/Layout'

export function MeKeyPage() {
  const { me } = useRouteContext({ from: '/_authed' })
  if (!me) return null
  return me.user.has_user_key ? <KeyStatus /> : <KeySetup />
}

/** The recovery key: the same <pre> and Copy button as everywhere (Code), larger, wrapping at its dashes instead of scrolling out of sight. */
function RecoveryKey({ value }: { value: string }) {
  return (
    <div className="[&_.code-copy]:top-auto [&_.code-copy]:right-2 [&_.code-copy]:bottom-2 [&_pre]:px-3 [&_pre]:pt-4 [&_pre]:pb-11 [&_pre]:text-center [&_pre]:text-[0.9375rem] [&_pre]:break-words [&_pre]:whitespace-pre-wrap">
      <Code text={value} />
    </div>
  )
}

function KeyStatus() {
  const ks = useKeystore()
  const blob = useQuery({ queryKey: qk.userKey, queryFn: fetchUserKeyInfo })
  const [open, setOpen] = useState(false)
  // both forms need the encrypted key itself, which the server gives only after a recent confirmation
  const [form, setForm] = useState<{ kind: 'change' | 'recover'; blob: UserKey } | null>(null)
  const [err, setErr] = useState<unknown>(null)
  const openForm = async (kind: 'change' | 'recover') => {
    setErr(null)
    try {
      setForm({ kind, blob: await fetchUserKey() })
    } catch (e) {
      if (!(e instanceof ApiError && e.code === 'reauth_cancelled')) setErr(e)
    }
  }
  const [reset, setReset] = useState(false)
  return (
    <div className="grid items-start gap-x-8 gap-y-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      {(blob.error ?? err) ? (
        <div className="lg:col-span-2">
          <ErrorBox error={blob.error ?? err} />
        </div>
      ) : null}
      <div className="card min-w-0 text-sm">
        <PanelHead title="Your key" as="h1" />
        <Facts className="mt-3 max-sm:grid-cols-1 max-sm:gap-y-0 max-sm:[&>dd]:mb-2.5">
          <Fact k="Status" data-key-status={ks.unlocked ? 'unlocked' : 'locked'}>
            {ks.unlocked ? <Badge tone="green">Unlocked (in memory)</Badge> : <Badge>Locked</Badge>}
          </Fact>
          <Fact k="Public key (X25519)">{blob.isLoading ? <Skeleton className="h-4 w-64 max-w-full" /> : blob.data?.pub ? <CopyText value={blob.data.pub} max={44} /> : '—'}</Fact>
          <Fact k="Key derivation">{blob.isLoading ? <Skeleton className="h-4 w-48" /> : <Mono>{blob.data ? `argon2id m=${blob.data.kdf.m}KiB t=${blob.data.kdf.t} p=${blob.data.kdf.p}` : '—'}</Mono>}</Fact>
          <Fact k="Recovery copy">
            {blob.isLoading ? (
              <Skeleton className="h-4 w-16" />
            ) : blob.data?.has_recovery ? (
              <Badge tone="green" title="A copy encrypted with your recovery key is stored">Present</Badge>
            ) : (
              <Badge tone="amber" title="No recovery copy: a forgotten passphrase cannot be reset">Missing</Badge>
            )}
          </Fact>
        </Facts>
        <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-rule-soft pt-4">
          {blob.data?.has_recovery ? (
            <button className="btn" onClick={() => void openForm('recover')} data-recover-passphrase>
              Forgot passphrase? Use recovery key
            </button>
          ) : null}
          <button className="btn" onClick={() => void openForm('change')} data-change-passphrase>
            Change passphrase
          </button>
          {ks.unlocked ? (
            <button className="btn" onClick={() => keystore.lock('manual')}>
              Lock
            </button>
          ) : (
            <button className="btn btn-primary" onClick={() => setOpen(true)}>
              Unlock
            </button>
          )}
        </div>
      </div>
      <div className="min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1">
        <Notice>
          The server stores only this encrypted blob. Your passphrase and the decrypted key exist only in this tab's memory and are wiped on lock, idle (15 min) or tab close.
          Changing the passphrase re-encrypts the same keypair locally, so your project grants keep working.
        </Notice>
      </div>
      <div className="card min-w-0 space-y-2 text-sm">
        <h2 className="panel-title">Lost both the passphrase and the recovery key?</h2>
        <p className="leading-relaxed text-ink-2">
          Then this key cannot be decrypted by anyone, including us. The only way forward is a <b>new</b> user key: every grant made for the old key is deleted, a teammate re-grants you on each project, and a project
          where you were the only signer needs a key rotation.
        </p>
        <div className="flex justify-end">
          <button className="btn btn-danger" onClick={() => setReset(true)} data-reset-userkey>
            Reset user key…
          </button>
        </div>
      </div>
      {open ? <UnlockModal onClose={() => setOpen(false)} /> : null}
      {form?.kind === 'change' ? <ChangePassphrase blob={form.blob} onClose={() => setForm(null)} /> : null}
      {form?.kind === 'recover' ? <RecoverPassphrase blob={form.blob} onClose={() => setForm(null)} /> : null}
      {reset ? <ResetUserKey onClose={() => setReset(false)} /> : null}
    </div>
  )
}

/** Lost passphrase AND recovery key: show the impact (GET), confirm by phrase, new passphrase, new recovery key, then POST a freshly generated keypair. */
function ResetUserKey({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient()
  const impact = useQuery({ queryKey: ['me', 'user-key', 'reset-impact'] as const, queryFn: () => api.get<KeyResetImpact>('/me/user-key/reset'), staleTime: 0 })
  const [phrase, setPhrase] = useState('')
  const [pass, setPass] = useState('')
  const [pass2, setPass2] = useState('')
  const [recovery] = useState(() => newRecoveryKey())
  const [saved, setSaved] = useState(false)
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<unknown>(null)
  const [result, setResult] = useState<KeyResetResult | null>(null)
  const next = (e: FormEvent) => {
    e.preventDefault()
    if (pass.length < 10) return setErr(new Error('Passphrase must be at least 10 characters'))
    if (pass !== pass2) return setErr(new Error('Passphrases do not match'))
    setErr(null)
    setStep(3)
  }
  const finish = async () => {
    setBusy(true)
    setErr(null)
    try {
      const { priv, pub } = generateX25519()
      const fresh = await encryptUserKey(priv, pub, pass, recovery)
      const res = await api.post<KeyResetResult>('/me/user-key/reset', { user_key: fresh, confirm: true })
      keystore.lock('reset')
      keystore.unlockWith(priv)
      setPass('')
      setPass2('')
      setResult(res)
      await qc.invalidateQueries({ queryKey: qk.userKey })
      await qc.fetchQuery({ queryKey: qk.me, queryFn: fetchMe, staleTime: 0 }).catch(() => null)
      setStep(4)
    } catch (e) {
      setErr(e)
    } finally {
      setBusy(false)
    }
  }
  const list = (items: KeyResetProject[]) => (
    <ul className="divide-y divide-rule-soft text-sm">
      {items.map((p) => (
        <li key={p.project_id} className="flex flex-wrap items-center justify-between gap-2 py-1.5" data-reset-project={p.project_id} data-needs-rotation={p.needs_rotation}>
          <span>
            <b>{p.name}</b> <Mono className="text-muted">{p.project_id}</Mono>
            <span className="block text-xs text-muted">{impactLine(p)}</span>
          </span>
          {step === 4 ? (
            <Link to={p.needs_rotation ? '/p/$pid/keys' : '/p/$pid/grants'} params={{ pid: p.project_id }} className="btn btn-sm" onClick={onClose}>
              {p.needs_rotation ? 'Rotate key' : 'Signers'}
            </Link>
          ) : null}
        </li>
      ))}
    </ul>
  )
  const projects = step === 4 ? (result?.projects ?? []) : (impact.data?.projects ?? [])
  const { regrant, rotate } = splitImpact(projects)
  return (
    <Modal title="Reset user key" onClose={onClose}>
      {step === 1 ? (
        <div className="space-y-3" data-reset-step="1">
          {impact.isLoading ? <Spinner /> : null}
          <ErrorBox error={impact.error ?? err} />
          {impact.data ? (
            <>
              <Notice tone="warn">
                This creates a <b>new</b> keypair and deletes {impact.data.grants === 0 ? 'your grants (you have none)' : `your ${impact.data.grants} grant${impact.data.grants === 1 ? '' : 's'}`}. The old key stays
                unrecoverable. Project signing keys and published releases are not touched.
              </Notice>
              {rotate.length ? (
                <div>
                  <h3 className="mb-1 text-[0.8125rem] text-no">Needs a key rotation ({rotate.length})</h3>
                  {list(rotate)}
                </div>
              ) : null}
              {regrant.length ? (
                <div>
                  <h3 className="mb-1 text-[0.8125rem]">Ask a signer to re-grant you ({regrant.length})</h3>
                  {list(regrant)}
                </div>
              ) : null}
              {projects.length === 0 ? <p className="text-sm text-muted">You hold no grants, so nothing else is affected.</p> : null}
              <Field label={`Type "${RESET_PHRASE}" to continue`}>
                <input className="input mono" value={phrase} onChange={(e) => setPhrase(e.target.value)} autoComplete="off" data-reset-phrase />
              </Field>
            </>
          ) : null}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button className="btn btn-danger" disabled={!impact.data || !phraseOK(phrase)} onClick={() => confirmFirst().then((ok) => ok && setStep(2), setErr)} data-reset-continue>
              Continue
            </button>
          </div>
        </div>
      ) : step === 2 ? (
        <form onSubmit={next} className="space-y-3" data-reset-step="2">
          <p className="text-sm text-ink-2">Choose the passphrase for the new key. It is derived in this tab and never sent to the server.</p>
          <Field label="New passphrase" hint="Minimum 10 characters.">
            <input className="input" type="password" autoComplete="new-password" value={pass} onChange={(e) => setPass(e.target.value)} required autoFocus />
          </Field>
          <Field label="Confirm passphrase">
            <input className="input" type="password" autoComplete="new-password" value={pass2} onChange={(e) => setPass2(e.target.value)} required />
          </Field>
          <ErrorBox error={err} />
          <div className="flex justify-between">
            <button type="button" className="btn" onClick={() => setStep(1)}>
              Back
            </button>
            <button className="btn btn-primary">Continue</button>
          </div>
        </form>
      ) : step === 3 ? (
        <div className="space-y-3" data-reset-step="3">
          <p className="text-sm">
            The <b>recovery key</b> of the new user key. Shown once. Store it in a password manager this time.
          </p>
          <RecoveryKey value={formatRecoveryKey(recovery)} />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} /> I stored the recovery key somewhere safe.
          </label>
          <ErrorBox error={err} />
          <div className="flex justify-between gap-2">
            <button className="btn" onClick={() => setStep(2)} disabled={busy}>
              Back
            </button>
            <button className="btn btn-danger" disabled={!saved || busy} onClick={() => void finish()} data-reset-confirm>
              {busy ? 'Resetting…' : 'Delete grants and reset key'}
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3" data-reset-step="4">
          <Notice tone="ok">
            New user key created and unlocked in this tab. {result?.grants_removed ?? 0} grant{result?.grants_removed === 1 ? '' : 's'} removed.
          </Notice>
          {rotate.length ? (
            <div>
              <h3 className="mb-1 text-[0.8125rem] text-no">Rotate now ({rotate.length})</h3>
              {list(rotate)}
            </div>
          ) : null}
          {regrant.length ? (
            <div>
              <h3 className="mb-1 text-[0.8125rem]">Ask a signer ({regrant.length})</h3>
              {list(regrant)}
            </div>
          ) : null}
          <div className="flex justify-end">
            <button className="btn btn-primary" onClick={onClose}>
              Done
            </button>
          </div>
        </div>
      )}
    </Modal>
  )
}

function KeySetup() {
  const qc = useQueryClient()
  const router = useRouter()
  const [step, setStep] = useState<1 | 2>(1)
  const [pass, setPass] = useState('')
  const [pass2, setPass2] = useState('')
  const [recovery] = useState(() => newRecoveryKey())
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<unknown>(null)

  const next = (e: FormEvent) => {
    e.preventDefault()
    if (pass.length < 10) return setErr(new Error('Passphrase must be at least 10 characters'))
    if (pass !== pass2) return setErr(new Error('Passphrases do not match'))
    setErr(null)
    confirmFirst().then((ok) => ok && setStep(2), setErr)
  }

  const finish = async () => {
    setBusy(true)
    setErr(null)
    try {
      const { priv, pub } = generateX25519()
      const blob = await encryptUserKey(priv, pub, pass, recovery)
      await api.put('/me/user-key', blob)
      keystore.unlockWith(priv)
      setPass('')
      setPass2('')
      await qc.fetchQuery({ queryKey: qk.me, queryFn: fetchMe, staleTime: 0 })
      await router.invalidate()
    } catch (e) {
      setErr(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="card mx-auto max-w-xl space-y-4 p-6">
      <Steps label="Steps" steps={['Passphrase', 'Recovery key']} current={step - 1} />
      <PanelHead title="Set up your key" as="h1" size="lg" />
      <Notice>
        envfront signs every release with keys that only your team holds. This step creates <b>your</b> user key in the browser and encrypts it with a passphrase.
        The server receives only the encrypted blob. Nobody at envfront can read it.
      </Notice>
      {step === 1 ? (
        <form onSubmit={next} className="space-y-3">
          <Field label="Key passphrase" hint="Different from your login password. Minimum 10 characters. Argon2id 64 MiB; derivation takes a moment.">
            <input className="input" type="password" autoComplete="new-password" value={pass} onChange={(e) => setPass(e.target.value)} required />
          </Field>
          <Field label="Confirm passphrase">
            <input className="input" type="password" autoComplete="new-password" value={pass2} onChange={(e) => setPass2(e.target.value)} required />
          </Field>
          <ErrorBox error={err} />
          <button className="btn btn-primary w-full justify-center py-2">Continue</button>
        </form>
      ) : (
        <div className="space-y-3">
          <p className="text-sm leading-relaxed">
            This is your <b>recovery key</b>. It is shown once. It can decrypt your user key if you forget the passphrase. Store it in a password manager.
          </p>
          <RecoveryKey value={formatRecoveryKey(recovery)} />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} /> I stored the recovery key somewhere safe.
          </label>
          <ErrorBox error={err} />
          <div className="flex justify-between gap-2">
            <button className="btn" onClick={() => setStep(1)} disabled={busy}>
              Back
            </button>
            <button className="btn btn-primary" disabled={!saved || busy} onClick={() => void finish()}>
              {busy ? 'Encrypting…' : 'Create key'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

/** Forgot passphrase: the recovery key decrypts the user key locally; a new passphrase + a new recovery key re-encrypt it; upload. Same X25519 keypair. */
function RecoverPassphrase({ blob, onClose }: { blob: UserKey; onClose: () => void }) {
  const qc = useQueryClient()
  const [recoveryIn, setRecoveryIn] = useState('')
  const [pass, setPass] = useState('')
  const [pass2, setPass2] = useState('')
  const [recovery] = useState(() => newRecoveryKey())
  const [saved, setSaved] = useState(false)
  const [step, setStep] = useState<1 | 2 | 3>(1)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<unknown>(null)
  const next = (e: FormEvent) => {
    e.preventDefault()
    if (pass.length < 10) return setErr(new Error('New passphrase must be at least 10 characters'))
    if (pass !== pass2) return setErr(new Error('Passphrases do not match'))
    setErr(null)
    confirmFirst().then((ok) => ok && setStep(2), setErr)
  }
  const finish = async () => {
    setBusy(true)
    setErr(null)
    try {
      const { blob: fresh, priv } = await recoverUserKey(blob, recoveryIn, pass, recovery)
      await api.put('/me/user-key', fresh)
      keystore.unlockWith(priv)
      await Promise.all([qc.invalidateQueries({ queryKey: qk.userKey }), qc.fetchQuery({ queryKey: qk.me, queryFn: fetchMe, staleTime: 0 }).catch(() => null)])
      setRecoveryIn('')
      setPass('')
      setPass2('')
      setStep(3)
    } catch (e) {
      if (e instanceof Error && (e.message.startsWith('decrypt_failed') || e.message.startsWith('bad_format'))) {
        setErr(new Error('That recovery key does not decrypt your user key. Check for typos; the key is 32 letters/digits, dashes are optional.'))
        setStep(1)
      } else setErr(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title="Reset key passphrase with recovery key" onClose={onClose}>
      {step === 1 ? (
        <form onSubmit={next} className="space-y-3" data-recover-step="1">
          <p className="text-sm text-ink-2">
            Everything happens in this tab: the recovery key decrypts your user key, the new passphrase re-encrypts it. Your keypair and all project grants stay the same. Neither secret is sent to the
            server.
          </p>
          <Field label="Recovery key" hint="Shown once when you set up or last changed the passphrase (XXXX-XXXX-…).">
            <input className="input mono" autoComplete="off" value={recoveryIn} onChange={(e) => setRecoveryIn(e.target.value)} required autoFocus spellCheck={false} />
          </Field>
          <Field label="New passphrase" hint="Minimum 10 characters.">
            <input className="input" type="password" autoComplete="new-password" value={pass} onChange={(e) => setPass(e.target.value)} required />
          </Field>
          <Field label="Confirm new passphrase">
            <input className="input" type="password" autoComplete="new-password" value={pass2} onChange={(e) => setPass2(e.target.value)} required />
          </Field>
          {err ? <div data-recover-error><ErrorBox error={err} /></div> : null}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button className="btn btn-primary">Continue</button>
          </div>
        </form>
      ) : step === 2 ? (
        <div className="space-y-3" data-recover-step="2">
          <p className="text-sm">
            Your <b>new recovery key</b>. The one you just used stops working. Shown once.
          </p>
          <RecoveryKey value={formatRecoveryKey(recovery)} />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} /> I stored the new recovery key somewhere safe.
          </label>
          <ErrorBox error={err} />
          <div className="flex justify-between">
            <button className="btn" onClick={() => setStep(1)} disabled={busy}>
              Back
            </button>
            <button className="btn btn-primary" disabled={!saved || busy} onClick={() => void finish()} data-recover-confirm>
              {busy ? 'Re-encrypting…' : 'Reset passphrase'}
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3" data-recover-step="3">
          <Notice tone="ok">Passphrase reset. Your keys are unlocked in this tab with the new passphrase.</Notice>
          <div className="flex justify-end">
            <button className="btn btn-primary" onClick={onClose}>
              Done
            </button>
          </div>
        </div>
      )}
    </Modal>
  )
}

/** Decrypt with the old passphrase, re-encrypt with the new one + a fresh recovery key, upload. Same X25519 keypair. */
function ChangePassphrase({ blob, onClose }: { blob: UserKey; onClose: () => void }) {
  const qc = useQueryClient()
  const [oldPass, setOldPass] = useState('')
  const [pass, setPass] = useState('')
  const [pass2, setPass2] = useState('')
  const [recovery] = useState(() => newRecoveryKey())
  const [saved, setSaved] = useState(false)
  const [step, setStep] = useState<1 | 2 | 3>(1)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<unknown>(null)
  const next = (e: FormEvent) => {
    e.preventDefault()
    if (pass.length < 10) return setErr(new Error('New passphrase must be at least 10 characters'))
    if (pass !== pass2) return setErr(new Error('Passphrases do not match'))
    if (pass === oldPass) return setErr(new Error('New passphrase must differ from the old one'))
    setErr(null)
    confirmFirst().then((ok) => ok && setStep(2), setErr)
  }
  const finish = async () => {
    setBusy(true)
    setErr(null)
    try {
      const { blob: fresh, priv } = await reencryptUserKey(blob, oldPass, pass, recovery)
      await api.put('/me/user-key', fresh)
      keystore.unlockWith(priv)
      await Promise.all([qc.invalidateQueries({ queryKey: qk.userKey }), qc.fetchQuery({ queryKey: qk.me, queryFn: fetchMe, staleTime: 0 }).catch(() => null)])
      setOldPass('')
      setPass('')
      setPass2('')
      setStep(3)
    } catch (e) {
      setErr(e instanceof Error && e.message.startsWith('decrypt_failed') ? new Error('Wrong current passphrase') : e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title="Change key passphrase" onClose={onClose}>
      {step === 1 ? (
        <form onSubmit={next} className="space-y-3" data-change-step="1">
          <p className="text-sm text-ink-2">Everything happens in this tab: the current passphrase decrypts your key, the new one re-encrypts it. Neither passphrase is sent to the server.</p>
          <Field label="Current passphrase">
            <input className="input" type="password" autoComplete="current-password" value={oldPass} onChange={(e) => setOldPass(e.target.value)} required autoFocus />
          </Field>
          <Field label="New passphrase" hint="Minimum 10 characters.">
            <input className="input" type="password" autoComplete="new-password" value={pass} onChange={(e) => setPass(e.target.value)} required />
          </Field>
          <Field label="Confirm new passphrase">
            <input className="input" type="password" autoComplete="new-password" value={pass2} onChange={(e) => setPass2(e.target.value)} required />
          </Field>
          <ErrorBox error={err} />
          <div className="flex justify-end gap-2">
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button className="btn btn-primary">Continue</button>
          </div>
        </form>
      ) : step === 2 ? (
        <div className="space-y-3" data-change-step="2">
          <p className="text-sm">
            Your <b>new recovery key</b>. The old one stops working. Shown once.
          </p>
          <RecoveryKey value={formatRecoveryKey(recovery)} />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} /> I stored the new recovery key somewhere safe.
          </label>
          <ErrorBox error={err} />
          <div className="flex justify-between">
            <button className="btn" onClick={() => setStep(1)} disabled={busy}>
              Back
            </button>
            <button className="btn btn-primary" disabled={!saved || busy} onClick={() => void finish()} data-change-confirm>
              {busy ? 'Re-encrypting…' : 'Change passphrase'}
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3" data-change-step="3">
          <Notice tone="ok">Passphrase changed. Your keys are unlocked in this tab with the new passphrase.</Notice>
          <div className="flex justify-end">
            <button className="btn btn-primary" onClick={onClose}>
              Done
            </button>
          </div>
        </div>
      )}
    </Modal>
  )
}

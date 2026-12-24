import { Link, useRouteContext } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { API_URL, api } from '@/api/client'
import { fetchMe, qk, useApiMutation, useMyTokens, useProviders } from '@/api/hooks'
import { Badge, ErrorBox, Field, Modal, Mono, Notice, Spinner, fmtDate, EmptyState, PanelHead, STACK_CAP, STACK_CELL, STACK_ROW, STACK_TABLE } from '@/components/ui'
import { useKeystore } from '@/crypto/useKeystore'
import { oauthStartUrl, providerLabel } from '@/lib/oauth'
import { changePasswordMessage, passwordProblem } from '@/lib/password'
import { confirmThen } from '@/components/confirm'

export function MePage() {
  const { me } = useRouteContext({ from: '/_authed' })
  const providers = useProviders()
  const ks = useKeystore()
  const [pwOpen, setPwOpen] = useState(false)
  const [pwDone, setPwDone] = useState(false)
  if (!me) return null
  const linked = new Set((me.user.oauth ?? []).map((o) => o.provider))
  const linkable = (providers.data ?? []).filter((p) => !linked.has(p))
  const hasPassword = me.user.has_password !== false
  return (
    <div className="grid items-start gap-x-8 gap-y-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      {pwDone ? (
        <div className="lg:col-span-2">
          <Notice tone="ok">
            <span data-password-changed>Password {hasPassword ? 'changed' : 'set'}. Every other session of your account was logged out; this one stays.</span>
          </Notice>
        </div>
      ) : null}
      <div className="card pb-1 text-sm">
        <PanelHead title="Account" as="h1" />
        <div className="divide-y divide-rule-soft">
        <Row k="Name">{me.user.name || '—'}</Row>
        <Row k="Email">
          <span className="break-all">{me.user.email}</span>{' '}
          {me.user.email_verified === false ? <Badge tone="amber">Unverified</Badge> : null}
        </Row>
        <Row k="Password">
          {hasPassword ? <Badge>Set</Badge> : <Badge tone="amber" title="You log in through a linked provider only">Not set</Badge>}
          <button type="button" className="btn btn-sm ml-auto" onClick={() => setPwOpen(true)} data-change-password>
            {hasPassword ? 'Change' : 'Set one'}
          </button>
        </Row>
        <Row k="Two-factor authentication" hint="A second step after the password">
          {me.user.two_factor ? <Badge tone="green">On</Badge> : <Badge>Off</Badge>}
          <Link to="/me/security" className="btn btn-sm ml-auto" data-security-link>
            {me.user.two_factor ? 'Manage' : 'Turn on'}
          </Link>
        </Row>
        <Row k="Linked logins">
          {linked.size ? (
            <span className="flex gap-1">
              {[...linked].map((p) => (
                <Badge key={p}>
                  {providerLabel(p)}
                </Badge>
              ))}
            </span>
          ) : (
            <span className="text-muted">None</span>
          )}
        </Row>
        {linkable.length ? (
          <Row k="Link">
            <span className="flex gap-1">
              {linkable.map((p) => (
                <a key={p} className="btn btn-sm" href={oauthStartUrl(API_URL, p, '/me')}>
                  Link {providerLabel(p)}
                </a>
              ))}
            </span>
          </Row>
        ) : null}
        <Row k="Your key" hint="Decrypts the project signing keys granted to you">
          {me.user.has_user_key ? ks.unlocked ? <Badge tone="green">Unlocked</Badge> : <Badge>Locked</Badge> : <Badge tone="amber">Not set up</Badge>}
          <Link to="/me/key" className="btn btn-sm ml-auto">
            {me.user.has_user_key ? 'Manage' : 'Set up'}
          </Link>
        </Row>
        <Row k="CLI tokens" hint="Machines logged in with envfront login">
          <Link to="/me/tokens" className="btn btn-sm ml-auto">
            Manage
          </Link>
        </Row>
        </div>
      </div>
      <Notice>Linking a provider matches on the verified email at that provider. Your key passphrase is unrelated to how you log in.</Notice>
      {pwOpen ? (
        <ChangePasswordModal
          hasPassword={hasPassword}
          onClose={() => setPwOpen(false)}
          onDone={() => {
            setPwOpen(false)
            setPwDone(true)
          }}
        />
      ) : null}
    </div>
  )
}

/** POST /me/password: current password (unless the account has none yet), new password twice. The server rotates this session's cookie and revokes the others. */
function ChangePasswordModal({ hasPassword, onClose, onDone }: { hasPassword: boolean; onClose: () => void; onDone: () => void }) {
  const qc = useQueryClient()
  const [current, setCurrent] = useState('')
  const [pass, setPass] = useState('')
  const [pass2, setPass2] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<unknown>(null)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const problem = passwordProblem(pass, pass2)
    if (problem) return setErr(new Error(problem))
    if (hasPassword && current === pass) return setErr(new Error('The new password must differ from the current one'))
    setErr(null)
    setBusy(true)
    try {
      await api.post('/me/password', { current_password: current, new_password: pass })
      setCurrent('')
      setPass('')
      setPass2('')
      await qc.fetchQuery({ queryKey: qk.me, queryFn: fetchMe, staleTime: 0 }).catch(() => null)
      onDone()
    } catch (e) {
      setErr(new Error(changePasswordMessage(e)))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title={hasPassword ? 'Change login password' : 'Set a login password'} onClose={onClose}>
      <form onSubmit={(e) => void submit(e)} className="space-y-3" data-change-password-form>
        <p className="text-sm text-ink-2">This is the password you log in with. Your key passphrase is a separate secret and does not change.</p>
        {hasPassword ? (
          <Field label="Current password">
            <input className="input" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required autoFocus />
          </Field>
        ) : null}
        <Field label="New password" hint="At least 8 characters.">
          <input className="input" type="password" autoComplete="new-password" minLength={8} value={pass} onChange={(e) => setPass(e.target.value)} required autoFocus={!hasPassword} />
        </Field>
        <Field label="Confirm new password">
          <input className="input" type="password" autoComplete="new-password" minLength={8} value={pass2} onChange={(e) => setPass2(e.target.value)} required />
        </Field>
        <ErrorBox error={err} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={busy} data-change-password-confirm>
            {busy ? 'Saving…' : hasPassword ? 'Change password' : 'Set password'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

function Row({ k, hint, children }: { k: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-x-4 gap-y-1 py-3 sm:grid-cols-[12rem_minmax(0,1fr)] sm:items-center">
      <span className="min-w-0">
        <span className="block text-[0.8125rem] text-ink-2">{k}</span>
        {hint ? <span className="block text-xs text-muted">{hint}</span> : null}
      </span>
      <span className="flex min-h-7 min-w-0 flex-wrap items-center gap-2">{children}</span>
    </div>
  )
}

export function MeTokensPage() {
  const tokens = useMyTokens()
  const revoke = useApiMutation((id: string) => api.del(`/me/tokens/${id}`), () => [qk.myTokens])
  return (
    // the side column only from xl: the ledger needs the width, or Revoke scrolls out of sight
    <div className="grid items-start gap-x-8 gap-y-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,1fr)]">
      <div className="min-w-0 xl:col-start-2 xl:row-start-1">
        <Notice>
          Tokens created by <Mono>envfront login</Mono> (device flow) are tied to your user, not an org. Revoking one logs that machine out.
        </Notice>
      </div>
      <div className="card min-w-0 xl:col-start-1 xl:row-start-1">
        <PanelHead title="Your CLI tokens" as="h1" count={tokens.data?.length || null} className="mb-4" />
        <ErrorBox error={tokens.error ?? revoke.error} />
        {tokens.isLoading ? <Spinner /> : null}
        {tokens.data?.length === 0 ? (
          <EmptyState title="No CLI tokens">
            Run <Mono>envfront login</Mono> on a machine and approve the code here; the token it creates shows up in this list.
          </EmptyState>
        ) : tokens.data ? (
          <div className="table-wrap">
            <table role="table" className={`records text-sm ${STACK_TABLE}`}>
              <thead role="rowgroup" className="text-left">
                <tr role="row">
                  <th role="columnheader">Name</th>
                  <th role="columnheader">Scopes</th>
                  <th role="columnheader">Last used</th>
                  <th role="columnheader">Created</th>
                  <th role="columnheader"></th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                {tokens.data.map((t) => (
                  <tr role="row" key={t.id} className={STACK_ROW} data-token={t.id}>
                    <td role="cell" data-cap="Name" className={`py-2 ${STACK_CELL} ${STACK_CAP}`}>
                      <span className="block font-medium whitespace-nowrap max-sm:whitespace-normal">{t.name}</span>
                      <Mono className="block text-muted max-sm:break-all">{t.id}</Mono>
                    </td>
                    <td role="cell" data-cap="Scopes" className={`mono min-w-28 text-xs ${STACK_CELL} ${STACK_CAP}`}>{t.scopes.join(', ')}</td>
                    <td role="cell" data-cap="Last used" className={`min-w-24 text-xs text-muted ${STACK_CELL} ${STACK_CAP}`}>{t.last_used_at ? fmtDate(t.last_used_at) : 'Never'}</td>
                    <td role="cell" data-cap="Created" className={`min-w-24 text-xs text-muted ${STACK_CELL} ${STACK_CAP}`}>{fmtDate(t.created_at)}</td>
                    <td role="cell" className={`text-right ${STACK_CELL}`}>
                      <button className="btn btn-sm btn-quiet btn-danger" onClick={() => confirmThen({ title: `Revoke ${t.name}?`, body: 'That machine is logged out of the CLI immediately.', confirmLabel: 'Revoke', danger: true }, () => revoke.mutate(t.id))}>
                        Revoke
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>
    </div>
  )
}

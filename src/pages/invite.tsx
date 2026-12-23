import { Link, useNavigate, useParams, useRouteContext, useRouter } from '@tanstack/react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { ApiError, api } from '@/api/client'
import { fetchMe, qk } from '@/api/hooks'
import type { InvitePreview } from '@/api/types'
import { Badge, ErrorBox, Notice, Spinner, fmtDate, PanelHead } from '@/components/ui'
import { keystore } from '@/crypto/keystore'

export function inviteErrorMessage(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 404) return 'This invite does not exist or was revoked.'
    if (e.code === 'invite_expired' || e.status === 410) return 'This invite has expired. Ask the person who invited you to send a new one.'
    if (e.code === 'invite_email_mismatch') return 'This invite was sent to a different email address.'
    if (e.code === 'plan_limit') return 'The organization has reached its member limit. Its owner needs to upgrade before you can join.'
  }
  return e instanceof Error ? e.message : String(e)
}

export function InvitePage() {
  const { token } = useParams({ from: '/invite/$token' })
  const { me } = useRouteContext({ from: '__root__' })
  const navigate = useNavigate()
  const router = useRouter()
  const qc = useQueryClient()
  const preview = useQuery({ queryKey: ['invite', token], queryFn: () => api.get<InvitePreview>(`/invites/${token}`), retry: false })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<unknown>(null)
  const next = `/invite/${token}`
  if (preview.isLoading) return <Spinner />
  if (preview.error)
    return (
      <div className="mx-auto max-w-md">
        <Notice tone="warn">{inviteErrorMessage(preview.error)}</Notice>
      </div>
    )
  const inv = preview.data!
  const mismatch = me && me.user.email.toLowerCase() !== inv.email.toLowerCase()
  const accept = async () => {
    setBusy(true)
    setErr(null)
    try {
      await api.post(`/invites/${token}/accept`)
      try {
        window.history.replaceState(null, '', '/') // consumed single-use token: keep it out of history
      } catch {
        /* ignore */
      }
      await qc.fetchQuery({ queryKey: qk.me, queryFn: fetchMe, staleTime: 0 })
      await qc.invalidateQueries({ queryKey: qk.orgs })
      await router.invalidate()
      await navigate({ to: '/o/$org', params: { org: inv.org.slug } })
    } catch (e) {
      setErr(e)
    } finally {
      setBusy(false)
    }
  }
  const logout = async () => {
    await api.post('/auth/logout')
    keystore.lock('logout')
    qc.clear()
    await router.invalidate()
  }
  return (
    <div className="mx-auto max-w-md space-y-4" data-invite-page>
      <div className="card space-y-3 p-6 text-sm">
        <PanelHead title={<>Join {inv.org.name}</>} as="h1" size="lg" />
        <div className="leading-loose">
          <b>{inv.invited_by_name}</b> invited <b className="">{inv.email}</b> to <b>{inv.org.name}</b> as <Badge>{inv.role === 'admin' ? 'Admin' : 'Member'}</Badge>.
        </div>
        <div className="border-t border-rule-soft pt-2 text-xs text-muted">Expires {fmtDate(inv.expires_at)}.</div>
        {!me ? (
          <div className="flex flex-wrap gap-2 pt-2">
            <Link to="/login" search={{ next, error: undefined }} className="btn btn-primary">
              Log in to accept
            </Link>
            <Link to="/signup" search={{ next }} className="btn">
              Create account
            </Link>
          </div>
        ) : mismatch ? (
          <Notice tone="warn">
            You are logged in as <b>{me.user.email}</b>, but this invite is for <b>{inv.email}</b>. Invites can only be accepted by the invited address.{' '}
            <button className="underline" onClick={() => void logout()}>
              Log out
            </button>{' '}
            and sign in with that email.
          </Notice>
        ) : (
          <div className="pt-2">
            <ErrorBox error={err} />
            <button className="btn btn-primary" onClick={() => void accept()} disabled={busy} data-invite-accept>
              {busy ? 'Joining…' : `Accept and join ${inv.org.name}`}
            </button>
          </div>
        )}
      </div>
      <Notice>Joining gives you the org role shown above. Signing keys are separate: a current signer must grant you a project key before you can publish.</Notice>
    </div>
  )
}

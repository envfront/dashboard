import { Link, useRouteContext } from '@tanstack/react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { ApiError, api } from '@/api/client'
import { qk, useApiMutation, useOrgs } from '@/api/hooks'
import { LIMIT_CHOICES, type LimitRequest, type List, type Org } from '@/api/types'
import { Select } from '@/components/select'
import { Badge, EmptyState, ErrorBox, Field, Modal, Notice, SkeletonList, fmtDate, slugify, PlusIcon } from '@/components/ui'
import { KIND_HINT, kindLabel, planLabel, roleLabel } from '@/lib/labels'
import { SUPPORT_EMAIL } from '@/lib/links'

const limitRequestsKey = ['me', 'limit-requests'] as const

/** Shared grid for the org list header and rows so the three label columns line up under their titles. */
const ORG_COLS = 'grid grid-cols-[minmax(0,1fr)_3.5rem_4.5rem] items-center gap-x-4 sm:grid-cols-[minmax(0,1fr)_8rem_6rem_6rem]'

/** Owned orgs per account are capped (api: 409 org_limit). The user asks for a higher cap; an operator approves. */
function OrgLimitNotice({ owned, limit }: { owned: number; limit: number }) {
  const qc = useQueryClient()
  const reqs = useQuery({ queryKey: limitRequestsKey, queryFn: () => api.get<List<LimitRequest>>('/me/limit-requests').then((r) => r.items) })
  const pending = reqs.data?.find((r) => r.kind === 'orgs' && r.status === 'pending')
  const [open, setOpen] = useState(false)
  const [sent, setSent] = useState<LimitRequest | null>(null)
  return (
    <>
    <Notice tone="warn">
      <div className="space-y-2" data-org-limit>
        <div>
          You own {owned} of the {limit} organizations this account can create.{' '}
          {pending || sent ? (
            <span data-limit-pending>
              Your request for <b>{(sent ?? pending)!.requested}</b> is waiting for review (sent {fmtDate((sent ?? pending)!.created_at)}). We reply to your account email.
            </span>
          ) : (
            'Need more? Tell us how many and we raise the limit for your account.'
          )}
        </div>
        {!pending && !sent ? (
          <button className="btn btn-sm" onClick={() => setOpen(true)} data-limit-request>
            Request a higher limit
          </button>
        ) : null}
      </div>
    </Notice>
    {open ? (
      <LimitRequestModal
        current={limit}
        onClose={() => setOpen(false)}
        onDone={(r) => {
          setSent(r)
          setOpen(false)
          void qc.invalidateQueries({ queryKey: limitRequestsKey })
        }}
      />
    ) : null}
    </>
  )
}

/** Pick one of the offered caps, say why, submit → POST /me/limit-requests. */
function LimitRequestModal({ current, onClose, onDone }: { current: number; onClose: () => void; onDone: (r: LimitRequest) => void }) {
  const choices = LIMIT_CHOICES.filter((c) => c > current).map(String)
  const [requested, setRequested] = useState(choices[0] ?? '')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<unknown>(null)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setErr(null)
    try {
      const r = await api.post<LimitRequest>('/me/limit-requests', { kind: 'orgs', requested: Number(requested), reason: reason.trim() })
      onDone(r)
    } catch (e) {
      setErr(e instanceof ApiError && e.code === 'request_pending' ? new Error('A request of yours is already waiting for review.') : e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title="Request a higher organization limit" onClose={onClose}>
      <form onSubmit={(e) => void submit(e)} className="space-y-3" data-limit-form>
        <p className="text-sm text-ink-2">
          Current limit: <b>{current}</b> organizations. Pick the limit you need; a person reviews it and replies by email ({SUPPORT_EMAIL}).
        </p>
        <Field label="New limit">
          <Select value={requested} options={choices.map((c) => ({ value: c, label: `${c} organizations` }))} onChange={setRequested} className="w-full" aria-label="new limit" data-limit-choice />
        </Field>
        <Field label="Why (optional)" hint="One org per client, per environment, agency setup… anything that helps us say yes quickly.">
          <textarea className="input min-h-20" maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} data-limit-reason />
        </Field>
        <ErrorBox error={err} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={busy || !requested} data-limit-submit>
            {busy ? 'Sending…' : 'Submit request'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

/** Name + slug → POST /orgs, open it. At the cap the same place explains the cap instead. */
function NewOrgModal({ owned, limit, onClose }: { owned: number; limit: number; onClose: () => void }) {
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const create = useApiMutation((v: { name: string; slug: string }) => api.post<Org>('/orgs', v), () => [qk.orgs, qk.me])
  const submit = (e: FormEvent) => {
    e.preventDefault()
    create.mutate({ name, slug }, { onSuccess: onClose })
  }
  const atLimit = owned >= limit || (create.error instanceof ApiError && create.error.code === 'org_limit')
  return (
    <Modal title="New organization" onClose={onClose}>
      {atLimit ? (
        <OrgLimitNotice owned={owned} limit={limit} />
      ) : (
        <form onSubmit={submit} className="space-y-4" data-new-org-form>
          <Field label="Name">
            <input
              className="input"
              value={name}
              onChange={(e) => {
                setName(e.target.value)
                setSlug(slugify(e.target.value))
              }}
              required
              autoFocus
            />
          </Field>
          <Field label="Slug" hint="Lowercase letters, digits and dashes. Part of every dashboard URL; it cannot be changed later.">
            <input className="input mono" value={slug} onChange={(e) => setSlug(e.target.value)} pattern="[a-z0-9\-]+" spellCheck={false} required />
          </Field>
          <ErrorBox error={create.error} />
          <div className="flex justify-end gap-2">
            <button type="button" className="btn" onClick={onClose} disabled={create.isPending}>
              Cancel
            </button>
            <button className="btn btn-primary" disabled={create.isPending}>
              {create.isPending ? 'Creating…' : 'Create'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  )
}

export function HomePage() {
  const { me } = useRouteContext({ from: '/_authed' })
  const orgs = useOrgs()
  const [creating, setCreating] = useState(false)
  const limit = me?.org_limit ?? 10
  const owned = (orgs.data ?? []).filter((o) => o.role === 'owner').length
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <h1 className="text-xl tracking-tight">Organizations</h1>
        <button type="button" className="btn" onClick={() => setCreating(true)} data-new-org>
          <PlusIcon /> New organization
        </button>
      </div>
      <ErrorBox error={orgs.error} />
      {orgs.isLoading ? <SkeletonList rows={3} /> : null}
      {orgs.data ? (
        <section className="card overflow-hidden p-0">
          <ul className="divide-y divide-rule-soft" data-org-list>
            <li className={`${ORG_COLS} px-4 py-2 text-xs text-muted`} aria-hidden="true" data-org-list-head>
              <span>Name</span>
              <span className="max-sm:hidden" title="Personal = your own account org; Team = one team; Organization = many teams">
                Type
              </span>
              <span title="Billing plan: Free, Team or Org">Plan</span>
              <span title="Your role in this organization">Your role</span>
            </li>
            {orgs.data.map((o) => (
              <li key={o.id}>
                <Link to="/o/$org" params={{ org: o.slug }} className={`${ORG_COLS} px-4 py-3 transition-colors hover:bg-wash`} data-org={o.slug}>
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{o.name}</span>
                    <span className="mono block truncate text-xs text-muted">/{o.slug}</span>
                  </span>
                  <span className="text-ink-2 max-sm:hidden" title={KIND_HINT[o.kind]}>
                    {kindLabel(o.kind)}
                  </span>
                  <span>
                    <Badge>{planLabel(o.plan)}</Badge>
                  </span>
                  <span className="text-ink-2">{roleLabel(o.role)}</span>
                </Link>
              </li>
            ))}
            {orgs.data.length === 0 ? (
              <li>
                <EmptyState
                  title="No organizations yet"
                  action={
                    <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
                      New organization
                    </button>
                  }
                >
                  An organization holds your teams, projects and billing.
                </EmptyState>
              </li>
            ) : null}
          </ul>
        </section>
      ) : null}
      <p className="text-[0.8125rem] text-muted">
        You own {owned} of {limit} organizations.
      </p>
      {creating ? <NewOrgModal owned={owned} limit={limit} onClose={() => setCreating(false)} /> : null}
    </div>
  )
}

import { Link, useNavigate, useParams, useRouter } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { api } from '@/api/client'
import { fetchMe, qk, useApiMutation, useMembers, useOrg } from '@/api/hooks'
import type { Org } from '@/api/types'
import { confirmThen } from '@/components/confirm'
import { toast } from '@/components/toast'
import { KIND_HINT, kindLabel, planLabel, roleLabel } from '@/lib/labels'
import { CopyText } from '@/components/copy'
import { Badge, ErrorBox, Field, Notice, Spinner, fmtDate, plural, PanelHead } from '@/components/ui'
import { isOrgAdmin } from './org'

/** /o/:org/settings — general (rename), identifiers, and, for the owner, deleting the organization. */
export function OrgSettings() {
  const { org } = useParams({ from: '/_authed/o/$org' })
  const o = useOrg(org)
  if (!o.data) return <Spinner />
  if (!isOrgAdmin(o.data)) return <Notice tone="warn">Only org admins can change settings.</Notice>
  return (
    <div className="grid items-start gap-6 md:grid-cols-2" data-org-settings>
      <GeneralBlock org={o.data} />
      <InfoBlock org={o.data} />
      <TwoFactorBlock org={o.data} />
      {o.data.role === 'owner' ? <DangerBlock org={o.data} /> : null}
    </div>
  )
}

function GeneralBlock({ org }: { org: Org }) {
  const qc = useQueryClient()
  const router = useRouter()
  const [name, setName] = useState(org.name)
  const rename = useApiMutation((v: { name: string }) => api.patch<Org>(`/orgs/${org.slug}`, v), () => [qk.org(org.slug), qk.orgs])
  const dirty = name.trim() !== org.name && name.trim() !== ''
  return (
    <form
      className="card space-y-3"
      onSubmit={(e: FormEvent) => {
        e.preventDefault()
        if (dirty)
          rename.mutate(
            { name: name.trim() },
            {
              onSuccess: async () => {
                // me.orgs feeds the breadcrumb and the org list: refresh the route context too
                await qc.fetchQuery({ queryKey: qk.me, queryFn: fetchMe, staleTime: 0 })
                await router.invalidate()
                toast('Organization renamed')
              },
            },
          )
      }}
    >
      <PanelHead title="General" />
      <Field label="Organization name" hint="Shown to members, in invites and in emails.">
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required data-org-name />
      </Field>
      <ErrorBox error={rename.error} />
      <div className="flex items-center justify-between">
        <span className="text-xs text-muted">{rename.isSuccess && !dirty ? 'Saved.' : ''}</span>
        <button className="btn btn-primary" disabled={!dirty || rename.isPending} data-org-save>
          {rename.isPending ? 'Saving…' : 'Save'}
        </button>
      </div>
    </form>
  )
}

function InfoBlock({ org }: { org: Org }) {
  const row = (k: string, v: React.ReactNode) => (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
      <dt className="cap">{k}</dt>
      <dd className="min-w-0 text-right">{v}</dd>
    </div>
  )
  return (
    <section className="card text-sm">
      <PanelHead title="Details" />
      <dl className="divide-y divide-rule-soft">
        {row('Slug', <CopyText value={org.slug} max={40} />)}
        {row('Organization id', <CopyText value={org.id} max={34} />)}
        {row('Type', <span title={KIND_HINT[org.kind]}>{kindLabel(org.kind)}</span>)}
        {row(
          'Plan',
          <span className="flex items-center justify-end gap-2">
            <Badge>{planLabel(org.plan)}</Badge>
            {org.role === 'owner' ? (
              <Link to="/o/$org/billing" params={{ org: org.slug }} search={{ checkout: undefined }} className="font-sans underline">
                Billing
              </Link>
            ) : null}
          </span>,
        )}
        {row('Your role', roleLabel(org.role))}
        {org.created_at ? row('Created', fmtDate(org.created_at)) : null}
      </dl>
      <p className="pt-2 text-xs leading-relaxed text-muted">
        The slug is part of dashboard URLs and cannot be changed. Ownership transfer and leaving the org live on the{' '}
        <Link to="/o/$org/members" params={{ org: org.slug }} search={{ checkout: undefined }} className="underline">
          Members
        </Link>{' '}
        page.
      </p>
    </section>
  )
}

/** The owner's rule: members without a second factor cannot open anything in the org. */
function TwoFactorBlock({ org }: { org: Org }) {
  const members = useMembers(org.slug)
  const on = org.require_two_factor === true
  const without = (members.data ?? []).filter((m) => m.two_factor === false)
  const set = useApiMutation((required: boolean) => api.put<Org>(`/orgs/${org.slug}/two-factor`, { required }), () => [qk.org(org.slug), qk.orgs])
  const flip = () => set.mutate(!on, { onSuccess: () => toast(on ? 'Two-factor authentication is optional' : 'Two-factor authentication is required') })
  return (
    <section className="card text-sm md:col-span-2" data-org-2fa={on ? 'required' : 'optional'}>
      <PanelHead title="Two-factor authentication" aside={on ? <Badge tone="green">Required</Badge> : <Badge>Optional</Badge>} />
      <p className="mt-2 max-w-3xl leading-relaxed text-ink-2">
        {on ? 'Members without a second step cannot open this organization.' : 'When required, members without a second step cannot open this organization until they turn it on.'} Members who sign in through your organization's SSO follow its rules
        instead. Organization tokens, such as those in CI, keep working.
      </p>
      {without.length ? (
        <p className="mt-2 max-w-3xl leading-relaxed text-muted" data-without-2fa={without.length}>
          {plural(without.length, 'member')} without it: {without.map((m) => m.email).join(', ')}.
        </p>
      ) : null}
      <ErrorBox error={set.error} />
      <div className="mt-4 flex flex-wrap items-center justify-end gap-3 border-t border-rule-soft pt-4">
        {org.role === 'owner' ? (
          <button
            type="button"
            className="btn"
            disabled={set.isPending}
            onClick={() =>
              on
                ? confirmThen({ title: 'Make two-factor authentication optional?', body: `Members of ${org.name} can log in with a password alone again.`, confirmLabel: 'Make optional', danger: true }, flip)
                : confirmThen(
                    {
                      title: 'Require two-factor authentication?',
                      body: without.length ? `${without.map((m) => m.email).join(', ')} cannot open ${org.name} until they turn it on.` : `Everyone in ${org.name} has it already. New members have to turn it on first.`,
                      confirmLabel: 'Require it',
                    },
                    flip,
                  )
            }
            data-org-2fa-toggle
          >
            {set.isPending ? 'Saving…' : on ? 'Make optional' : 'Require it'}
          </button>
        ) : (
          <span className="text-xs text-muted">Only the owner can change this.</span>
        )}
      </div>
    </section>
  )
}

/** Deleting an org removes its teams, projects, releases, grants, webhooks and audit log; typing the slug is the confirmation. */
function DangerBlock({ org }: { org: Org }) {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [typed, setTyped] = useState('')
  const del = useApiMutation(() => api.del(`/orgs/${org.slug}`), () => [qk.orgs, qk.me])
  const personal = org.kind === 'personal'
  return (
    <section className="card space-y-3 md:col-span-2">
      <PanelHead title="Delete this organization" />
      {personal ? (
        <Notice>Your personal organization cannot be deleted; it goes with your account.</Notice>
      ) : (
        <>
          <p className="max-w-3xl text-sm leading-relaxed text-ink-2">
            Deleting <b>{org.name}</b> removes every team, project, environment, release, grant, webhook and audit entry in it. Delivery stops at once: running apps keep the last release they verified, but no
            client can fetch or receive updates again. This cannot be undone.
          </p>
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Type the slug to confirm">
              <input className="input mono w-64 max-w-full" placeholder={org.slug} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" data-org-delete-confirm />
            </Field>
            <button
              className="btn btn-danger"
              disabled={typed !== org.slug || del.isPending}
              onClick={() =>
                confirmThen(
                  {
                    title: `Delete ${org.name}?`,
                    body: `Every team, project, environment, release, grant, webhook and audit entry of ${org.name} is deleted and delivery stops for all of its apps. This cannot be undone.`,
                    confirmLabel: 'Delete organization',
                    danger: true,
                  },
                  () =>
                    del.mutate(undefined, {
                      onSuccess: async () => {
                        await qc.fetchQuery({ queryKey: qk.me, queryFn: fetchMe, staleTime: 0 })
                        await navigate({ to: '/' })
                      },
                    }),
                )
              }
              data-org-delete
            >
              {del.isPending ? 'Deleting…' : 'Delete organization'}
            </button>
          </div>
          <ErrorBox error={del.error} />
        </>
      )}
    </section>
  )
}

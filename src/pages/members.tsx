import { useQueries, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams, useRouteContext } from '@tanstack/react-router'
import { useState, type FormEvent } from 'react'
import { api } from '@/api/client'
import { fetchMe, qk, useApiMutation, useInvites, useMembers, useOrg, useTeams } from '@/api/hooks'
import type { Grant, Invite, List, Member, Org, OrgRole, Project, Team, TeamRole } from '@/api/types'
import { Badge, Code, ErrorBox, Notice, Spinner, fmtDate, PanelHead, STACK_CAP, STACK_CELL, STACK_ROW, STACK_TABLE } from '@/components/ui'
import { roleLabel } from '@/lib/labels'
import type { SelectOption } from '@/lib/select'
import { effectiveLimits, isUnlimited } from '@/lib/plans'
import { removeWarning, soleSignerProjects } from '@/lib/signers'
import { isOrgAdmin } from './org'
import { Select } from '@/components/select'
import { confirmThen } from '@/components/confirm'

export function OrgMembers() {
  const { org } = useParams({ from: '/_authed/o/$org' })
  const o = useOrg(org)
  const teams = useTeams(org)
  if (!o.data || teams.isLoading) return <Spinner />
  const admin = isOrgAdmin(o.data)
  return (
    <div className="space-y-6">
      <MembersTable org={o.data} teams={teams.data ?? []} />
      {admin ? <InvitesBlock org={o.data} teams={teams.data ?? []} /> : null}
      <LeaveBlock org={o.data} />
    </div>
  )
}

/** Every project of the org with its grants; used for the "sole signer" warning before removing a member. */
function useOrgGrants(orgSlug: string, teams: Team[]) {
  const projectQs = useQueries({
    queries: teams.map((t) => ({ queryKey: qk.projects(orgSlug, t.slug), queryFn: () => api.get<List<Project>>(`/orgs/${orgSlug}/teams/${t.slug}/projects`).then((r) => r.items) })),
  })
  const projects = projectQs.flatMap((q) => q.data ?? [])
  const grantQs = useQueries({
    queries: projects.map((p) => ({ queryKey: qk.grants(p.id), queryFn: () => api.get<List<Grant>>(`/projects/${p.id}/grants`).then((r) => r.items) })),
  })
  const grantsByProject: Record<string, Grant[] | undefined> = {}
  projects.forEach((p, i) => (grantsByProject[p.id] = grantQs[i]?.data))
  return { projects, grantsByProject }
}

const ORG_ROLES: SelectOption<OrgRole>[] = [
  { value: 'admin', label: 'Admin' },
  { value: 'member', label: 'Member' },
]
const INVITE_ROLES: SelectOption<'admin' | 'member'>[] = [
  { value: 'member', label: 'Member' },
  { value: 'admin', label: 'Admin' },
]
const TEAM_ROLES: SelectOption<TeamRole>[] = [
  { value: 'admin', label: 'Admin' },
  { value: 'member', label: 'Member' },
  { value: 'viewer', label: 'Viewer' },
]

function MembersTable({ org, teams }: { org: Org; teams: Team[] }) {
  const { me } = useRouteContext({ from: '/_authed' })
  const members = useMembers(org.slug)
  const { projects, grantsByProject } = useOrgGrants(org.slug, teams)
  const admin = isOrgAdmin(org)
  const isOwner = org.role === 'owner'
  const inv = () => [qk.members(org.slug), qk.org(org.slug)]
  const patch = useApiMutation((v: { uid: string; body: { role?: OrgRole; team_roles?: Record<string, TeamRole | null> } }) => api.patch<Member>(`/orgs/${org.slug}/members/${v.uid}`, v.body), inv)
  const remove = useApiMutation((uid: string) => api.del(`/orgs/${org.slug}/members/${uid}`), () => [...inv(), ...projects.map((p) => qk.grants(p.id))])
  const transfer = useApiMutation((uid: string) => api.post(`/orgs/${org.slug}/transfer`, { user_id: uid }), () => [...inv(), qk.orgs, qk.me])
  const limits = effectiveLimits(org.plan, org.limits)
  const count = members.data?.length ?? 0
  return (
    <section className="card" data-members>
      <PanelHead
        title="Members"
        count={
          <span title="Members used of the plan limit">
            {count} of {isUnlimited(limits.members) ? 'unlimited' : limits.members}
          </span>
        }
      />
      <ErrorBox error={members.error ?? patch.error ?? remove.error ?? transfer.error} />
      {members.isLoading ? <Spinner /> : null}
      <div className="-mx-4 overflow-x-auto px-4" data-members-scroll>
      <table role="table" className={`records text-sm ${STACK_TABLE}`}>
        <thead role="rowgroup" className="text-left text-muted">
          <tr role="row">
            <th role="columnheader">Member</th>
            <th role="columnheader">Org role</th>
            {teams.map((t) => (
              <th role="columnheader" key={t.id} title={`Role in team ${t.name}`}>
                Team {t.name}
              </th>
            ))}
            <th role="columnheader"></th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          {(members.data ?? []).map((m) => {
            const self = m.user_id === me?.user.id
            const sole = soleSignerProjects(m.user_id, projects, grantsByProject)
            const canEdit = admin && m.role !== 'owner' && !self
            return (
              <tr role="row" key={m.user_id} className={`align-top ${STACK_ROW}`} data-member={m.email}>
                <td role="cell" className={`py-2 ${STACK_CELL}`}>
                  <div className="flex items-center gap-1.5 font-medium whitespace-nowrap max-sm:flex-wrap max-sm:whitespace-normal max-sm:break-all">
                    {m.email} {self ? <Badge>You</Badge> : null}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-sans text-xs text-muted">
                    {m.name ? <span>{m.name}</span> : null}
                    {m.has_user_key ? (
                      <Badge title="Has a user key: can be granted a project signing key">
                        Key set up
                      </Badge>
                    ) : (
                      <Badge tone="amber" title="No user key yet: cannot be made a signer until they set one up">
                        No key
                      </Badge>
                    )}
                    {m.two_factor === false ? (
                      <Badge tone={org.require_two_factor ? 'amber' : undefined} title={org.require_two_factor ? 'Cannot open this organization until they turn it on, unless they sign in with your SSO' : 'Logs in without a second step'}>
                        No 2FA
                      </Badge>
                    ) : null}
                    {sole.length ? (
                      <Badge tone="amber" title="Removing this member leaves these projects without a signer">
                        Sole signer: {sole.map((p) => p.name).join(', ')}
                      </Badge>
                    ) : null}
                  </div>
                </td>
                <td role="cell" data-cap="Org role" className={`${STACK_CELL} ${STACK_CAP}`}>
                  {canEdit ? (
                    <Select className="w-28" value={m.role} options={ORG_ROLES} onChange={(role) => patch.mutate({ uid: m.user_id, body: { role } })} aria-label="org role" data-org-role />
                  ) : (
                    <Badge>{roleLabel(m.role)}</Badge>
                  )}
                </td>
                {teams.map((t) => {
                  const cur = m.team_roles?.[t.id] ?? ''
                  return (
                    <td role="cell" key={t.id} data-cap={`Team ${t.name}`} className={`${STACK_CELL} ${STACK_CAP}`}>
                      {canEdit ? (
                        <Select<TeamRole | ''>
                          className="w-36"
                          value={cur}
                          options={[{ value: '', label: 'Not in team' }, ...TEAM_ROLES]}
                          onChange={(v) => patch.mutate({ uid: m.user_id, body: { team_roles: { [t.id]: v || null } } })}
                          aria-label={`role in team ${t.name}`}
                          data-team-role={t.slug}
                        />
                      ) : cur ? (
                        <Badge>{roleLabel(cur)}</Badge>
                      ) : (
                        <span className="text-faint">—</span>
                      )}
                    </td>
                  )
                })}
                <td role="cell" className={`text-right whitespace-nowrap ${STACK_CELL}`}>
                  {isOwner && !self && m.role !== 'owner' ? (
                    <button
                      className="btn btn-sm btn-quiet"
                      onClick={() => confirmThen({ title: `Transfer ownership to ${m.email}?`, body: `${m.email} becomes the owner of ${org.name}. You become an admin and lose billing access.`, confirmLabel: 'Transfer ownership', danger: true }, () => transfer.mutate(m.user_id))}
                      title="Make this member the owner"
                    >
                      Make owner
                    </button>
                  ) : null}{' '}
                  {canEdit ? (
                    <button className="btn btn-sm btn-quiet btn-danger" onClick={() => confirmThen({ title: `Remove ${m.email}?`, body: removeWarning(m.email, sole), confirmLabel: 'Remove', danger: true }, () => remove.mutate(m.user_id))}>
                      Remove
                    </button>
                  ) : null}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      </div>
      {!admin ? <p className="mt-2 text-xs text-muted">Only org admins can change roles or invite people.</p> : null}
    </section>
  )
}

function InvitesBlock({ org, teams }: { org: Org; teams: Team[] }) {
  const invites = useInvites(org.slug)
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<'admin' | 'member'>('member')
  const [teamId, setTeamId] = useState('')
  const [teamRole, setTeamRole] = useState<TeamRole>('member')
  const [created, setCreated] = useState<Invite | null>(null)
  const inv = () => [qk.invites(org.slug), qk.org(org.slug)]
  const create = useApiMutation((v: { email: string; role: 'admin' | 'member'; team_id?: string; team_role?: TeamRole }) => api.post<Invite>(`/orgs/${org.slug}/invites`, v), inv)
  const resend = useApiMutation((id: string) => api.post(`/orgs/${org.slug}/invites/${id}/resend`), inv)
  const revoke = useApiMutation((id: string) => api.del(`/orgs/${org.slug}/invites/${id}`), inv)
  const pending = (invites.data ?? []).filter((i) => !i.accepted_at)
  const limits = effectiveLimits(org.plan, org.limits)
  const teamName = (id?: string | null) => teams.find((t) => t.id === id)?.name ?? ''
  return (
    <section className="card" data-invites>
      <PanelHead title="Invite by email" className="mb-3" />
      {limits.members === 1 ? (
        <Notice tone="warn">
          The Free plan is single-user.{' '}
          {org.role === 'owner' ? (
            <Link to="/o/$org/billing" params={{ org: org.slug }} search={{ checkout: undefined }} className="underline">
              Upgrade to Team
            </Link>
          ) : (
            'Ask the owner to upgrade'
          )}{' '}
          to invite people.
        </Notice>
      ) : null}
      <form
        className="mt-2 grid grid-cols-2 gap-2 md:grid-cols-[minmax(0,1fr)_auto_auto_auto_auto]"
        onSubmit={(e: FormEvent) => {
          e.preventDefault()
          create.mutate(
            { email, role, team_id: teamId || undefined, team_role: teamId ? teamRole : undefined },
            {
              onSuccess: (i) => {
                setCreated(i)
                setEmail('')
              },
            },
          )
        }}
      >
        <input className="input max-md:col-span-2" type="email" placeholder="person@company.com" aria-label="email to invite" value={email} onChange={(e) => setEmail(e.target.value)} required data-invite-email />
        <Select<'admin' | 'member'> className="w-full md:w-28" value={role} options={INVITE_ROLES} onChange={setRole} aria-label="org role" data-invite-role />
        <Select className="w-full md:w-36" value={teamId} options={[{ value: '', label: 'No team' }, ...teams.map((t) => ({ value: t.id, label: t.name }))]} onChange={setTeamId} aria-label="team" data-invite-team />
        <Select<TeamRole> className="w-full md:w-28" value={teamRole} options={TEAM_ROLES} onChange={setTeamRole} disabled={!teamId} aria-label="team role" data-invite-team-role />
        <button className="btn btn-primary justify-center" disabled={create.isPending} data-invite-send>
          {create.isPending ? 'Sending…' : 'Send invite'}
        </button>
      </form>
      <ErrorBox error={create.error} />
      {created?.accept_url ? (
        <div className="mt-3 space-y-1" data-invite-created>
          <Notice tone="ok">
            Invite sent to <b>{created.email}</b>. The link below is shown once; share it if the email does not arrive.
          </Notice>
          <Code text={created.accept_url} />
        </div>
      ) : created ? (
        <Notice tone="ok">Invite sent to {created.email}.</Notice>
      ) : null}
      <h3 className="mt-5 mb-1 text-[0.8125rem]">Pending invites{pending.length ? ` (${pending.length})` : ''}</h3>
      <ErrorBox error={invites.error ?? resend.error ?? revoke.error} />
      <ul className="divide-y divide-rule-soft text-sm">
        {pending.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2" data-invite={i.email}>
            <span className="min-w-0">
              <span className="flex flex-wrap items-center gap-1.5">
                <span className="truncate font-medium">{i.email}</span> <Badge>{roleLabel(i.role)}</Badge>
                {i.team_id ? (
                  <Badge>
                    {teamName(i.team_id)}: {roleLabel(i.team_role)}
                  </Badge>
                ) : null}
              </span>
              <span className="block text-xs text-muted">expires {fmtDate(i.expires_at)}</span>
            </span>
            <span className="flex shrink-0 gap-1">
              <button className="btn btn-sm btn-quiet" onClick={() => resend.mutate(i.id)} disabled={resend.isPending}>
                Resend
              </button>
              <button className="btn btn-sm btn-quiet btn-danger" onClick={() => confirmThen({ title: `Revoke the invite for ${i.email}?`, body: 'The link stops working. You can invite them again later.', confirmLabel: 'Revoke', danger: true }, () => revoke.mutate(i.id))}>
                Revoke
              </button>
            </span>
          </li>
        ))}
        {invites.data && pending.length === 0 ? (
          <li className="py-2 text-[0.8125rem] text-muted">No pending invites.</li>
        ) : null}
      </ul>
    </section>
  )
}

export function LeaveBlock({ org }: { org: Org }) {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const leave = useApiMutation(() => api.post(`/orgs/${org.slug}/leave`), () => [qk.orgs])
  return (
    <section className="card flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <div className="min-w-0 text-sm">
        <h2 className="panel-title">Leave {org.name}</h2>
        <div className="text-[0.8125rem] text-muted">
          {org.role === 'owner' ? 'Owners must transfer ownership first (the last owner cannot leave).' : 'Your grants in this organization are deleted.'}
        </div>
      </div>
      <div className="text-right">
        <ErrorBox error={leave.error} />
        <button
          className="btn btn-sm btn-danger"
          onClick={() =>
            confirmThen({ title: `Leave ${org.name}?`, body: 'You lose access to its teams and projects until someone invites you again.', confirmLabel: 'Leave organization', danger: true }, () =>
              leave.mutate(undefined, {
                onSuccess: async () => {
                  await qc.fetchQuery({ queryKey: qk.me, queryFn: fetchMe, staleTime: 0 })
                  await navigate({ to: '/' })
                },
              }),
            )
          }
        >
          Leave organization
        </button>
      </div>
    </section>
  )
}


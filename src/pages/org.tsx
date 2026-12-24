import { Link, Outlet, useNavigate, useParams, useRouteContext, useSearch } from '@tanstack/react-router'
import { useState, type FormEvent } from 'react'
import { ApiError, api } from '@/api/client'
import { qk, useApiMutation, useOrg, useProjects, useTeams, useTokens } from '@/api/hooks'
import type { Org, Project, Team, TeamVisibility, Token } from '@/api/types'
import { useSetOrgCtx } from '@/components/orgctx'
import { ensureUnlocked } from '@/components/unlock'
import { Badge, Code, EmptyState, ErrorBox, Field, Mono, Notice, SkeletonList, Spinner, fmtDate, plural, slugify, Modal, PanelHead, PlusIcon } from '@/components/ui'
import { KIND_HINT, billingStatusLabel, kindLabel, planLabel, roleLabel } from '@/lib/labels'
import { generateSigningKey } from '@/crypto/bundle'
import { wrap } from '@/crypto/keys'
import { keystore } from '@/crypto/keystore'
import { effectiveLimits, isUnlimited, teamsNotice } from '@/lib/plans'
import { Select } from '@/components/select'
import { TeamSettingsModal, VISIBILITY_OPTIONS, visibilityHint, visibilityLabel } from './team'
import { confirmThen } from '@/components/confirm'
import { LeaveBlock } from './members'

export const isOrgAdmin = (o: Pick<Org, 'role'>) => o.role === 'owner' || o.role === 'admin'

const needsTwoFactor = (e: unknown) => e instanceof ApiError && e.code === 'org_2fa_required'

/** The org asks for a second factor and this account has none: what to do about it, or the way out. */
function OrgLocked({ slug }: { slug: string }) {
  const { me } = useRouteContext({ from: '/_authed' })
  const org = me?.orgs.find((x) => x.slug === slug || x.id === slug)
  return (
    <div className="mx-auto max-w-2xl space-y-6" data-org-locked>
      <section className="card text-sm">
        <PanelHead title={`${org?.name ?? 'This organization'} requires two-factor authentication`} as="h1" />
        <p className="mt-2 leading-relaxed text-ink-2">Its owner lets in only members who log in with a second step: a passkey or an authenticator app. Turn it on for your account and this page opens.</p>
        <div className="mt-4 flex justify-end border-t border-rule-soft pt-4">
          <Link to="/me/security" className="btn btn-primary">
            Turn on two-factor authentication
          </Link>
        </div>
      </section>
      {org ? <LeaveBlock org={org} /> : null}
    </div>
  )
}

/** /o/:org layout: header + tabs; children render the sections. */
export function OrgLayout() {
  const { org } = useParams({ from: '/_authed/o/$org' })
  const o = useOrg(org)
  useSetOrgCtx(o.data ? { id: o.data.id, slug: o.data.slug, name: o.data.name, plan: o.data.plan, role: o.data.role } : null)
  if (o.isLoading) return <Spinner />
  if (needsTwoFactor(o.error)) return <OrgLocked slug={org} />
  if (o.error) return <ErrorBox error={o.error} />
  if (!o.data) return null
  const admin = isOrgAdmin(o.data)
  const tab = (to: string, label: string, exact = false) => (
    <Link to={to} params={{ org }} search={{ checkout: undefined }} className="tab" activeOptions={{ exact }} activeProps={{ className: 'tab tab-active' }}>
      {label}
    </Link>
  )
  const bill = o.data.billing?.status && o.data.billing.status !== 'none' && o.data.billing.status !== 'active' ? billingStatusLabel(o.data.billing.status, o.data.plan) : null
  return (
    <div className="space-y-5">
      <div className="min-w-0">
        <h1 className="truncate text-xl tracking-tight">{o.data.name}</h1>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted" data-org-meta>
          <Badge title="Billing plan of this organization">
            {planLabel(o.data.plan)} plan
          </Badge>
          {bill ? (
            <Badge tone={bill.tone} title={bill.hint}>
              Billing: {bill.label}
            </Badge>
          ) : null}
          {o.data.kind === 'personal' ? <Badge title={KIND_HINT.personal}>{kindLabel('personal')}</Badge> : null}
          <span>
            You are {o.data.role === 'member' ? 'a' : 'an'} {roleLabel(o.data.role).toLowerCase()}
          </span>
        </div>
      </div>
      <nav className="tabs" aria-label="Organization sections">
        {tab('/o/$org', 'Projects', true)}
        {tab('/o/$org/members', 'Members')}
        {tab('/o/$org/usage', 'Usage')}
        {admin ? tab('/o/$org/audit', 'Audit') : null}
        {o.data.role === 'owner' ? tab('/o/$org/billing', 'Billing') : null}
        {o.data.role === 'owner' ? tab('/o/$org/sso', 'SSO') : null}
        {admin ? tab('/o/$org/settings', 'Settings') : null}
      </nav>
      <Outlet />
    </div>
  )
}

export function OrgProjects() {
  const { org } = useParams({ from: '/_authed/o/$org' })
  const o = useOrg(org)
  const teams = useTeams(org)
  if (teams.isLoading || !o.data) return <Spinner />
  const admin = isOrgAdmin(o.data)
  return (
    <div className="space-y-6">
      <ErrorBox error={teams.error} />
      {teams.data?.map((t) => <TeamBlock key={t.id} org={org} team={t} only={teams.data?.length === 1} />)}
      {admin ? (
        <div className="grid items-start gap-6 md:grid-cols-2">
          <TeamsBlock org={o.data} teams={teams.data ?? []} />
          <TokensBlock org={org} />
        </div>
      ) : null}
    </div>
  )
}

function TeamBlock({ org, team, only }: { org: string; team: Team; only: boolean }) {
  const projects = useProjects(org, team.slug)
  const [settings, setSettings] = useState(false)
  const [creating, setCreating] = useState(false)
  // one main button per screen: the head's "New project" is it only when this is the only list and it is not empty
  // (an empty list has its own)
  const lead = only && !!projects.data?.length
  return (
    <section className="card overflow-hidden p-0">
      <h2 className="flex flex-wrap items-center gap-2 border-b border-rule-soft px-4 py-2.5">
        <span className="panel-title min-w-0">
          <span className="font-normal text-muted">Team</span> {team.name}
        </span>
        {team.role === 'admin' ? (
          <button className="btn-bare p-1!" onClick={() => setSettings(true)} aria-label={`Settings of team ${team.name}`} title="Team settings" data-team-settings-open={team.slug}>
            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
              <circle cx="12" cy="12" r="3" />
            </svg>
          </button>
        ) : null}
        {team.role ? <Badge title="Your role in this team">{roleLabel(team.role)}</Badge> : null}
        <Badge>{visibilityLabel(team.visibility)}</Badge>
        {team.role === 'admin' ? (
          <button type="button" className={`btn btn-sm ml-auto ${lead ? 'btn-primary' : ''}`} onClick={() => setCreating(true)} data-new-project={team.slug}>
            <PlusIcon />
            New project
          </button>
        ) : null}
      </h2>
      {settings ? <TeamSettingsModal org={org} team={team} onClose={() => setSettings(false)} /> : null}
      {creating ? <NewProjectModal org={org} team={team} onClose={() => setCreating(false)} /> : null}
      <ErrorBox error={projects.error} />
      {projects.isLoading ? <div className="p-4"><SkeletonList rows={2} /></div> : null}
      {projects.data ? (
        <ul className="divide-y divide-rule-soft overflow-hidden" data-project-list={team.slug}>
          {projects.data.map((p: Project) => (
            <li key={p.id}>
              <Link to="/p/$pid" params={{ pid: p.id }} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 px-4 py-3 transition-colors hover:bg-wash">
                <span className="min-w-0">
                  <span className="block truncate font-medium">{p.name}</span>
                  <Mono className="block truncate text-xs! text-muted">{p.id}</Mono>
                </span>
                <span className="flex shrink-0 items-center gap-1.5">
                  {p.publish_via === 'cli' ? <Badge title="Releases are signed by the envfront CLI only">CLI-only</Badge> : null}
                  <span className="text-xs text-muted">{plural(p.signing_keys.filter((k) => k.status === 'active').length, 'active key')}</span>
                  <svg className="h-4 w-4 text-faint" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                    <path d="M8 5l5 5-5 5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </span>
              </Link>
            </li>
          ))}
          {projects.data.length === 0 ? (
            <li>
              <EmptyState
                title="No projects in this team yet"
                compact
                action={
                  team.role === 'admin' ? (
                    <button type="button" className={`btn btn-sm ${only ? 'btn-primary' : ''}`} onClick={() => setCreating(true)}>
                      New project
                    </button>
                  ) : undefined
                }
              >
                A project is one frontend app: its signing key, environments and releases.
              </EmptyState>
            </li>
          ) : null}
        </ul>
      ) : null}
    </section>
  )
}

/** Teams: list + create (free/team plan = the default team only, org = 25; 402 rendered by ErrorBox). */
function TeamsBlock({ org, teams }: { org: Org; teams: Team[] }) {
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [visibility, setVisibility] = useState<TeamVisibility>('org')
  const create = useApiMutation((v: { name: string; slug: string; visibility: TeamVisibility }) => api.post<Team>(`/orgs/${org.slug}/teams`, v), () => [qk.teams(org.slug), qk.org(org.slug)])
  const del = useApiMutation((t: Team) => api.del(`/orgs/${org.slug}/teams/${t.slug}`), () => [qk.teams(org.slug), qk.org(org.slug)])
  const limits = effectiveLimits(org.plan, org.limits)
  const atLimit = !isUnlimited(limits.teams) && teams.length >= limits.teams
  return (
    <section className="card" data-teams>
      <PanelHead title="Teams" count={teams.length} />
      <ul className="mt-1 mb-3 divide-y divide-rule-soft text-sm">
        {teams.map((t) => (
          <li key={t.id} className="flex items-center justify-between gap-2 py-2" data-team={t.slug}>
            <span className="min-w-0 truncate">
              <span className="font-medium">{t.name}</span> <Mono className="text-muted">/{t.slug}</Mono>
            </span>
            {t.slug !== 'default' ? (
              <button className="btn btn-sm btn-quiet btn-danger" onClick={() => confirmThen({ title: `Delete team ${t.name}?`, body: 'Its projects must be moved or deleted first. Members lose their roles in this team.', confirmLabel: 'Delete team', danger: true }, () => del.mutate(t))}>
                Delete
              </button>
            ) : (
              <Badge title="Every organization has this team; it cannot be deleted">Default</Badge>
            )}
          </li>
        ))}
      </ul>
      <ErrorBox error={del.error} />
      {atLimit ? (
        // Every org starts with its default team, which already is the single team of the free/team plans: no form, just the way out.
        <p className="text-xs leading-relaxed text-ink-2" data-teams-limit>
          {teamsNotice(org.plan, limits.teams, teams.length)}{' '}
          {org.role === 'owner' ? (
            <Link to="/o/$org/billing" params={{ org: org.slug }} search={{ checkout: undefined }} className="underline">
              Upgrade to Org
            </Link>
          ) : (
            'Ask an owner to upgrade.'
          )}
        </p>
      ) : (
        <form
          className="space-y-2"
          onSubmit={(e: FormEvent) => {
            e.preventDefault()
            create.mutate({ name, slug, visibility }, { onSuccess: () => (setName(''), setSlug('')) })
          }}
        >
          <div className="flex flex-wrap gap-2 sm:flex-nowrap">
            <input
              className="input min-w-0 flex-1 basis-40"
              placeholder="Team name"
              aria-label="team name"
              value={name}
              onChange={(e) => {
                setName(e.target.value)
                setSlug(slugify(e.target.value))
              }}
              required
            />
            <input className="input mono min-w-0 flex-1 basis-28 sm:max-w-40" placeholder="slug" aria-label="team slug" value={slug} onChange={(e) => setSlug(e.target.value)} pattern="[a-z0-9\-]+" required />
            <button className="btn" disabled={create.isPending}>
              Create
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Select<TeamVisibility> value={visibility} options={VISIBILITY_OPTIONS} onChange={setVisibility} className="w-36" aria-label="visibility of the new team" data-team-create-visibility />
            <span className="text-xs text-muted">{visibilityHint(visibility)}</span>
          </div>
        </form>
      )}
      <ErrorBox error={create.error} />
    </section>
  )
}

function TokensBlock({ org }: { org: string }) {
  const tokens = useTokens(org)
  const [name, setName] = useState('')
  const [scopes, setScopes] = useState<string[]>(['read', 'write', 'publish'])
  const [created, setCreated] = useState<Token | null>(null)
  const create = useApiMutation((v: { name: string; scopes: string[] }) => api.post<Token>(`/orgs/${org}/tokens`, v), () => [qk.tokens(org)])
  const del = useApiMutation((id: string) => api.del(`/orgs/${org}/tokens/${id}`), () => [qk.tokens(org)])
  const toggle = (s: string) => setScopes((xs) => (xs.includes(s) ? xs.filter((x) => x !== s) : [...xs, s]))
  return (
    <section className="card">
      <PanelHead
        title={
          <>
            API tokens <span className="font-normal text-muted">for the CLI and CI</span>
          </>
        }
      />
      <ErrorBox error={tokens.error} />
      <ul className="mt-1 mb-3 divide-y divide-rule-soft text-sm">
        {tokens.data?.length === 0 ? (
          <li className="py-2 text-[0.8125rem] text-muted">No tokens yet. A token lets the CLI or a CI job act for this organization.</li>
        ) : null}
        {tokens.data?.map((t) => (
          <li key={t.id} className="flex items-center justify-between gap-2 py-2">
            <span className="min-w-0">
              <span className="block truncate font-medium">{t.name}</span>
              <span className="block truncate text-xs text-muted">
                <Mono>{t.scopes.join(', ')}</Mono> · created {fmtDate(t.created_at)}
              </span>
            </span>
            <button className="btn btn-sm btn-quiet btn-danger" onClick={() => confirmThen({ title: `Revoke token ${t.name}?`, body: 'Anything using this token stops working immediately.', confirmLabel: 'Revoke', danger: true }, () => del.mutate(t.id))}>
              Revoke
            </button>
          </li>
        ))}
      </ul>
      {created?.token ? (
        <div className="mb-3 space-y-1">
          <Notice tone="warn">Copy this token now. It is shown once.</Notice>
          <Code text={created.token} />
        </div>
      ) : null}
      <form
        className="space-y-2"
        onSubmit={(e: FormEvent) => {
          e.preventDefault()
          create.mutate({ name, scopes }, { onSuccess: (t) => (setCreated(t), setName('')) })
        }}
      >
        <div className="flex gap-2">
          <input className="input" placeholder="Token name, e.g. ci-deploy" aria-label="token name" value={name} onChange={(e) => setName(e.target.value)} required />
          <button className="btn" disabled={create.isPending}>
            Create
          </button>
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs" role="group" aria-label="token scopes">
          {['read', 'write', 'publish', 'admin'].map((s) => (
            <label key={s} className="mono flex items-center gap-1.5">
              <input type="checkbox" checked={scopes.includes(s)} onChange={() => toggle(s)} /> {s}
            </label>
          ))}
        </div>
        <p className="text-xs leading-relaxed text-muted">
          <b>admin</b> lets the CLI manage keys, grants, envs and webhooks (team-admin level, capped by your real role). Org members, billing and the publish mode stay session-only.
        </p>
      </form>
      <ErrorBox error={create.error} />
    </section>
  )
}

/** Name + slug → Ed25519 key generated in the browser, self-grant wrapped for the user key, POST, open the project. */
function NewProjectForm({ org, teamSlug, onCancel }: { org: string; teamSlug: string; onCancel?: () => void }) {
  const { me } = useRouteContext({ from: '/_authed' })
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<unknown>(null)
  const hasKey = me?.user.has_user_key ?? false

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setErr(null)
    setBusy(true)
    try {
      if (!hasKey) throw new Error('Set up your user key first.')
      if (!(await ensureUnlocked())) throw new Error('Unlock required: the project signing key is wrapped for your user key in the browser.')
      const userPub = keystore.userPub()
      if (!userPub) throw new Error('locked')
      const k = generateSigningKey()
      const self_grant = await wrap(k.secret, userPub)
      const p = await api.post<Project>(`/orgs/${org}/teams/${teamSlug}/projects`, { name, slug, signing_key: { kid: k.kid, pub: k.encoded }, self_grant })
      keystore.cacheSigningKey(p.id, k)
      await navigate({ to: '/p/$pid', params: { pid: p.id } })
    } catch (e) {
      setErr(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-3" data-new-project-form>
      {!hasKey ? (
        <Notice tone="warn">
          You need a user key first.{' '}
          <Link to="/me/key" className="underline">
            Set up key
          </Link>
        </Notice>
      ) : null}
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
      <Field label="Slug">
        <input className="input mono" value={slug} onChange={(e) => setSlug(e.target.value)} pattern="[a-z0-9\-]+" required />
      </Field>
      <p className="text-xs leading-relaxed text-muted">The Ed25519 signing key is generated here, in your browser. The server receives the public key and a copy of the private key wrapped for your user key only.</p>
      <ErrorBox error={err} />
      <div className="flex justify-end gap-2">
        {onCancel ? (
          <button type="button" className="btn" onClick={onCancel} disabled={busy}>
            Cancel
          </button>
        ) : null}
        <button className="btn btn-primary" disabled={busy || !hasKey || !teamSlug} data-new-project-submit>
          {busy ? 'Generating key…' : 'Create project'}
        </button>
      </div>
    </form>
  )
}

/** Opened by a team's "New project" button: the team is the one the button belongs to. */
export function NewProjectModal({ org, team, onClose }: { org: string; team: Team; onClose: () => void }) {
  return (
    <Modal title={`New project in ${team.name}`} onClose={onClose}>
      <NewProjectForm org={org} teamSlug={team.slug} onCancel={onClose} />
    </Modal>
  )
}

/** /o/:org/new-project[?team=] — direct link; asks for the team only when the link does not name one. */
export function NewProjectPage() {
  const { org } = useParams({ from: '/_authed/o/$org/new-project' })
  const { team: teamParam } = useSearch({ from: '/_authed/o/$org/new-project' })
  const teams = useTeams(org)
  const [team, setTeam] = useState(teamParam ?? '')
  const teamSlug = team || teams.data?.[0]?.slug || ''
  const fixed = !!teamParam && (teams.data ?? []).some((t) => t.slug === teamParam)
  return (
    <div className="mx-auto max-w-lg">
      <div className="card space-y-3">
        <PanelHead title="New project" as="h1" />
        {fixed ? (
          <p className="text-sm text-ink-2">
            Team <b>{teams.data?.find((t) => t.slug === teamParam)?.name}</b>
          </p>
        ) : (
          <Field label="Team">
            <Select className="w-full" value={teamSlug} options={(teams.data ?? []).map((t) => ({ value: t.slug, label: t.name }))} onChange={setTeam} aria-label="team" data-project-team />
          </Field>
        )}
        <NewProjectForm org={org} teamSlug={teamSlug} />
      </div>
    </div>
  )
}

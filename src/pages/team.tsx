import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { api } from '@/api/client'
import { qk, useApiMutation, useMembers } from '@/api/hooks'
import type { List, Member, Team, TeamRole, TeamVisibility } from '@/api/types'
import { confirmThen } from '@/components/confirm'
import { toast } from '@/components/toast'
import { Select } from '@/components/select'
import { Badge, ErrorBox, Field, Modal, Mono, Spinner, PanelHead } from '@/components/ui'

export const TEAM_ROLES: { value: TeamRole; label: string }[] = [
  { value: 'admin', label: 'Admin' },
  { value: 'member', label: 'Member' },
  { value: 'viewer', label: 'Viewer' },
]

export const VISIBILITY_OPTIONS: { value: TeamVisibility; label: string }[] = [
  { value: 'org', label: 'Org-visible' },
  { value: 'private', label: 'Private' },
]

export function visibilityHint(v: TeamVisibility): string {
  return v === 'org' ? 'Every org member can read this team\'s projects, drafts and releases. Writing needs a team role; publishing needs a grant.' : 'Only members added here, plus org admins and the owner, can see this team.'
}

export function visibilityLabel(v: Team['visibility']): string {
  return v === 'org' ? 'org-visible' : 'private'
}

const teamMembersKey = (org: string, team: string) => ['orgs', org, 'teams', team, 'members'] as const

/**
 * Team settings (team admin or org admin): rename, visibility, and the member list — add an org member with a role,
 * change a role, remove. Org admins are shown but not editable here: their access comes from the org role.
 */
export function TeamSettingsModal({ org, team, onClose }: { org: string; team: Team; onClose: () => void }) {
  const qc = useQueryClient()
  const orgMembers = useMembers(org)
  const members = useQuery({ queryKey: teamMembersKey(org, team.slug), queryFn: () => api.get<List<Member>>(`/orgs/${org}/teams/${team.slug}/members`).then((r) => r.items) })
  const [name, setName] = useState(team.name)
  const [visibility, setVisibility] = useState<TeamVisibility>(team.visibility === 'org' ? 'org' : 'private')
  const [addUser, setAddUser] = useState('')
  const [addRole, setAddRole] = useState<TeamRole>('member')
  const inv = () => [teamMembersKey(org, team.slug), qk.members(org), qk.teams(org)]
  const save = useApiMutation((v: { name?: string; visibility?: TeamVisibility }) => api.patch<Team>(`/orgs/${org}/teams/${team.slug}`, v), () => [qk.teams(org)])
  const add = useApiMutation((v: { user_id: string; role: TeamRole }) => api.post(`/orgs/${org}/teams/${team.slug}/members`, v), inv)
  const setRole = useApiMutation((v: { user_id: string; role: TeamRole }) => api.patch(`/orgs/${org}/teams/${team.slug}/members/${v.user_id}`, { role: v.role }), inv)
  const remove = useApiMutation((user_id: string) => api.del(`/orgs/${org}/teams/${team.slug}/members/${user_id}`), inv)
  const inTeam = new Set((members.data ?? []).filter((m) => m.team_roles?.[team.id]).map((m) => m.user_id))
  const candidates = (orgMembers.data ?? []).filter((m) => !inTeam.has(m.user_id))
  const dirty = name.trim() !== team.name || visibility !== (team.visibility === 'org' ? 'org' : 'private')
  const submitSettings = (e: FormEvent) => {
    e.preventDefault()
    save.mutate({ name: name.trim() !== team.name ? name.trim() : undefined, visibility }, { onSuccess: () => toast('Team saved') })
  }
  return (
    <Modal title={`Team ${team.name}`} onClose={onClose}>
      <div className="space-y-4" data-team-settings={team.slug}>
        <form onSubmit={submitSettings} className="space-y-3">
          <Field label="Name">
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} />
          </Field>
          <Field label="Visibility" hint={visibilityHint(visibility)}>
            <Select<TeamVisibility> value={visibility} options={VISIBILITY_OPTIONS} onChange={setVisibility} className="w-44" aria-label="team visibility" data-team-visibility />
          </Field>
          <ErrorBox error={save.error} />
          <div className="flex items-center justify-between">
            <span className="text-xs text-muted">
              <Mono>/{team.slug}</Mono> {team.slug === 'default' ? <Badge>Default</Badge> : null}
            </span>
            <button className="btn btn-primary" disabled={!dirty || save.isPending} data-team-save>
              {save.isPending ? 'Saving…' : save.isSuccess && !dirty ? 'Saved' : 'Save'}
            </button>
          </div>
        </form>
        <section className="space-y-2 pt-1">
          <PanelHead as="h3" title={<>Members{members.data ? ` (${members.data.length})` : ''}</>} />
          <ErrorBox error={members.error ?? add.error ?? setRole.error ?? remove.error} />
          {members.isLoading ? <Spinner /> : null}
          <ul className="divide-y divide-rule-soft text-sm">
            {(members.data ?? []).map((m) => {
              const role = m.team_roles?.[team.id]
              return (
                <li key={m.user_id} className="flex items-center justify-between gap-2 py-1.5" data-team-member={m.email}>
                  <span className="min-w-0">
                    <span className="block truncate text-xs max-sm:break-all max-sm:whitespace-normal">{m.email}</span>
                    <span className="text-xs text-muted">{m.name}</span>
                  </span>
                  {role ? (
                    <span className="flex items-center gap-1">
                      <Select<TeamRole> value={role} options={TEAM_ROLES} onChange={(r) => setRole.mutate({ user_id: m.user_id, role: r })} className="w-28" aria-label={`role of ${m.email}`} data-team-member-role />
                      <button className="btn btn-sm btn-quiet btn-danger" onClick={() => confirmThen({ title: `Remove ${m.email} from ${team.name}?`, body: 'They keep their org membership and lose access to this team\'s projects (unless the team is org-visible).', confirmLabel: 'Remove', danger: true }, () => remove.mutate(m.user_id))} data-team-member-remove>
                        Remove
                      </button>
                    </span>
                  ) : (
                    <Badge title="Org admins and the owner have admin rights in every team">
                      Org {m.role}
                    </Badge>
                  )}
                </li>
              )
            })}
            {members.data?.length === 0 ? (
              <li className="py-2 text-[0.8125rem] text-muted">No members yet.</li>
            ) : null}
          </ul>
          {candidates.length === 0 && !orgMembers.isLoading ? (
            <p className="rounded-md border border-dashed border-rule px-3 py-2 text-xs text-muted" data-team-add-empty>
              Everyone in the org is already in this team. Invite more people on the Members page first; org admins and the owner have admin rights in every team.
            </p>
          ) : (
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(e: FormEvent) => {
              e.preventDefault()
              if (!addUser) return
              add.mutate({ user_id: addUser, role: addRole }, { onSuccess: () => setAddUser('') })
            }}
          >
            <div className="min-w-0 flex-1">
              <span className="label">Add org member</span>
              <Select value={addUser} options={[{ value: '', label: 'Select a member…' }, ...candidates.map((m) => ({ value: m.user_id, label: m.email }))]} onChange={setAddUser} className="w-full" aria-label="member to add" data-team-add-user />
            </div>
            <div>
              <span className="label">Role</span>
              <Select<TeamRole> value={addRole} options={TEAM_ROLES} onChange={setAddRole} className="w-28" aria-label="role" data-team-add-role />
            </div>
            <button className="btn" disabled={!addUser || add.isPending} data-team-add>
              {add.isPending ? 'Adding…' : 'Add'}
            </button>
          </form>
          )}
          {candidates.length ? (
            <p className="text-xs text-muted">Pick org members for this team. Org admins and the owner already have admin rights in every team.</p>
          ) : null}
        </section>
        <div className="flex justify-end">
          <button className="btn" onClick={() => void qc.invalidateQueries({ queryKey: qk.teams(org) }).then(onClose)}>
            Close
          </button>
        </div>
      </div>
    </Modal>
  )
}

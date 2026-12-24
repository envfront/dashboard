import { useMutation, useQuery, useQueryClient, type UseQueryOptions } from '@tanstack/react-query'
import { keyRev } from '@/crypto/keyRev'
import { api, ApiError, cdn } from './client'
import type { Audit, Billing, ChainItem, Draft, Env, Envelope, Grant, Invite, List, Member, Org, Project, Providers, Release, SSOConfig, Team, Token, Usage, User, UserKey, Webhook, WebhookDelivery, Wrapped } from './types'

export const qk = {
  me: ['me'] as const,
  userKey: ['me', 'user-key'] as const,
  security: ['me', 'security'] as const,
  orgs: ['orgs'] as const,
  org: (org: string) => ['orgs', org] as const,
  teams: (org: string) => ['orgs', org, 'teams'] as const,
  members: (org: string) => ['orgs', org, 'members'] as const,
  tokens: (org: string) => ['orgs', org, 'tokens'] as const,
  audit: (org: string) => ['orgs', org, 'audit'] as const,
  projects: (org: string, team: string) => ['orgs', org, 'teams', team, 'projects'] as const,
  project: (pid: string) => ['projects', pid] as const,
  grants: (pid: string) => ['projects', pid, 'grants'] as const,
  myGrants: (pid: string) => ['projects', pid, 'grants', 'me'] as const,
  envs: (pid: string) => ['projects', pid, 'envs'] as const,
  draft: (pid: string, env: string) => ['projects', pid, 'envs', env, 'draft'] as const,
  releases: (pid: string, env: string) => ['projects', pid, 'envs', env, 'releases'] as const,
  release: (pid: string, env: string, v: number) => ['projects', pid, 'envs', env, 'releases', v] as const,
  webhooks: (pid: string) => ['projects', pid, 'webhooks'] as const,
  deliveries: (pid: string, id: string) => ['projects', pid, 'webhooks', id, 'deliveries'] as const,
  providers: ['auth', 'providers'] as const,
  myTokens: ['me', 'tokens'] as const,
  billing: (org: string) => ['orgs', org, 'billing'] as const,
  invites: (org: string) => ['orgs', org, 'invites'] as const,
  usage: (org: string, from: string, to: string) => ['orgs', org, 'usage', from, to] as const,
  sso: (org: string) => ['orgs', org, 'sso'] as const,
}

export type Me = { user: User; orgs: Org[]; org_limit?: number }

/** The account as last seen: says whether the kept copy of the user key is still the right one. */
let lastUser: User | null = null

export async function fetchMe(): Promise<Me | null> {
  try {
    const me = await api.get<Me>('/me')
    lastUser = me.user
    return me
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) {
      lastUser = null
      dropUserKey()
      return null
    }
    throw e
  }
}

export const useMe = () => useQuery({ queryKey: qk.me, queryFn: fetchMe, staleTime: 60_000 })

export const useOrgs = () => useQuery({ queryKey: qk.orgs, queryFn: () => api.get<List<Org>>('/orgs').then((r) => r.items) })
export const useOrg = (org: string) => useQuery({ queryKey: qk.org(org), queryFn: () => api.get<Org>(`/orgs/${org}`) })
export const useTeams = (org: string) => useQuery({ queryKey: qk.teams(org), queryFn: () => api.get<List<Team>>(`/orgs/${org}/teams`).then((r) => r.items) })
export const useMembers = (org: string, opts?: Partial<UseQueryOptions<Member[]>>) =>
  useQuery({ queryKey: qk.members(org), queryFn: () => api.get<List<Member>>(`/orgs/${org}/members`).then((r) => r.items), ...opts })
export const useTokens = (org: string) => useQuery({ queryKey: qk.tokens(org), queryFn: () => api.get<List<Token>>(`/orgs/${org}/tokens`).then((r) => r.items) })
export const useAudit = (org: string) => useQuery({ queryKey: qk.audit(org), queryFn: () => api.get<List<Audit>>(`/orgs/${org}/audit?limit=50`).then((r) => r.items) })
export const useProjects = (org: string, team: string) =>
  useQuery({ queryKey: qk.projects(org, team), queryFn: () => api.get<List<Project>>(`/orgs/${org}/teams/${team}/projects`).then((r) => r.items) })
export const useProject = (pid: string) => useQuery({ queryKey: qk.project(pid), queryFn: () => api.get<Project>(`/projects/${pid}`) })
export const useGrants = (pid: string) => useQuery({ queryKey: qk.grants(pid), queryFn: () => api.get<List<Grant>>(`/projects/${pid}/grants`).then((r) => r.items) })
export const useEnvs = (pid: string) => useQuery({ queryKey: qk.envs(pid), queryFn: () => api.get<List<Env>>(`/projects/${pid}/envs`).then((r) => r.items) })
export const useDraft = (pid: string, env: string) => useQuery({ queryKey: qk.draft(pid, env), queryFn: () => api.get<Draft>(`/projects/${pid}/envs/${env}/draft`) })
export const useReleases = (pid: string, env: string) =>
  useQuery({ queryKey: qk.releases(pid, env), queryFn: () => api.get<List<Release>>(`/projects/${pid}/envs/${env}/releases?limit=50`).then((r) => r.items) })
export const useRelease = (pid: string, env: string, version: number) =>
  useQuery({ queryKey: qk.release(pid, env, version), queryFn: () => api.get<Release>(`/projects/${pid}/envs/${env}/releases/${version}`), enabled: version > 0 })

export const useWebhooks = (pid: string) => useQuery({ queryKey: qk.webhooks(pid), queryFn: () => api.get<List<Webhook>>(`/projects/${pid}/webhooks`).then((r) => r.items) })
export const useDeliveries = (pid: string, id: string) =>
  useQuery({
    queryKey: qk.deliveries(pid, id),
    queryFn: () => api.get<List<WebhookDelivery>>(`/projects/${pid}/webhooks/${id}/deliveries`).then((r) => r.items),
    enabled: id !== '',
    refetchInterval: 5000,
  })
export const useProviders = () =>
  useQuery({
    queryKey: qk.providers,
    queryFn: () => api.get<Providers>('/auth/providers').then((r) => r.items).catch(() => [] as string[]),
    staleTime: 5 * 60_000,
  })
export const useBilling = (org: string) =>
  useQuery({
    queryKey: qk.billing(org),
    queryFn: () => api.get<Billing>(`/orgs/${org}/billing`),
    retry: false,
  })
export const useInvites = (org: string, enabled = true) =>
  useQuery({ queryKey: qk.invites(org), queryFn: () => api.get<List<Invite>>(`/orgs/${org}/invites`).then((r) => r.items), enabled })
export const useUsage = (org: string, from: string, to: string) =>
  useQuery({ queryKey: qk.usage(org, from, to), queryFn: () => api.get<Usage>(`/orgs/${org}/usage?from=${from}&to=${to}`) })
export const useSSO = (org: string, enabled = true) =>
  useQuery({ queryKey: qk.sso(org), queryFn: () => api.get<SSOConfig>(`/orgs/${org}/sso`), enabled, retry: false })
export const useMyTokens = () => useQuery({ queryKey: qk.myTokens, queryFn: () => api.get<List<Token>>('/me/tokens').then((r) => r.items) })

const USER_KEY = 'envfront:user-key'

export type UserKeyInfo = { pub: string; kdf: UserKey['kdf']; has_recovery: boolean }
/** What the key page shows; the encrypted key itself takes a confirmation, see fetchUserKey. */
export const fetchUserKeyInfo = () => api.get<UserKeyInfo>('/me/user-key/info')

/**
 * The encrypted user key. The server hands it out only after a recent proof of identity, because whoever has it can try
 * passphrases on their own machine. This browser keeps its copy (still encrypted) until sign-out, so publishing asks for
 * the passphrase and nothing else. key_rev in /me is a hash of the blob: a changed passphrase makes the copy useless.
 */
export async function fetchUserKey(): Promise<UserKey> {
  const kept = keptUserKey()
  if (kept && lastUser?.key_rev && keyRev(kept) === lastUser.key_rev) return kept
  const blob = await api.get<UserKey>('/me/user-key')
  try {
    localStorage.setItem(USER_KEY, JSON.stringify(blob))
  } catch {
    /* private mode: asked again next time */
  }
  return blob
}

function keptUserKey(): UserKey | null {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY) ?? 'null') as UserKey | null
  } catch {
    return null
  }
}

export function dropUserKey(): void {
  try {
    localStorage.removeItem(USER_KEY)
  } catch {
    /* nothing kept */
  }
}
export const fetchMyGrants = (pid: string) => api.get<List<{ kid: string; wrapped: Wrapped }>>(`/projects/${pid}/grants/me`).then((r) => r.items)
export const fetchUserPub = (userId: string) => api.get<{ user_id: string; pub: string }>(`/users/${userId}/pubkey`)

export async function fetchChain(pid: string, env: string): Promise<ChainItem[]> {
  const items: ChainItem[] = []
  let from = 1
  for (let i = 0; i < 100; i++) {
    const page = await cdn.get<{ items: ChainItem[]; next_from: number | null }>(`/v1/p/${pid}/${env}/chain?from=${from}&limit=500`)
    items.push(...page.items)
    if (!page.next_from || page.items.length === 0) break
    from = page.next_from
  }
  return items
}

export function useInvalidate() {
  const qc = useQueryClient()
  return (...keys: readonly (readonly unknown[])[]) => Promise.all(keys.map((k) => qc.invalidateQueries({ queryKey: k })))
}

export function useApiMutation<TVars, TRes = unknown>(fn: (vars: TVars) => Promise<TRes>, invalidate?: (vars: TVars, res: TRes) => readonly (readonly unknown[])[]) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: async (res, vars) => {
      if (invalidate) await Promise.all(invalidate(vars, res).map((k) => qc.invalidateQueries({ queryKey: k })))
    },
  })
}

export type PublishVars = { pid: string; env: string; envelope: Envelope }

// Mirrors plan/10-api-contract.md
export type OAuthLink = { provider: string }
export type User = { id: string; email: string; name: string; has_user_key: boolean; has_password?: boolean; two_factor?: boolean; key_rev?: string; oauth?: OAuthLink[]; email_verified?: boolean; created_at: string }
export type OrgKind = 'personal' | 'team' | 'org'
export type OrgRole = 'owner' | 'admin' | 'member'
export type TeamRole = 'admin' | 'member' | 'viewer'
export type Plan = 'free' | 'team' | 'org'
/** Server-side limits (10-api-contract.md M3). 0 or negative = unlimited (assumption, see README). */
export type Limits = {
  members: number
  teams: number
  projects: number
  envs_per_project: number
  payload_bytes: number
  sse: number
  webhooks: number
  poll_min_s: number
  release_retention_days: number
  audit_retention_days: number
}
export type BillingStatus = 'none' | 'active' | 'trialing' | 'past_due' | 'read_only' | 'canceled'
export type OrgBillingInfo = { status: BillingStatus; current_period_end?: string | null; cancel_at_period_end?: boolean; grace_until?: string | null }
export type Org = { id: string; slug: string; name: string; kind: OrgKind; plan: Plan; role: OrgRole; created_at: string; limits?: Limits; billing?: OrgBillingInfo; require_two_factor?: boolean }
export type UsageTotals = { requests: number; sse_peak: number; bytes: number }
export type Billing = {
  enabled?: boolean
  plan: Plan
  status: BillingStatus
  current_period_end?: string | null
  cancel_at_period_end?: boolean
  interval?: 'month' | 'year' | ''
  /** Plan and interval that start with the next period (a scheduled downgrade). */
  pending_plan?: Plan | ''
  pending_interval?: 'month' | 'year' | ''
  /** There is a live subscription: plans are changed (POST billing/change), not bought again. */
  subscribed?: boolean
  grace_until?: string | null
  seats?: number
  limits?: Limits
  usage_month?: UsageTotals
  /** ENVFRONT_DEV_PLAN_SWITCH: plan buttons switch the plan directly (no checkout). */
  dev_plan_switch?: boolean
}
export type Invite = {
  id: string
  org_id: string
  email: string
  role: 'admin' | 'member'
  team_id?: string | null
  team_role?: TeamRole | null
  invited_by: string
  expires_at: string
  accepted_at?: string | null
  created_at: string
  accept_url?: string // only on create, shown once
}
export type InvitePreview = { org: { name: string; slug: string }; email: string; role: 'admin' | 'member'; invited_by_name: string; expires_at: string }
export type UsageItem = { day: string; project_id: string; requests: number; sse_peak: number; bytes: number }
export type Usage = { items: UsageItem[]; totals: UsageTotals }
export type SSOConfig = {
  enabled: boolean
  issuer: string
  client_id: string
  domains: string[]
  enforce: boolean
  auto_provision_role: 'member' | 'admin'
  /** Server-only fields (GET): DNS TXT domain verification state. */
  verified_domains?: string[]
  verify_token?: string
  dns_record_name?: string
  dns_record_value?: string
  client_secret_set?: boolean
  /** GET only: the callback URL to register at the IdP. */
  redirect_uri?: string
}
export type SSOLookup = { org_slug: string; enabled: boolean }
export type TeamVisibility = 'org' | 'private'
export type Team = { id: string; org_id: string; slug: string; name: string; role: TeamRole | null; visibility?: TeamVisibility | '' }
export type Member = { user_id: string; email: string; name: string; role: OrgRole; team_roles: Record<string, TeamRole>; has_user_key: boolean; two_factor?: boolean }
export type SigningKeyInfo = { kid: string; pub: string; status: 'active' | 'retired'; created_at: string; created_by: string; grants?: number }
export type ProjectSettings = { origins: string[]; sse_enabled: boolean; default_expires_days: number }
export type Project = {
  id: string
  org_id: string
  team_id: string
  slug: string
  name: string
  signing_keys: SigningKeyInfo[]
  active_kid: string
  publish_via: 'dashboard' | 'cli'
  settings: ProjectSettings
  created_at: string
}
export type Grant = { id: string; project_id: string; kid: string; user_id: string; email: string; granted_by: string; created_at: string }
export type Env = {
  id: string
  project_id: string
  slug: string
  name: string
  latest_version: number
  latest_hash: string
  latest_expires_at?: number | null
  protected: boolean
  created_at: string
}
export type Draft = { values: Record<string, string>; base_version: number; updated_by: string; updated_at: string }
export type Envelope = { payload: string; sig: string; kid: string }
export type Release = {
  id: string
  version: number
  hash: string
  prev: string | null
  kid: string
  size: number
  published_by: string
  created_at: string
  issued_at?: number
  expires_at?: number | null
  envelope?: Envelope
}
export type UserKey = {
  pub: string
  salt: string
  kdf: { m: number; t: number; p: number }
  nonce: string
  priv_enc: string
  recovery_nonce?: string
  recovery_priv_enc?: string
}
export type Wrapped = { epk: string; nonce: string; ct: string }
export type Token = { id: string; name: string; scopes: string[]; project_ids: string[]; last_used_at: string | null; expires_at: string | null; created_at: string; token?: string }
export type Audit = { id: string; actor: { type: string; id: string }; action: string; target: { type: string; id: string }; meta: Record<string, unknown>; ip: string; ts: string }
export type ChainItem = { version: number; hash: string; prev: string | null; kid: string; sig: string; issued_at: number; payload?: string }
export type List<T> = { items: T[]; next_cursor?: string | null }
export type WebhookEvent = 'release.published'
export type Webhook = {
  id: string
  project_id: string
  url: string
  events: WebhookEvent[]
  active: boolean
  kind: 'generic' | 'slack'
  secret_set: boolean
  created_at: string
  last_status: number | null
  last_delivered_at: string | null
  secret?: string // only on create/rotate, shown once
}
export type WebhookDelivery = {
  id: string
  webhook_id: string
  event: string
  status: number
  attempt: number
  duration_ms: number
  error: string
  created_at: string
  next_retry_at: string | null
}
export type Providers = { items: string[] }
/** GET/POST /me/user-key/reset (M4b): what a user-key reset does to each project the user can sign for. */
export type KeyResetProject = {
  project_id: string
  name: string
  org_id: string
  kids: string[]
  active_kid: string
  remaining_signers: number
  needs_rotation: boolean
  publish_via: 'dashboard' | 'cli'
}
export type KeyResetImpact = { has_user_key: boolean; grants: number; projects: KeyResetProject[]; needs_rotation: number }
export type KeyResetResult = { grants_removed: number; projects: KeyResetProject[]; needs_rotation: number }
/** POST/GET /me/limit-requests (M4b): a per-account cap raise waiting for an operator. */
export type LimitRequest = { id: string; kind: 'orgs'; current: number; requested: number; reason?: string; status: 'pending' | 'approved' | 'rejected'; note?: string; created_at: string; resolved_at?: string | null }
export const LIMIT_CHOICES = [15, 50, 200, 1000] as const

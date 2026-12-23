// Plan catalogue (08-tenancy-plans.md). The server's `limits` object wins when present; this table is the
// fallback and the source for the "Delivery requests / month" quota the server does not report.
import type { Limits, Plan } from '@/api/types'

export const UNLIMITED = 0

export type PlanInfo = {
  id: Plan
  name: string
  tagline: string
  /** USD per month; null = not priced yet ("TBD"). */
  price: { month: number | null; year: number | null }
  limits: Limits
  requestsPerMonth: number // 0 = unlimited (docs/limits.md; backend plan.RequestsMonth)
  features: string[]
}

export const PLANS: PlanInfo[] = [
  {
    id: 'free',
    name: 'Free',
    tagline: 'Personal projects. Full end-to-end signing, no credit card.',
    price: { month: 0, year: 0 },
    limits: { members: 1, teams: 1, projects: 3, envs_per_project: 2, payload_bytes: 64 * 1024, sse: 100, webhooks: 3, poll_min_s: 60, release_retention_days: 30, audit_retention_days: 7 },
    requestsPerMonth: 500_000,
    features: ['E2E signing, chain, audit', 'CLI-only mode', 'Webhooks (3)'],
  },
  {
    id: 'team',
    name: 'Team',
    tagline: 'One team, invite up to 10 people, longer history.',
    price: { month: 29, year: 290 },
    limits: { members: 10, teams: 1, projects: 20, envs_per_project: 5, payload_bytes: 256 * 1024, sse: 5000, webhooks: 10, poll_min_s: 15, release_retention_days: 365, audit_retention_days: 90 },
    requestsPerMonth: 10_000_000,
    features: ['Everything in Free', 'Email invites', 'Custom domain delivery', '1 year release history'],
  },
  {
    id: 'org',
    name: 'Org',
    tagline: 'Many teams, SSO, unlimited history.',
    price: { month: 99, year: 990 },
    limits: { members: 100, teams: 25, projects: 100, envs_per_project: 20, payload_bytes: 256 * 1024, sse: 50_000, webhooks: 50, poll_min_s: 5, release_retention_days: UNLIMITED, audit_retention_days: 365 },
    requestsPerMonth: 0,
    features: ['Everything in Team', 'Up to 25 teams and 100 members', 'SSO (OIDC)', 'Audit export, 1 year+'],
  },
]

export function planInfo(id: Plan): PlanInfo {
  return PLANS.find((p) => p.id === id) ?? PLANS[0]!
}

export function isUnlimited(n: number | undefined | null): boolean {
  return n === undefined || n === null || n <= UNLIMITED
}

/**
 * Teams block copy. Every org is created with its `default` team, which already uses the single team of the
 * free and team plans, so the create form is pointless there: explain instead of letting a 402 happen.
 */
export function teamsNotice(plan: Plan, teamLimit: number | undefined | null, count: number): string | null {
  if (isUnlimited(teamLimit) || count < teamLimit!) return null
  if (teamLimit === 1) return `The ${planInfo(plan).name} plan includes one team, and the default team is it. Projects live there; the Org plan adds separate teams with their own members and projects.`
  return `The ${planInfo(plan).name} plan allows ${teamLimit} teams and all of them exist.`
}

export function fmtLimit(n: number | undefined | null): string {
  return isUnlimited(n) ? 'unlimited' : fmtNum(n!)
}

export function fmtNum(n: number): string {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 1) + 'M'
  if (n >= 1_000) return (n / 1_000).toFixed(n % 1_000 === 0 ? 0 : 1) + 'k'
  return String(n)
}

export function fmtBytes(n: number): string {
  if (n >= 1024 * 1024 * 1024) return (n / 1024 / 1024 / 1024).toFixed(1) + ' GB'
  if (n >= 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + ' MB'
  if (n >= 1024) return (n / 1024).toFixed(n % 1024 === 0 ? 0 : 1) + ' KB'
  return n + ' B'
}

export function fmtPrice(p: number | null, interval: 'month' | 'year'): string {
  if (p === null) return 'TBD'
  if (p === 0) return '$0'
  return `$${p}/${interval === 'month' ? 'mo' : 'yr'}`
}

/** Plan card price: the big number is always per month; yearly shows the effective monthly rate and the billed total. */
export function priceLine(p: PlanInfo, interval: 'month' | 'year'): { amount: string; unit: string; note: string } {
  const m = p.price.month
  const y = p.price.year
  if (m === null || y === null) return { amount: 'TBD', unit: '', note: 'pricing not final' }
  if (m === 0 && y === 0) return { amount: '$0', unit: '', note: 'free forever, no card' }
  if (interval === 'month') return { amount: `$${m}`, unit: '/mo', note: 'billed monthly' }
  return { amount: `$${Math.round(y / 12)}`, unit: '/mo', note: `$${y} billed yearly` }
}

/** Percentage saved by paying yearly (0 when there is nothing to save). */
export function yearlySavings(p: PlanInfo): number {
  const m = p.price.month
  const y = p.price.year
  if (!m || y === null) return 0
  return Math.max(0, Math.round((1 - y / (m * 12)) * 100))
}

/** Effective limits: server values when present, else the catalogue. */
export function effectiveLimits(plan: Plan, server?: Limits | null): Limits {
  return server ?? planInfo(plan).limits
}

export type Gauge = { label: string; used: number; limit: number; pct: number | null; over: boolean }

export function gauge(label: string, used: number, limit: number | undefined | null): Gauge {
  if (isUnlimited(limit)) return { label, used, limit: UNLIMITED, pct: null, over: false }
  const pct = Math.min(100, Math.round((used / limit!) * 100))
  return { label, used, limit: limit!, pct, over: used >= limit! }
}

/** Human message for the two 402 codes (10-api-contract.md M3). */
export function planLimitMessage(code: string, plan: Plan): string {
  if (code === 'billing_read_only') return 'This organization is read-only because its subscription is unpaid. Delivery keeps running; publishing and creating new things are paused until billing is fixed.'
  if (code === 'plan_limit') return plan === 'org' ? 'The Org plan limit was reached. It is the largest self-serve plan; we raise limits on request.' : `The ${planInfo(plan).name} plan limit was reached.`
  return code
}

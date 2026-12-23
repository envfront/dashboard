// Human labels for the enums the API returns. The raw value stays in data-* attributes and tooltips; people read these.
import type { BillingStatus, OrgKind, OrgRole, Plan, TeamRole } from '@/api/types'

export const PLAN_LABEL: Record<Plan, string> = { free: 'Free', team: 'Team', org: 'Org' }
export const KIND_LABEL: Record<OrgKind, string> = { personal: 'Personal', team: 'Team', org: 'Organization' }
export const KIND_HINT: Record<OrgKind, string> = {
  personal: 'Your own account organization',
  team: 'One team of people',
  org: 'Many teams under one organization',
}
export const ROLE_LABEL: Record<OrgRole | TeamRole, string> = { owner: 'Owner', admin: 'Admin', member: 'Member', viewer: 'Viewer' }

export const planLabel = (p: Plan | string): string => PLAN_LABEL[p as Plan] ?? cap(p)
export const kindLabel = (k: OrgKind | string): string => KIND_LABEL[k as OrgKind] ?? cap(k)
export const roleLabel = (r: string | null | undefined): string => (r ? (ROLE_LABEL[r as OrgRole] ?? cap(r)) : '—')

export type StatusTone = 'zinc' | 'green' | 'amber' | 'red' | 'blue'
export type StatusLabel = { label: string; tone: StatusTone; hint: string }

/**
 * Subscription state next to a plan name. `none` means there is no Stripe subscription: normal on Free (nothing to
 * show), and on a paid plan it means the plan was set by hand (operator or dev switch) rather than bought.
 */
export function billingStatusLabel(status: BillingStatus | undefined | null, plan: Plan): StatusLabel | null {
  switch (status) {
    case 'active':
      return { label: 'Active', tone: 'green', hint: 'Subscription is paid and active' }
    case 'trialing':
      return { label: 'Trial', tone: 'blue', hint: 'Trial period; the first charge is at the end of it' }
    case 'past_due':
      return { label: 'Past due', tone: 'amber', hint: 'The last payment failed; everything works during the grace period' }
    case 'read_only':
      return { label: 'Read-only', tone: 'red', hint: 'Unpaid: delivery keeps running, publishing and invites are paused' }
    case 'canceled':
      return { label: 'Canceled', tone: 'zinc', hint: 'Subscription canceled; paid features end with the period' }
    case 'none':
    case undefined:
    case null:
      return plan === 'free' ? null : { label: 'No subscription', tone: 'zinc', hint: 'This plan was set without a subscription (operator or dev switch); nothing is charged' }
  }
}

function cap(s: string): string {
  return s ? s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' ') : s
}

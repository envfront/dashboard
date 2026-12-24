// Pure helpers for the billing page.
import type { BillingStatus, Plan } from '@/api/types'
import { fmtPrice, planInfo } from './plans'

export type Banner = { tone: 'info' | 'warn' | 'ok'; title: string; body: string } | null

export function statusBanner(status: BillingStatus | undefined, opts: { graceUntil?: string | null; periodEnd?: string | null; cancelAtPeriodEnd?: boolean } = {}): Banner {
  const when = (s?: string | null) => (s ? new Date(s).toLocaleDateString() : 'the end of the period')
  switch (status) {
    case 'active':
      if (opts.cancelAtPeriodEnd) return { tone: 'warn', title: 'Cancels at period end', body: `Your plan stays active until ${when(opts.periodEnd)}, then the organization returns to Free.` }
      return { tone: 'ok', title: 'Subscription active', body: opts.periodEnd ? `Renews on ${when(opts.periodEnd)}.` : 'Thanks for supporting envfront.' }
    case 'trialing':
      return { tone: 'info', title: 'Trial', body: `Trial ends ${when(opts.periodEnd)}.` }
    case 'past_due':
      return { tone: 'warn', title: 'Payment failed', body: `Everything still works until ${when(opts.graceUntil)}. Update the payment method in the billing portal to avoid read-only mode.` }
    case 'read_only':
      return { tone: 'warn', title: 'Read-only: subscription unpaid', body: 'Delivery to your apps keeps running. Publishing, invites and creating resources are paused until payment succeeds.' }
    case 'canceled':
      return { tone: 'info', title: 'Subscription canceled', body: `Paid features end on ${when(opts.periodEnd)}. Existing resources are kept.` }
    case 'none':
    case undefined:
      return null
  }
}

export type CheckoutReturn = 'success' | 'cancel' | null

export function checkoutReturn(v: unknown): CheckoutReturn {
  return v === 'success' || v === 'cancel' ? v : null
}

export function checkoutReturnMessage(r: CheckoutReturn): { tone: 'ok' | 'info'; text: string } | null {
  if (r === 'success') return { tone: 'ok', text: 'Checkout complete. The plan updates as soon as the payment webhook arrives (usually within seconds); refresh if it has not yet.' }
  if (r === 'cancel') return { tone: 'info', text: 'Checkout canceled. Nothing was charged.' }
  return null
}

export type Interval = 'month' | 'year'
export type PlanChange = { plan: Plan; interval: Interval }
export type ChangeResult = PlanChange & { applied: 'now' | 'period_end' | 'kept' }

/** Same rule as the api: more (Team → Org, or monthly → yearly on the same plan) starts now; less waits for the period end. */
export function changesNow(from: PlanChange, to: PlanChange): boolean {
  if (from.plan !== to.plan) return to.plan === 'org'
  return from.interval !== 'year' && to.interval === 'year'
}

const every = (i: Interval) => (i === 'year' ? 'yearly' : 'monthly')
export const changeName = (c: PlanChange) => `${planInfo(c.plan).name}, billed ${every(c.interval)}`

/** What the confirmation says before a live subscription is changed: when it starts and when money moves. */
export function changeConfirm(from: PlanChange, to: PlanChange, periodEnd?: string | null): { title: string; body: string; confirmLabel: string } {
  // Polar adds tax to the price or includes it, by the customer's country
  const price = `${fmtPrice(planInfo(to.plan).price[to.interval], to.interval)} (plus tax in some countries)`
  const name = planInfo(to.plan).name
  if (changesNow(from, to)) {
    return {
      title: `Change to ${changeName(to)}?`,
      body: `It starts right away. Your saved payment method is charged now for the price difference: ${price}, less what is left of the period you already paid for.`,
      confirmLabel: from.plan === to.plan ? 'Pay and switch' : `Pay and upgrade to ${name}`,
    }
  }
  const when = periodEnd ? new Date(periodEnd).toLocaleDateString() : 'the end of the period'
  return {
    title: `Change to ${changeName(to)}?`,
    body: `Nothing is charged now. ${changeName(from)} stays until ${when}, then the subscription renews at ${price}.${from.plan === 'org' && to.plan === 'team' ? ' Existing resources are kept; creating more is held to the Team limits.' : ''}`,
    confirmLabel: 'Schedule the change',
  }
}

export function changeDone(r: ChangeResult, periodEnd?: string | null): string {
  if (r.applied === 'now') return `The organization is on ${changeName(r)} now.`
  if (r.applied === 'kept') return `The organization stays on ${changeName(r)}.`
  return `${changeName(r)} starts on ${periodEnd ? new Date(periodEnd).toLocaleDateString() : 'the next renewal'}.`
}

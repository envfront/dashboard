// Pure helpers for the billing page.
import type { BillingStatus } from '@/api/types'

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

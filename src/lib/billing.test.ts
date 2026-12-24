import { describe, expect, test } from 'bun:test'
import { changeConfirm, changeDone, changesNow, checkoutReturn, checkoutReturnMessage, statusBanner } from './billing'

describe('billing helpers', () => {
  test('banners per status', () => {
    expect(statusBanner('none')).toBeNull()
    expect(statusBanner(undefined)).toBeNull()
    expect(statusBanner('active')?.tone).toBe('ok')
    expect(statusBanner('active', { cancelAtPeriodEnd: true })?.title).toContain('Cancels')
    expect(statusBanner('past_due', { graceUntil: '2026-12-01T00:00:00Z' })?.body).toContain(new Date('2026-12-01T00:00:00Z').toLocaleDateString())
    expect(statusBanner('read_only')?.tone).toBe('warn')
    expect(statusBanner('canceled')?.title).toContain('canceled')
  })
  test('checkout return', () => {
    expect(checkoutReturn('success')).toBe('success')
    expect(checkoutReturn('x')).toBeNull()
    expect(checkoutReturnMessage('cancel')?.text).toContain('canceled')
    expect(checkoutReturnMessage(null)).toBeNull()
  })
  test('plan change: more starts now, less at the period end', () => {
    const teamM = { plan: 'team', interval: 'month' } as const
    const teamY = { plan: 'team', interval: 'year' } as const
    const orgM = { plan: 'org', interval: 'month' } as const
    expect(changesNow(teamM, orgM)).toBe(true)
    expect(changesNow(teamY, orgM)).toBe(true)
    expect(changesNow(teamM, teamY)).toBe(true)
    expect(changesNow(teamY, teamM)).toBe(false)
    expect(changesNow(orgM, teamY)).toBe(false)
  })
  test('plan change: the question says when money moves', () => {
    const end = '2027-01-20T00:00:00Z'
    const up = changeConfirm({ plan: 'team', interval: 'month' }, { plan: 'org', interval: 'year' }, end)
    expect(up.title).toBe('Change to Org, billed yearly?')
    expect(up.body).toContain('charged now')
    expect(up.body).toContain('$990/yr')
    expect(up.confirmLabel).toBe('Pay and upgrade to Org')
    const down = changeConfirm({ plan: 'org', interval: 'month' }, { plan: 'team', interval: 'month' }, end)
    expect(down.body).toContain('Nothing is charged now')
    expect(down.body).toContain('$29/mo')
    expect(down.body).toContain(new Date(end).toLocaleDateString())
    expect(down.body).toContain('Team limits')
    expect(changeDone({ plan: 'team', interval: 'month', applied: 'period_end' }, end)).toContain('starts on')
    expect(changeDone({ plan: 'org', interval: 'month', applied: 'kept' })).toContain('stays on Org')
  })
})

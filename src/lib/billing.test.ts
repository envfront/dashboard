import { describe, expect, test } from 'bun:test'
import { checkoutReturn, checkoutReturnMessage, statusBanner } from './billing'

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
})

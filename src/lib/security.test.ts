import { describe, expect, test } from 'bun:test'
import { ApiError } from '@/api/client'
import { cleanRecoveryCode, freshFor, orderMethods, proofError, reauth } from './security'

describe('second factors', () => {
  test('methods: strongest first, passkeys only where they work', () => {
    expect(orderMethods(['key', 'recovery', 'totp', 'passkey'], true)).toEqual(['passkey', 'totp', 'recovery', 'key'])
    expect(orderMethods(['recovery', 'passkey'], false)).toEqual(['recovery'])
  })
  test('recovery codes as typed', () => {
    expect(cleanRecoveryCode('ABCD efgh-2345_67ab')).toBe('abcd-efgh-2345-67ab')
    expect(cleanRecoveryCode('abcde')).toBe('abcd-e')
    expect(cleanRecoveryCode('abcd')).toBe('abcd')
    expect(cleanRecoveryCode('abcd-efgh-2345-67ab-more')).toBe('abcd-efgh-2345-67ab')
  })
  test('errors in words', () => {
    expect(proofError(new ApiError(429, 'totp_locked', 'x'))).toContain('paused')
    expect(proofError(new DOMException('', 'AbortError'))).toBe('')
    expect(proofError(new ApiError(500, 'boom', 'message'))).toBe('message')
  })
  test('a proof about to run out does not start a form', () => {
    const now = Date.parse('2026-12-24T10:00:00Z')
    expect(freshFor(null, now)).toBe(false)
    expect(freshFor('2026-12-24T10:04:00Z', now)).toBe(false)
    expect(freshFor('2026-12-24T10:06:00Z', now)).toBe(true)
  })
  test('everyone who waits gets the same answer', async () => {
    let seen = 0
    const stop = reauth.subscribe(() => seen++)
    const a = reauth.ask()
    const b = reauth.ask()
    expect(reauth.isOpen()).toBe(true)
    reauth.done(true)
    expect(await Promise.all([a, b])).toEqual([true, true])
    expect(reauth.isOpen()).toBe(false)
    expect(seen).toBe(3)
    stop()
  })
})

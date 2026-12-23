import { describe, expect, test } from 'bun:test'
import { ApiError } from '@/api/client'
import { unverifiedHint, verifyMessage, verifyStateFromError } from './verify'

describe('email verification helpers', () => {
  test('maps API errors to states', () => {
    expect(verifyStateFromError(new ApiError(410, 'verify_expired', 'x'))).toBe('expired')
    expect(verifyStateFromError(new ApiError(404, 'not_found', 'x'))).toBe('invalid')
    expect(verifyStateFromError(new ApiError(500, 'internal', 'x'))).toBe('error')
    expect(verifyStateFromError(new Error('boom'))).toBe('error')
  })
  test('messages exist for every state', () => {
    for (const s of ['pending', 'ok', 'expired', 'invalid', 'error'] as const) expect(verifyMessage(s).length).toBeGreaterThan(5)
  })
  test('email_unverified hint', () => {
    expect(unverifiedHint(new ApiError(403, 'email_unverified', 'forbidden'))).toMatch(/Verify your email/)
    expect(unverifiedHint(new ApiError(403, 'insufficient_role', 'forbidden'))).toBeNull()
  })
})

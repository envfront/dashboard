import { describe, expect, test } from 'bun:test'
import { ApiError } from '@/api/client'
import { changePasswordMessage, passwordProblem, resetMessage, resetStateFromError } from './password'

describe('password helpers', () => {
  test('client-side rule mirrors the server (8..1024) and the confirm field', () => {
    expect(passwordProblem('short')).toMatch(/at least 8/)
    expect(passwordProblem('x'.repeat(1025))).toMatch(/too long/)
    expect(passwordProblem('long-enough-1', 'long-enough-2')).toMatch(/do not match/)
    expect(passwordProblem('long-enough-1', 'long-enough-1')).toBeNull()
    expect(passwordProblem('long-enough-1')).toBeNull()
  })
  test('maps reset API errors to states', () => {
    expect(resetStateFromError(new ApiError(410, 'reset_expired', 'x'))).toBe('expired')
    expect(resetStateFromError(new ApiError(404, 'not_found', 'x'))).toBe('invalid')
    expect(resetStateFromError(new ApiError(500, 'internal', 'x'))).toBe('error')
    expect(resetStateFromError(new Error('boom'))).toBe('error')
  })
  test('messages exist for every terminal state', () => {
    for (const s of ['ok', 'expired', 'invalid', 'error'] as const) expect(resetMessage(s).length).toBeGreaterThan(10)
    expect(resetMessage('form')).toBe('')
  })
  test('change password errors', () => {
    expect(changePasswordMessage(new ApiError(403, 'bad_credentials', 'x'))).toMatch(/current password/)
    expect(changePasswordMessage(new ApiError(403, 'session_required', 'x'))).toMatch(/API token/)
    expect(changePasswordMessage(new ApiError(400, 'validation', 'password too long'))).toBe('validation: password too long')
    expect(changePasswordMessage(new Error('net'))).toBe('net')
  })
})

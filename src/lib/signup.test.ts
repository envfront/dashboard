import { describe, expect, test } from 'bun:test'
import { ApiError } from '@/api/client'
import { cleanCode, resendWait, signupErrorMessage, signupErrorStep } from './signup'

describe('signup', () => {
  test('cleanCode keeps up to six digits', () => {
    expect(cleanCode('123 456')).toBe('123456')
    expect(cleanCode('12-34-56-78')).toBe('123456')
    expect(cleanCode('abc')).toBe('')
  })
  test('resendWait counts whole seconds down to zero', () => {
    expect(resendWait(61_000, 1_000)).toBe(60)
    expect(resendWait(1_500, 1_000)).toBe(1)
    expect(resendWait(1_000, 5_000)).toBe(0)
  })
  test('an expired ticket goes back to the email step', () => {
    expect(signupErrorStep(new ApiError(410, 'signup_expired', 'x'))).toBe('email')
    expect(signupErrorStep(new ApiError(400, 'invalid_code', 'x'))).toBeNull()
    expect(signupErrorStep(new Error('x'))).toBeNull()
  })
  test('messages for the sign-up error codes', () => {
    expect(signupErrorMessage(new ApiError(400, 'invalid_code', 'wrong code'))).toContain('not right')
    expect(signupErrorMessage(new ApiError(410, 'code_expired', 'too many wrong codes; send a new one'))).toContain('Too many')
    expect(signupErrorMessage(new ApiError(410, 'code_expired', 'this code has expired; send a new one'))).toContain('expired')
    expect(signupErrorMessage(new ApiError(400, 'validation', 'password must be at least 8 characters'))).toBeNull()
    expect(signupErrorMessage('boom')).toBeNull()
  })
})

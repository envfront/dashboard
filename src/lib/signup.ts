import { ApiError } from '@/api/client'

/** Sign-up steps: the address is proven with a mailed code before the account exists. */
export type SignupStep = { at: 'email' } | { at: 'code'; email: string } | { at: 'details'; email: string; ticket: string }

/** Keeps the digits of what was typed or pasted ("123 456", "123-456"), at most 6. */
export function cleanCode(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, 6)
}

/** Seconds left before another code may be sent (the API allows one a minute). */
export function resendWait(resendAt: number, now: number): number {
  return Math.max(0, Math.ceil((resendAt - now) / 1000))
}

/** Where an API error sends the sign-up form: back to the email step when what it proved is gone. */
export function signupErrorStep(e: unknown): 'email' | null {
  return e instanceof ApiError && e.code === 'signup_expired' ? 'email' : null
}

/** Human text for the codes of the sign-up endpoints; null = show the API message. */
export function signupErrorMessage(e: unknown): string | null {
  if (!(e instanceof ApiError)) return null
  switch (e.code) {
    case 'invalid_code':
      return 'That code is not right. Check the latest email from envfront and try again.'
    case 'code_expired':
      return e.message.startsWith('too many') ? 'Too many wrong codes. Send a new code and use the latest email.' : 'This code has expired. Send a new one.'
    case 'signup_expired':
      return 'The email check expired (30 minutes). Enter your email again to get a new code.'
    case 'rate_limited':
      return 'A code was sent less than a minute ago. Check your inbox and spam folder, or wait a moment.'
    case 'mail_failed':
      return 'We could not send the email just now. Try again in a moment.'
    default:
      return null
  }
}

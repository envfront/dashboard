import { ApiError } from '@/api/client'

export type VerifyState = 'pending' | 'ok' | 'expired' | 'invalid' | 'error'

/** Maps the result of POST /auth/verify to a UI state. */
export function verifyStateFromError(e: unknown): VerifyState {
  if (e instanceof ApiError) {
    if (e.code === 'verify_expired' || e.status === 410) return 'expired'
    if (e.status === 404) return 'invalid'
  }
  return 'error'
}

export function verifyMessage(state: VerifyState): string {
  switch (state) {
    case 'pending':
      return 'Verifying your email…'
    case 'ok':
      return 'Your email is verified.'
    case 'expired':
      return 'This verification link has expired. Request a new one from the banner after logging in.'
    case 'invalid':
      return 'This verification link is invalid or was already used.'
    default:
      return 'Verification failed. Please try again.'
  }
}

/** 403 email_unverified → human hint. */
export function unverifiedHint(e: unknown): string | null {
  if (e instanceof ApiError && e.code === 'email_unverified') {
    return 'Verify your email address first: check your inbox for the verification link, or use "Resend" in the banner at the top.'
  }
  return null
}

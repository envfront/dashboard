import { ApiError } from '@/api/client'

export const MIN_PASSWORD = 8

/** Client-side mirror of the server rule (8..1024) plus the confirm check. Returns an error message or null. */
export function passwordProblem(pw: string, confirm?: string): string | null {
  if (pw.length < MIN_PASSWORD) return `Password must be at least ${MIN_PASSWORD} characters`
  if (pw.length > 1024) return 'Password is too long'
  if (confirm !== undefined && pw !== confirm) return 'Passwords do not match'
  return null
}

export type ResetState = 'form' | 'busy' | 'ok' | 'expired' | 'invalid' | 'error'

/** Maps the result of POST /auth/password/reset to a UI state. */
export function resetStateFromError(e: unknown): ResetState {
  if (e instanceof ApiError) {
    if (e.code === 'reset_expired' || e.status === 410) return 'expired'
    if (e.status === 404) return 'invalid'
  }
  return 'error'
}

export function resetMessage(state: ResetState): string {
  switch (state) {
    case 'ok':
      return 'Your password was changed and every other session was logged out. Log in with the new password.'
    case 'expired':
      return 'This reset link has expired (links last one hour). Request a new one.'
    case 'invalid':
      return 'This reset link is invalid or was already used. Request a new one.'
    case 'error':
      return 'Could not reset the password. Please try again.'
    default:
      return ''
  }
}

/** POST /me/password error → message. */
export function changePasswordMessage(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.code === 'bad_credentials') return 'The current password is incorrect.'
    if (e.code === 'session_required') return 'Changing the password needs a browser session, not an API token.'
    return `${e.code}: ${e.message}`
  }
  return e instanceof Error ? e.message : String(e)
}

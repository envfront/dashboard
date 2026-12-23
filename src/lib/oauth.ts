import { safeNext } from './safeNext'
/** Start URL for the server-side OAuth flow. `apiUrl` already ends with /v1. */
export function oauthStartUrl(apiUrl: string, provider: string, next: string): string {
  const safeNextPath = safeNext(next, '/')
  return `${apiUrl}/auth/oauth/${encodeURIComponent(provider)}?next=${encodeURIComponent(safeNextPath)}`
}

export const PROVIDER_LABEL: Record<string, string> = { google: 'Google', github: 'GitHub' }

export function providerLabel(p: string): string {
  return PROVIDER_LABEL[p] ?? p.charAt(0).toUpperCase() + p.slice(1)
}

export function oauthErrorMessage(code: string): string {
  switch (code) {
    case 'email_unverified':
      return 'The email address at the provider is not verified. Verify it there, or sign up with email and password.'
    case 'access_denied':
    case 'oauth_denied':
      return 'Login was cancelled at the provider.'
    case 'state_invalid':
    case 'state_expired':
      return 'The login attempt expired or was tampered with. Please try again.'
    case 'provider_disabled':
      return 'This login provider is not enabled on this server.'
    default:
      return `Login with the provider failed (${code}). Please try again.`
  }
}

import { safeNext } from './safeNext'
/** SSO (OIDC) helpers. `apiUrl` already ends with /v1. */
export function ssoStartUrl(apiUrl: string, orgSlug: string, next: string): string {
  const safeNextPath = safeNext(next, '/')
  return `${apiUrl}/auth/sso/${encodeURIComponent(orgSlug)}/start?next=${encodeURIComponent(safeNextPath)}`
}

export function emailDomain(email: string): string {
  const at = email.lastIndexOf('@')
  return at < 0 ? '' : email.slice(at + 1).trim().toLowerCase()
}

/** Parse a comma/space/newline separated domain list into unique, lowercase, valid-looking domains. */
export function parseDomains(input: string): string[] {
  const out: string[] = []
  for (const raw of input.split(/[\s,;]+/)) {
    const d = raw.trim().toLowerCase().replace(/^@/, '')
    if (!d) continue
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(d)) continue
    if (!out.includes(d)) out.push(d)
  }
  return out
}

export function isValidIssuer(s: string): boolean {
  try {
    const u = new URL(s)
    return u.protocol === 'https:' || (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1'))
  } catch {
    return false
  }
}

export function ssoErrorMessage(code: string): string | null {
  switch (code) {
    case 'sso_required':
      return 'Your organization requires single sign-on for this email domain. Use "Continue with SSO".'
    case 'sso_domain_not_allowed':
      return 'The email returned by your identity provider is not in a domain allowed by the organization.'
    case 'sso_disabled':
      return 'SSO is not enabled for this organization.'
    case 'sso_discovery_failed':
      return 'Could not reach the identity provider (OIDC discovery failed). Ask your organization owner to check the issuer URL.'
    default:
      return null
  }
}

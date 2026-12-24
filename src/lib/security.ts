// Second factors and confirming again: types, words, and the one place that asks "is it still you?".
import { ApiError, api } from '@/api/client'
import { KeysError } from '@/crypto/keys'
import { passkeyError } from './webauthn'

export type Method = 'passkey' | 'totp' | 'recovery' | 'key' | 'password' | 'google' | 'github' | 'sso'
export type Reauth = { methods: Method[]; sso_org?: string; fresh_until: string | null; mail_needed: boolean }
export type Passkey = { id: string; realm: '' | 'console'; name: string; synced: boolean; created_at: string; last_used_at: string | null }
export type Security = {
  two_factor: boolean
  enabled_at: string | null
  totp: { created_at: string } | null
  recovery_codes: { left: number; created_at: string | null } | null
  /** The recovery key of the envfront key: there is one, and the owner made it a second factor. */
  recovery_key: { available: boolean; accepted: boolean }
  passkeys: Passkey[]
  passkeys_available: boolean
  has_password: boolean
  reauth: Reauth
}
export type Pending = { methods: Method[]; expires_at: string; next?: string }

/** What the link to a method says. */
export function methodLabel(m: Method): string {
  switch (m) {
    case 'passkey':
      return 'Use a passkey'
    case 'totp':
      return 'Use a code from your authenticator app'
    case 'recovery':
      return 'Use a recovery code'
    case 'key':
      return 'Use the recovery key of your envfront key'
    case 'password':
      return 'Use your password'
    case 'google':
      return 'Sign in with Google again'
    case 'github':
      return 'Sign in with GitHub again'
    case 'sso':
      return 'Sign in with SSO again'
  }
}

const ORDER: Method[] = ['passkey', 'totp', 'password', 'google', 'github', 'sso', 'recovery', 'key']

/** Strongest and quickest first; a passkey only where the browser can use one. */
export function orderMethods(methods: Method[], passkeys: boolean): Method[] {
  return ORDER.filter((m) => methods.includes(m) && (m !== 'passkey' || passkeys))
}

/** A recovery code as it is typed: letters and digits 2-7, in fours. */
export function cleanRecoveryCode(raw: string): string {
  const s = raw.toLowerCase().replace(/[^a-z2-7]/g, '').slice(0, 16)
  return s.replace(/(.{4})(?=.)/g, '$1-')
}

/** Errors of the factor endpoints in words; '' = say nothing (the person closed something themselves). */
export function proofError(e: unknown): string {
  const p = passkeyError(e)
  if (p !== null) return p
  if (e instanceof KeysError) return e.code === 'bad_format' ? 'A recovery key has 32 characters, shown in groups of four.' : 'This recovery key does not open your key.'
  if (e instanceof ApiError) {
    switch (e.code) {
      case 'invalid_code':
        return 'That code is not right, or was already used.'
      case 'totp_locked':
        return 'Too many wrong codes. Codes from the app are paused for a while; use a passkey or a recovery code.'
      case 'passkey_failed':
        return 'The passkey was not accepted. Try again.'
      case 'unknown_passkey':
        return 'This passkey was removed from your envfront account. Log in another way.'
      case 'invalid_key':
        return 'This recovery key does not open your key.'
      case 'bad_credentials':
        return 'Wrong password.'
      case 'code_expired':
        return 'This code has expired. Send a new one.'
      case 'login_expired':
        return 'This sign-in has expired. Start again.'
      case 'sso_required':
        return 'Your organization requires single sign-on. Use "Continue with SSO".'
      case 'rate_limited':
        return 'Too many attempts. Wait a moment, then try again.'
      default:
        return e.message
    }
  }
  return e instanceof Error ? e.message : String(e)
}

// Asking again ---------------------------------------------------------------
// The API answers 403 reauth_required when an action needs a proof from the last 15 minutes. The client then asks here,
// and repeats the request once it has one. <ReauthHost/> (in the Layout) draws the question.

let open = false
let waiting: ((ok: boolean) => void)[] = []
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

/** Whether a proof from the last 15 minutes still lasts long enough to fill in a form. */
export const freshFor = (until: string | null, now: number, minutes = 5) => until !== null && Date.parse(until) - now > minutes * 60_000

/** Asks now rather than at the end of a form: for an account without a password, confirming leaves the page. */
export async function confirmFirst(): Promise<boolean> {
  const r = await api.get<Reauth>('/me/reauth')
  return freshFor(r.fresh_until, Date.now()) || reauth.ask()
}

export const reauth = {
  subscribe(cb: () => void) {
    listeners.add(cb)
    return () => {
      listeners.delete(cb)
    }
  },
  isOpen: () => open,
  /** Resolves true once the person has confirmed, false when they closed the question. */
  ask(): Promise<boolean> {
    open = true
    emit()
    return new Promise((resolve) => waiting.push(resolve))
  },
  done(ok: boolean) {
    const w = waiting
    waiting = []
    open = false
    emit()
    for (const r of w) r(ok)
  },
}

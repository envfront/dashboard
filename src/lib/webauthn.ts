// Passkeys in the browser. The API speaks the JSON form of WebAuthn (base64url for bytes); these are the two
// conversions and the errors in words. PublicKeyCredential.parse…FromJSON / toJSON would do it too, but Safari before
// 18.4 and older Firefox lack them, and some extensions that provide passkeys return objects without toJSON.
import { b64url, b64urlDecode } from '@/crypto/util'

type Descriptor = { id: string; type: 'public-key'; transports?: AuthenticatorTransport[] }
export type CreationOptions = { publicKey: Omit<PublicKeyCredentialCreationOptions, 'challenge' | 'user' | 'excludeCredentials'> & { challenge: string; user: { id: string; name: string; displayName: string }; excludeCredentials?: Descriptor[] } }
export type RequestOptions = { publicKey: Omit<PublicKeyCredentialRequestOptions, 'challenge' | 'allowCredentials'> & { challenge: string; allowCredentials?: Descriptor[] } }

const bytes = (s: string) => b64urlDecode(s.replace(/=+$/, '')) as Uint8Array<ArrayBuffer>
const text = (b: ArrayBuffer | null | undefined) => (b ? b64url(new Uint8Array(b)) : undefined)
const descriptors = (list?: Descriptor[]) => list?.map((d) => ({ ...d, id: bytes(d.id) }))

export function creationOptions(o: CreationOptions): PublicKeyCredentialCreationOptions {
  const p = o.publicKey
  return { ...p, challenge: bytes(p.challenge), user: { ...p.user, id: bytes(p.user.id) }, excludeCredentials: descriptors(p.excludeCredentials) }
}

export function requestOptions(o: RequestOptions): PublicKeyCredentialRequestOptions {
  const p = o.publicKey
  return { ...p, challenge: bytes(p.challenge), allowCredentials: descriptors(p.allowCredentials) }
}

export function passkeysSupported(): boolean {
  return typeof window !== 'undefined' && window.isSecureContext && typeof window.PublicKeyCredential === 'function' && !!navigator.credentials
}

/** Whether the browser can offer passkeys in the autofill list of the email field. */
export async function autofillSupported(): Promise<boolean> {
  try {
    return passkeysSupported() && !!(await PublicKeyCredential.isConditionalMediationAvailable?.())
  } catch {
    return false
  }
}

/** Results of extensions as JSON: bytes (a PRF output) never leave the browser. */
function extensions(c: PublicKeyCredential): Record<string, unknown> {
  const r = c.getClientExtensionResults() as { credProps?: unknown; prf?: { enabled?: boolean } }
  const out: Record<string, unknown> = {}
  if (r.credProps) out.credProps = r.credProps
  if (typeof r.prf?.enabled === 'boolean') out.prf = { enabled: r.prf.enabled }
  return out
}

const head = (c: PublicKeyCredential) => ({ id: c.id, rawId: text(c.rawId), type: c.type, authenticatorAttachment: c.authenticatorAttachment ?? undefined, clientExtensionResults: extensions(c) })

export async function createPasskey(o: CreationOptions): Promise<unknown> {
  const c = (await navigator.credentials.create({ publicKey: creationOptions(o) })) as PublicKeyCredential | null
  if (!c) throw new DOMException('no credential', 'NotAllowedError')
  const r = c.response as AuthenticatorAttestationResponse
  return { ...head(c), response: { clientDataJSON: text(r.clientDataJSON), attestationObject: text(r.attestationObject), transports: r.getTransports?.() ?? [] } }
}

export async function getPasskey(o: RequestOptions, more?: { mediation?: CredentialMediationRequirement; signal?: AbortSignal }): Promise<unknown> {
  const c = (await navigator.credentials.get({ publicKey: requestOptions(o), ...more })) as PublicKeyCredential | null
  if (!c) throw new DOMException('no credential', 'NotAllowedError')
  const r = c.response as AuthenticatorAssertionResponse
  return { ...head(c), response: { clientDataJSON: text(r.clientDataJSON), authenticatorData: text(r.authenticatorData), signature: text(r.signature), userHandle: text(r.userHandle) } }
}

/** Tell the browser that a passkey is gone here, so it stops offering it (where supported). */
export function forgetPasskey(o: RequestOptions, credential: unknown): void {
  const signal = (globalThis.PublicKeyCredential as unknown as { signalUnknownCredential?: (x: { rpId: string; credentialId: string }) => Promise<void> } | undefined)?.signalUnknownCredential
  const id = (credential as { id?: string })?.id
  if (signal && id && o.publicKey.rpId) void signal.call(PublicKeyCredential, { rpId: o.publicKey.rpId, credentialId: id }).catch(() => {})
}

/** What went wrong, in words; null when it is not an error of the browser's passkey dialog. */
export function passkeyError(e: unknown): string | null {
  if (!(e instanceof DOMException)) return null
  switch (e.name) {
    case 'NotAllowedError':
      return 'The passkey dialog was closed or timed out. Try again.'
    case 'InvalidStateError':
      return 'This device or password manager already holds a passkey for your account.'
    case 'SecurityError':
      return 'Passkeys do not work on this address.'
    case 'NotSupportedError':
      return 'This device cannot create the kind of passkey we need.'
    case 'AbortError':
      return ''
    default:
      return `The browser could not use a passkey (${e.name}).`
  }
}

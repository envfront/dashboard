// Mirror of bundle/keys. Keep in sync; vectors/keys.json is the contract.
import { x25519 } from '@noble/curves/ed25519.js'
import { argon2idAsync } from '@noble/hashes/argon2.js'
import { hkdf } from '@noble/hashes/hkdf.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { b64url, b64urlDecode, base32Decode, base32Encode, concat, randomBytes, utf8 } from './util'

export const USER_KEY_AAD = 'envfront/userkey/v1'
export const GRANT_INFO = 'envfront/grant/v1'
export const RECOVERY_INFO = 'envfront/recovery/v1'
export const SALT_LEN = 16
export const NONCE_LEN = 12
export const KEY_LEN = 32
export const RECOVERY_KEY_BYTES = 20 // -> 32 base32 chars

export type KDFParams = { m: number; t: number; p: number }
export const DEFAULT_KDF: KDFParams = { m: 64 * 1024, t: 3, p: 1 }

export type UserKeyBlob = {
  pub: string
  salt: string
  kdf: KDFParams
  nonce: string
  priv_enc: string
  recovery_nonce?: string
  recovery_priv_enc?: string
}

export type Wrapped = { epk: string; nonce: string; ct: string }

export class KeysError extends Error {
  constructor(
    public code: 'decrypt_failed' | 'bad_format',
    message?: string,
  ) {
    super(message ? `${code}: ${message}` : code)
    this.name = 'KeysError'
  }
}

export function generateX25519(): { priv: Uint8Array; pub: Uint8Array } {
  const priv = x25519.utils.randomSecretKey()
  return { priv, pub: x25519.getPublicKey(priv) }
}

export function publicFromPrivate(priv: Uint8Array): Uint8Array {
  return x25519.getPublicKey(priv)
}

export async function deriveKEK(passphrase: string, salt: Uint8Array, p: KDFParams): Promise<Uint8Array> {
  return argon2idAsync(utf8(passphrase), salt, { t: p.t, m: p.m, p: p.p, dkLen: KEY_LEN })
}

async function aesKey(raw: Uint8Array): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', raw as BufferSource, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])
}

async function seal(key: Uint8Array, nonce: Uint8Array, pt: Uint8Array, aad: string): Promise<Uint8Array> {
  const k = await aesKey(key)
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce as BufferSource, additionalData: utf8(aad) as BufferSource, tagLength: 128 }, k, pt as BufferSource)
  return new Uint8Array(ct)
}

async function open(key: Uint8Array, nonce: Uint8Array, ct: Uint8Array, aad: string): Promise<Uint8Array> {
  const k = await aesKey(key)
  try {
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce as BufferSource, additionalData: utf8(aad) as BufferSource, tagLength: 128 }, k, ct as BufferSource)
    return new Uint8Array(pt)
  } catch {
    throw new KeysError('decrypt_failed')
  }
}

function dec(s: string | undefined, what: string): Uint8Array {
  if (typeof s !== 'string') throw new KeysError('bad_format', `${what} missing`)
  try {
    return b64urlDecode(s)
  } catch {
    throw new KeysError('bad_format', `${what} base64url`)
  }
}

export async function encryptUserKey(
  priv: Uint8Array,
  pub: Uint8Array,
  passphrase: string,
  recovery: string | null,
  p: KDFParams = DEFAULT_KDF,
): Promise<UserKeyBlob> {
  if (priv.length !== KEY_LEN || pub.length !== KEY_LEN) throw new KeysError('bad_format', 'keys must be 32 bytes')
  const salt = randomBytes(SALT_LEN)
  const nonce = randomBytes(NONCE_LEN)
  const kek = await deriveKEK(passphrase, salt, p)
  const ct = await seal(kek, nonce, priv, USER_KEY_AAD)
  const out: UserKeyBlob = { pub: b64url(pub), salt: b64url(salt), kdf: { ...p }, nonce: b64url(nonce), priv_enc: b64url(ct) }
  if (recovery) {
    const rkek = recoveryKEK(recovery, salt)
    const rnonce = randomBytes(NONCE_LEN)
    const rct = await seal(rkek, rnonce, priv, USER_KEY_AAD)
    out.recovery_nonce = b64url(rnonce)
    out.recovery_priv_enc = b64url(rct)
  }
  return out
}

export async function decryptUserKey(b: UserKeyBlob, passphrase: string): Promise<Uint8Array> {
  const salt = dec(b.salt, 'salt')
  const nonce = dec(b.nonce, 'nonce')
  const ct = dec(b.priv_enc, 'priv_enc')
  const kek = await deriveKEK(passphrase, salt, b.kdf)
  return open(kek, nonce, ct, USER_KEY_AAD)
}

export async function decryptUserKeyRecovery(b: UserKeyBlob, recovery: string): Promise<Uint8Array> {
  if (!b.recovery_priv_enc) throw new KeysError('bad_format', 'no recovery copy')
  const salt = dec(b.salt, 'salt')
  const nonce = dec(b.recovery_nonce, 'recovery_nonce')
  const ct = dec(b.recovery_priv_enc, 'recovery_priv_enc')
  return open(recoveryKEK(recovery, salt), nonce, ct, USER_KEY_AAD)
}

export function newRecoveryKey(): string {
  return base32Encode(randomBytes(RECOVERY_KEY_BYTES))
}

export function normalizeRecoveryKey(s: string): string {
  return s.toUpperCase().replace(/[^A-Z2-7]/g, '')
}

export function formatRecoveryKey(s: string): string {
  const n = normalizeRecoveryKey(s)
  const parts: string[] = []
  for (let i = 0; i < n.length; i += 4) parts.push(n.slice(i, i + 4))
  return parts.join('-')
}

export function recoveryKEK(recovery: string, salt: Uint8Array): Uint8Array {
  const n = normalizeRecoveryKey(recovery)
  let ikm: Uint8Array
  try {
    ikm = base32Decode(n)
  } catch {
    throw new KeysError('bad_format', 'recovery key')
  }
  if (n.length !== 32 || ikm.length !== RECOVERY_KEY_BYTES) throw new KeysError('bad_format', 'recovery key')
  return hkdf(sha256, ikm, salt, utf8(RECOVERY_INFO), KEY_LEN)
}

function grantKey(shared: Uint8Array, epk: Uint8Array, recipientPub: Uint8Array): Uint8Array {
  const info = concat(utf8(GRANT_INFO), epk, recipientPub)
  return hkdf(sha256, shared, undefined, info, KEY_LEN)
}

export async function wrap(secret: Uint8Array, recipientPub: Uint8Array): Promise<Wrapped> {
  if (recipientPub.length !== KEY_LEN) throw new KeysError('bad_format', 'recipient pub')
  const esk = x25519.utils.randomSecretKey()
  const epk = x25519.getPublicKey(esk)
  const shared = x25519.getSharedSecret(esk, recipientPub)
  const key = grantKey(shared, epk, recipientPub)
  const nonce = randomBytes(NONCE_LEN)
  const ct = await seal(key, nonce, secret, GRANT_INFO)
  return { epk: b64url(epk), nonce: b64url(nonce), ct: b64url(ct) }
}

export async function unwrap(g: Wrapped, recipientPriv: Uint8Array): Promise<Uint8Array> {
  const epk = dec(g.epk, 'epk')
  const nonce = dec(g.nonce, 'nonce')
  const ct = dec(g.ct, 'ct')
  if (recipientPriv.length !== KEY_LEN) throw new KeysError('bad_format', 'recipient priv')
  if (epk.length !== KEY_LEN) throw new KeysError('bad_format', 'epk')
  const shared = x25519.getSharedSecret(recipientPriv, epk)
  const key = grantKey(shared, epk, x25519.getPublicKey(recipientPriv))
  return open(key, nonce, ct, GRANT_INFO)
}

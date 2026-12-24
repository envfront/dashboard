// Proof that this person holds their envfront user key, without showing it: the server seals a random secret to the
// public key, the browser opens it and answers with an HMAC under that secret (internal/auth/recovery.go).
// Its own domain, so the server cannot pass a wrapped signing key off as a challenge and have it opened here.
import { x25519 } from '@noble/curves/ed25519.js'
import { hkdf } from '@noble/hashes/hkdf.js'
import { hmac } from '@noble/hashes/hmac.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { decryptUserKeyRecovery, publicFromPrivate, KEY_LEN, KeysError } from './keys'
import { b64url, b64urlDecode, concat, utf8 } from './util'

export const PROOF_INFO = 'envfront/2fa-proof/v1'

export type KeyChallenge = { epk: string; nonce: string; ct: string }
/** The server leaves out the copy under the passphrase: only the recovery key opens this one. */
export type KeyOptions = { challenge: KeyChallenge; pub: string; salt: string; recovery_nonce: string; recovery_priv_enc: string }

export async function answerChallenge(c: KeyChallenge, priv: Uint8Array): Promise<string> {
  const epk = b64urlDecode(c.epk)
  const shared = x25519.getSharedSecret(priv, epk)
  const raw = hkdf(sha256, shared, undefined, concat(utf8(PROOF_INFO), epk, publicFromPrivate(priv)), KEY_LEN)
  const key = await crypto.subtle.importKey('raw', raw as BufferSource, 'AES-GCM', false, ['decrypt'])
  let secret: ArrayBuffer
  try {
    secret = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64urlDecode(c.nonce) as BufferSource, additionalData: utf8(PROOF_INFO) as BufferSource }, key, b64urlDecode(c.ct) as BufferSource)
  } catch {
    throw new KeysError('decrypt_failed')
  }
  return b64url(hmac(sha256, new Uint8Array(secret), utf8(PROOF_INFO + '/answer')))
}

/** Opens the user key with the recovery key, answers, and wipes it. */
export async function proveWithRecoveryKey(o: KeyOptions, recoveryKey: string): Promise<string> {
  const priv = await decryptUserKeyRecovery({ pub: o.pub, salt: o.salt, kdf: { m: 0, t: 0, p: 0 }, nonce: '', priv_enc: '', recovery_nonce: o.recovery_nonce, recovery_priv_enc: o.recovery_priv_enc }, recoveryKey)
  try {
    return await answerChallenge(o.challenge, priv)
  } finally {
    priv.fill(0)
  }
}

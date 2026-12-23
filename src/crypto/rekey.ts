// Key passphrase change: decrypt with the old passphrase, re-encrypt with the new one (+ a new recovery key).
// The X25519 keypair does not change, so every grant wrapped for this user keeps working.
import { b64url, b64urlDecode, equalBytes } from './util'
import { DEFAULT_KDF, decryptUserKey, decryptUserKeyRecovery, encryptUserKey, publicFromPrivate, type KDFParams, type UserKeyBlob } from './keys'

export type Rekeyed = { blob: UserKeyBlob; priv: Uint8Array }

export async function reencryptUserKey(old: UserKeyBlob, oldPassphrase: string, newPassphrase: string, newRecovery: string, kdf: KDFParams = DEFAULT_KDF): Promise<Rekeyed> {
  const priv = await decryptUserKey(old, oldPassphrase)
  const pub = publicFromPrivate(priv)
  if (!equalBytes(pub, b64urlDecode(old.pub))) throw new Error('user key blob is inconsistent: public key does not match the private key')
  const blob = await encryptUserKey(priv, pub, newPassphrase, newRecovery, kdf)
  if (blob.pub !== b64url(pub)) throw new Error('re-encryption changed the public key')
  return { blob, priv }
}

/** Forgot passphrase: the recovery key decrypts the user key, a new passphrase (+ a new recovery key) re-encrypts it. Same keypair. */
export async function recoverUserKey(old: UserKeyBlob, recoveryKey: string, newPassphrase: string, newRecovery: string, kdf: KDFParams = DEFAULT_KDF): Promise<Rekeyed> {
  const priv = await decryptUserKeyRecovery(old, recoveryKey)
  const pub = publicFromPrivate(priv)
  if (!equalBytes(pub, b64urlDecode(old.pub))) throw new Error('user key blob is inconsistent: public key does not match the private key')
  const blob = await encryptUserKey(priv, pub, newPassphrase, newRecovery, kdf)
  if (blob.pub !== b64url(pub)) throw new Error('re-encryption changed the public key')
  return { blob, priv }
}

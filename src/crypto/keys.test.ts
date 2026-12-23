import { describe, expect, test } from 'bun:test'
import vectors from './vectors/keys.json'
import { KeysError, decryptUserKey, decryptUserKeyRecovery, encryptUserKey, formatRecoveryKey, generateX25519, newRecoveryKey, publicFromPrivate, unwrap, wrap, type UserKeyBlob, type Wrapped } from './keys'
import { b64url, hex, hexDecode } from './util'

const v = vectors as {
  user_key: { passphrase: string; recovery_key: string; priv_hex: string; blob: UserKeyBlob }
  grant: { recipient_priv_hex: string; recipient_pub_hex: string; secret_hex: string; grant: Wrapped }
}

describe('vectors (Go interop)', () => {
  test('user key decrypts with passphrase (argon2id 64MiB)', async () => {
    const priv = await decryptUserKey(v.user_key.blob, v.user_key.passphrase)
    expect(hex(priv)).toBe(v.user_key.priv_hex)
    expect(b64url(publicFromPrivate(priv))).toBe(v.user_key.blob.pub)
  }, 60_000)

  test('wrong passphrase fails', async () => {
    await expect(decryptUserKey(v.user_key.blob, 'nope')).rejects.toBeInstanceOf(KeysError)
  }, 60_000)

  test('user key decrypts with recovery key', async () => {
    const priv = await decryptUserKeyRecovery(v.user_key.blob, v.user_key.recovery_key)
    expect(hex(priv)).toBe(v.user_key.priv_hex)
  })

  test('grant unwraps', async () => {
    expect(hex(publicFromPrivate(hexDecode(v.grant.recipient_priv_hex)))).toBe(v.grant.recipient_pub_hex)
    const secret = await unwrap(v.grant.grant, hexDecode(v.grant.recipient_priv_hex))
    expect(hex(secret)).toBe(v.grant.secret_hex)
  })
})

describe('round trips', () => {
  const light = { m: 8 * 1024, t: 1, p: 1 }

  test('encrypt -> decrypt (passphrase + recovery)', async () => {
    const { priv, pub } = generateX25519()
    const rec = newRecoveryKey()
    expect(rec.length).toBe(32)
    expect(formatRecoveryKey(rec).length).toBe(39)
    const blob = await encryptUserKey(priv, pub, 'correct horse', rec, light)
    expect(hex(await decryptUserKey(blob, 'correct horse'))).toBe(hex(priv))
    expect(hex(await decryptUserKeyRecovery(blob, formatRecoveryKey(rec).toLowerCase()))).toBe(hex(priv))
    await expect(decryptUserKey(blob, 'wrong')).rejects.toBeInstanceOf(KeysError)
  })

  test('wrap -> unwrap', async () => {
    const { priv, pub } = generateX25519()
    const secret = new Uint8Array(32).fill(7)
    const g = await wrap(secret, pub)
    expect(hex(await unwrap(g, priv))).toBe(hex(secret))
    const other = generateX25519()
    await expect(unwrap(g, other.priv)).rejects.toBeInstanceOf(KeysError)
  })
})

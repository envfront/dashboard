import { describe, expect, test } from 'bun:test'
import { answerChallenge, proveWithRecoveryKey } from './keyProof'
import { encryptUserKey, generateX25519, newRecoveryKey, publicFromPrivate, wrap } from './keys'
import { b64url, b64urlDecode } from './util'
import v from './vectors/key-proof.json'

describe('proof of the user key', () => {
  test('answers a challenge made by the Go side', async () => {
    const priv = b64urlDecode(v.priv)
    expect(b64url(publicFromPrivate(priv))).toBe(v.pub)
    expect(await answerChallenge(v.challenge, priv)).toBe(v.answer)
  })
  test('another key opens nothing', async () => {
    await expect(answerChallenge(v.challenge, generateX25519().priv)).rejects.toThrow('decrypt_failed')
  })
  test('a wrapped signing key is not a challenge', async () => {
    const { priv, pub } = generateX25519()
    await expect(answerChallenge(await wrap(new Uint8Array(32).fill(7), pub), priv)).rejects.toThrow('decrypt_failed')
  })
  test('the recovery key is enough, a wrong one is not', async () => {
    const priv = b64urlDecode(v.priv)
    const recovery = newRecoveryKey()
    const blob = await encryptUserKey(priv, publicFromPrivate(priv), 'a passphrase', recovery, { m: 8 * 1024, t: 1, p: 1 })
    const o = { challenge: v.challenge, pub: blob.pub, salt: blob.salt, recovery_nonce: blob.recovery_nonce!, recovery_priv_enc: blob.recovery_priv_enc! }
    expect(await proveWithRecoveryKey(o, recovery)).toBe(v.answer)
    await expect(proveWithRecoveryKey(o, newRecoveryKey())).rejects.toThrow('decrypt_failed')
    await expect(proveWithRecoveryKey(o, 'nonsense')).rejects.toThrow('bad_format')
  })
})

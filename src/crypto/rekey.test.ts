import { describe, expect, test } from 'bun:test'
import vectors from './vectors/keys.json'
import { KeysError, decryptUserKey, decryptUserKeyRecovery, newRecoveryKey, type UserKeyBlob } from './keys'
import { recoverUserKey, reencryptUserKey } from './rekey'
import { hex } from './util'

const v = vectors as { user_key: { passphrase: string; recovery_key: string; priv_hex: string; blob: UserKeyBlob } }
const light = { m: 8 * 1024, t: 1, p: 1 }

describe('passphrase change', () => {
  test('old passphrase in, new passphrase + recovery out, same keypair', async () => {
    const rec = newRecoveryKey()
    const { blob, priv } = await reencryptUserKey(v.user_key.blob, v.user_key.passphrase, 'brand-new-passphrase', rec, light)
    expect(hex(priv)).toBe(v.user_key.priv_hex)
    expect(blob.pub).toBe(v.user_key.blob.pub)
    expect(blob.priv_enc).not.toBe(v.user_key.blob.priv_enc)
    expect(hex(await decryptUserKey(blob, 'brand-new-passphrase'))).toBe(v.user_key.priv_hex)
    expect(hex(await decryptUserKeyRecovery(blob, rec))).toBe(v.user_key.priv_hex)
    await expect(decryptUserKey(blob, v.user_key.passphrase)).rejects.toBeInstanceOf(KeysError)
  }, 60_000)

  test('wrong old passphrase fails before anything is uploaded', async () => {
    await expect(reencryptUserKey(v.user_key.blob, 'wrong', 'x'.repeat(12), newRecoveryKey(), light)).rejects.toBeInstanceOf(KeysError)
  }, 60_000)
})

describe('forgot passphrase (recovery key)', () => {
  test('recovery key in, new passphrase + new recovery out, same keypair, old recovery dead', async () => {
    const rec2 = newRecoveryKey()
    const { blob, priv } = await recoverUserKey(v.user_key.blob, v.user_key.recovery_key.toLowerCase().replace(/-/g, ' '), 'passphrase-after-recovery', rec2, light)
    expect(hex(priv)).toBe(v.user_key.priv_hex)
    expect(blob.pub).toBe(v.user_key.blob.pub)
    expect(hex(await decryptUserKey(blob, 'passphrase-after-recovery'))).toBe(v.user_key.priv_hex)
    expect(hex(await decryptUserKeyRecovery(blob, rec2))).toBe(v.user_key.priv_hex)
    await expect(decryptUserKeyRecovery(blob, v.user_key.recovery_key)).rejects.toBeInstanceOf(KeysError)
    await expect(decryptUserKey(blob, v.user_key.passphrase)).rejects.toBeInstanceOf(KeysError)
  }, 60_000)

  test('wrong or malformed recovery key fails before anything is uploaded', async () => {
    await expect(recoverUserKey(v.user_key.blob, newRecoveryKey(), 'x'.repeat(12), newRecoveryKey(), light)).rejects.toBeInstanceOf(KeysError)
    await expect(recoverUserKey(v.user_key.blob, 'nope', 'x'.repeat(12), newRecoveryKey(), light)).rejects.toBeInstanceOf(KeysError)
    const noCopy = { ...v.user_key.blob }
    delete noCopy.recovery_priv_enc
    await expect(recoverUserKey(noCopy, v.user_key.recovery_key, 'x'.repeat(12), newRecoveryKey(), light)).rejects.toBeInstanceOf(KeysError)
  }, 60_000)
})

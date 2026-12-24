import { expect, test } from 'bun:test'
import { keyRev } from './keyRev'

// the same two values are in internal/model/keyrev_test.go
test('key_rev is what the server computes', () => {
  const b = { pub: 'p', salt: 's', kdf: { m: 1, t: 1, p: 1 }, nonce: 'n', priv_enc: 'c' }
  expect(keyRev({ ...b, recovery_nonce: 'x', recovery_priv_enc: 'r' })).toBe('0417cfa76289b572')
  expect(keyRev(b)).toBe('2863083049ec7a8c')
})

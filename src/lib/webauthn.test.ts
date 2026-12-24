import { describe, expect, test } from 'bun:test'
import { b64url } from '@/crypto/util'
import { creationOptions, passkeyError, requestOptions } from './webauthn'

const id = b64url(new Uint8Array([1, 2, 250]))
const raw = (b: BufferSource) => [...new Uint8Array(b as ArrayBuffer)]

describe('webauthn options', () => {
  test('bytes come out of base64url, everything else stays', () => {
    const c = creationOptions({ publicKey: { rp: { id: 'app.test', name: 'x' }, user: { id, name: 'a@b.c', displayName: 'A' }, challenge: id, pubKeyCredParams: [{ type: 'public-key', alg: -7 }], excludeCredentials: [{ id, type: 'public-key', transports: ['internal'] }], authenticatorSelection: { residentKey: 'preferred' } } })
    expect(raw(c.challenge)).toEqual([1, 2, 250])
    expect(raw(c.user.id)).toEqual([1, 2, 250])
    expect(raw(c.excludeCredentials![0]!.id)).toEqual([1, 2, 250])
    expect(c.excludeCredentials![0]!.transports).toEqual(['internal'])
    expect(c.rp.id).toBe('app.test')
    expect(c.authenticatorSelection).toEqual({ residentKey: 'preferred' })
  })
  test('a request without a list of passkeys lets the person choose', () => {
    const r = requestOptions({ publicKey: { challenge: id + '=', rpId: 'app.test', userVerification: 'required' } })
    expect(raw(r.challenge)).toEqual([1, 2, 250])
    expect(r.allowCredentials).toBeUndefined()
  })
  test('errors of the dialog in words', () => {
    expect(passkeyError(new DOMException('x', 'NotAllowedError'))).toContain('closed or timed out')
    expect(passkeyError(new DOMException('x', 'AbortError'))).toBe('')
    expect(passkeyError(new Error('x'))).toBeNull()
  })
})

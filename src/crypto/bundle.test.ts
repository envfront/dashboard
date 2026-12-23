import { describe, expect, test } from 'bun:test'
import * as ed from '@noble/ed25519'
import vectors from './vectors/bundle.json'
import { BundleError, check, checkNext, encodePublicKey, generateSigningKey, hash, keySet, kid, marshalPayload, sign, type ChainItem, type Envelope, type Payload, verify, verifyChain } from './bundle'
import { b64url, b64urlDecode, hexDecode, utf8Decode } from './util'

const v = vectors as {
  domain: string
  seed_hex: string
  public_key: string
  kid: string
  payload_json: string
  envelope: Envelope
  hash: string
  tampered_payload: string
  chain: ChainItem[]
}

const code = (fn: () => unknown) => {
  try {
    fn()
  } catch (e) {
    if (e instanceof BundleError) return e.code
    throw e
  }
  return 'ok'
}

describe('vectors (Go interop)', () => {
  const ks = keySet(v.public_key)

  test('seed -> public key -> kid match Go', () => {
    const seed = hexDecode(v.seed_hex)
    const pub = ed.getPublicKey(seed)
    expect(encodePublicKey(pub)).toBe(v.public_key)
    expect(kid(pub)).toBe(v.kid)
    expect(ks.has(v.kid)).toBe(true)
  })

  test('envelope verifies, bytes equal payload_json, hash matches', () => {
    const r = verify(v.envelope, ks)
    expect(utf8Decode(r.payload)).toBe(v.payload_json)
    expect(r.hash).toBe(v.hash)
    expect(r.parsed.version).toBe(1)
    expect(r.parsed.values.API_URL).toBe('https://api.example.com')
    expect(r.parsed.values.UNICODE).toBe('xin chào <b>&</b>')
  })

  test('signing with the seed reproduces the Go signature (deterministic Ed25519)', () => {
    const env = sign(hexDecode(v.seed_hex), b64urlDecode(v.envelope.payload))
    expect(env).toEqual(v.envelope)
  })

  test('tampered payload rejected', () => {
    expect(code(() => verify({ ...v.envelope, payload: v.tampered_payload }, ks))).toBe('bad_sig')
  })

  test('chain verifies; broken chain rejected', () => {
    verifyChain(v.chain, ks)
    const pruned = v.chain.map((c, i) => (i === 0 ? { ...c, payload: undefined } : c))
    verifyChain(pruned, ks)
    const broken = v.chain.map((c, i) => (i === 1 ? { ...c, hash: 'sha256:00' } : c))
    expect(code(() => verifyChain(broken, ks))).toBe('bad_chain')
    expect(code(() => verifyChain([v.chain[0]!, v.chain[2]!], ks))).toBe('bad_chain')
  })
})

describe('round trip + policy', () => {
  const k = generateSigningKey()
  const ks = keySet(k.encoded)
  const base: Payload = {
    v: 1,
    project: 'prj_test',
    env: 'production',
    version: 5,
    issued_at: 1730700000,
    expires_at: null,
    prev: 'sha256:aa',
    kid: k.kid,
    values: { API_URL: 'https://x', EMPTY: '' },
  }
  const bytes = marshalPayload(base)
  const env = sign(k.secret, bytes)
  const now = 1730700100

  test('verify ok', () => {
    const r = verify(env, ks)
    expect(r.parsed).toEqual(base)
    expect(hash(bytes)).toBe(r.hash)
  })
  test('unknown key', () => expect(code(() => verify({ ...env, kid: 'k_deadbeef' }, ks))).toBe('unknown_key'))
  test('wrong signer', () => {
    const other = generateSigningKey()
    const e2 = { ...sign(other.secret, bytes), kid: k.kid }
    expect(code(() => verify(e2, ks))).toBe('bad_sig')
  })
  test('tamper', () => {
    const m = new Uint8Array(bytes)
    m[m.length - 2]! ^= 1
    expect(code(() => verify({ ...env, payload: b64url(m) }, ks))).toBe('bad_sig')
  })
  test('mismatch', () => expect(code(() => check(base, bytes, { project: 'prj_x', env: 'production', now }))).toBe('mismatch'))
  test('rollback', () => expect(code(() => check(base, bytes, { project: 'prj_test', env: 'production', now, current: { version: 5, hash: '' } }))).toBe('rollback'))
  test('future', () => expect(code(() => check(base, bytes, { project: 'prj_test', env: 'production', now: 1730000000 }))).toBe('future'))
  test('stale warn/reject', () => {
    const q = { ...base, expires_at: 1730700050 }
    expect(check(q, bytes, { project: 'prj_test', env: 'production', now }).stale).toBe(true)
    expect(code(() => check(q, bytes, { project: 'prj_test', env: 'production', now, onStale: 'reject' }))).toBe('stale')
  })
  test('gap', () => expect(check(base, bytes, { project: 'prj_test', env: 'production', now, current: { version: 3, hash: 'sha256:bb' } }).gap).toBe(true))
  test('too_large', () => expect(code(() => check(base, bytes, { project: 'prj_test', env: 'production', now, maxPayload: 10 }))).toBe('too_large'))
  test('bad key name', () => expect(code(() => marshalPayload({ ...base, values: { lower: 'x' } }) && verify(sign(k.secret, marshalPayload({ ...base, values: { lower: 'x' } })), ks))).toBe('bad_format'))
  test('checkNext', () => {
    checkNext({ ...base, version: 1, prev: null }, 0, '')
    expect(code(() => checkNext({ ...base, version: 3, prev: 'sha256:zz' }, 2, 'sha256:yy'))).toBe('bad_chain')
    expect(code(() => checkNext({ ...base, version: 1, prev: 'sha256:zz' }, 0, ''))).toBe('bad_chain')
  })
})

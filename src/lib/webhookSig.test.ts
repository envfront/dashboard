import { describe, expect, test } from 'bun:test'
import { createHmac } from 'node:crypto'
import { hmacHex, parseSignature, signWebhook, verifyWebhook } from './webhookSig'

describe('webhook signature', () => {
  const secret = 'whsec_test'
  const body = '{"event":"release.published","version":42}'

  test('hmacHex matches node crypto', async () => {
    const expected = createHmac('sha256', secret).update('1700000000.' + body).digest('hex')
    expect(await hmacHex(secret, '1700000000.' + body)).toBe(expected)
  })
  test('parse', () => {
    expect(parseSignature('t=1700000000,v1=abcd')).toEqual({ t: 1700000000, v1: ['abcd'] })
    expect(parseSignature('t=1700000000,v1=ab,v1=cd')).toEqual({ t: 1700000000, v1: ['ab', 'cd'] })
    expect(parseSignature('v1=abcd')).toBeNull()
    expect(parseSignature('garbage')).toBeNull()
  })
  test('sign → verify roundtrip', async () => {
    const h = await signWebhook(secret, body, 1700000000)
    expect(h.startsWith('t=1700000000,v1=')).toBe(true)
    expect(await verifyWebhook(h, secret, body, 1700000010)).toEqual({ ok: true })
  })
  test('rejects tampered body, wrong secret, stale timestamp', async () => {
    const h = await signWebhook(secret, body, 1700000000)
    expect((await verifyWebhook(h, secret, body + ' ', 1700000010)).ok).toBe(false)
    expect((await verifyWebhook(h, 'other', body, 1700000010)).ok).toBe(false)
    expect((await verifyWebhook(h, secret, body, 1700000000 + 301)).reason).toBe('timestamp outside tolerance')
    expect((await verifyWebhook('nope', secret, body, 1700000000)).reason).toBe('malformed header')
  })
})

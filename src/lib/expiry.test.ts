import { describe, expect, test } from 'bun:test'
import { SOON_SECONDS, expiryState, fmtDuration } from './expiry'

describe('fmtDuration', () => {
  test('units', () => {
    expect(fmtDuration(5)).toBe('5s')
    expect(fmtDuration(61)).toBe('1m')
    expect(fmtDuration(3600)).toBe('1h')
    expect(fmtDuration(3600 + 120)).toBe('1h 2m')
    expect(fmtDuration(86400)).toBe('1d')
    expect(fmtDuration(90061)).toBe('1d 1h')
    expect(fmtDuration(-5)).toBe('0s')
  })
})

describe('expiryState', () => {
  const now = 1_800_000_000
  test('never', () => {
    expect(expiryState(null, now).kind).toBe('never')
    expect(expiryState(undefined, now).kind).toBe('never')
    expect(expiryState(0, now).kind).toBe('never')
  })
  test('ok / soon / expired', () => {
    expect(expiryState(now + 30 * 86400, now)).toEqual({ kind: 'ok', label: 'expires in 30d', seconds: 30 * 86400 })
    expect(expiryState(now + SOON_SECONDS - 1, now).kind).toBe('soon')
    expect(expiryState(now + SOON_SECONDS, now).kind).toBe('ok')
    expect(expiryState(now - 3600, now)).toEqual({ kind: 'expired', label: 'expired 1h ago', seconds: -3600 })
    expect(expiryState(now, now).kind).toBe('expired')
  })
})

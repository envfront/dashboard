import { describe, expect, test } from 'bun:test'
import { actionTone, metaChips, metaPretty, relTime, targetHref } from './audit'

describe('audit presentation', () => {
  test('tones', () => {
    expect(actionTone('release.publish')).toBe('green')
    expect(actionTone('key.retire')).toBe('red')
    expect(actionTone('platform.org_suspend')).toBe('red')
    expect(actionTone('billing.payment_failed')).toBe('amber')
    expect(actionTone('user.2fa_off')).toBe('red')
    expect(actionTone('user.recovery_code_used')).toBe('amber')
    expect(actionTone('webhook.create')).toBe('zinc')
    expect(actionTone('whatever')).toBe('zinc')
  })
  test('chips truncate long values and keep keys', () => {
    const chips = metaChips({ version: 4, hash: 'sha256:' + 'a'.repeat(64), keys: ['A', 'B'] }, 20)
    expect(chips.map((c) => c.k)).toEqual(['version', 'hash', 'keys'])
    expect(chips[0]).toEqual({ k: 'version', v: '4', long: false })
    expect(chips[1]!.long).toBe(true)
    expect(chips[1]!.v.length).toBe(20)
    expect(chips[2]!.v).toBe('["A","B"]')
    expect(metaChips(null)).toEqual([])
    expect(metaPretty({})).toBe('')
    expect(metaPretty({ a: 1 })).toBe('{\n  "a": 1\n}')
  })
  test('relative time', () => {
    const now = Date.parse('2026-11-05T12:00:00Z')
    expect(relTime('2026-11-05T11:59:50Z', now)).toBe('just now')
    expect(relTime('2026-11-05T11:30:00Z', now)).toBe('30m ago')
    expect(relTime('2026-11-05T09:00:00Z', now)).toBe('3h ago')
    expect(relTime('2026-11-03T12:00:00Z', now)).toBe('2d ago')
    expect(relTime('nope', now)).toBe('nope')
  })
  test('target links', () => {
    expect(targetHref({ target: { type: 'project', id: 'prj_1' }, meta: {} })).toBe('/p/prj_1')
    expect(targetHref({ target: { type: 'env', id: 'env_1' }, meta: { project_id: 'prj_1', env: 'production' } })).toBe('/p/prj_1/env/production')
    expect(targetHref({ target: { type: 'env', id: 'env_1' }, meta: { project_id: 'prj_1' } })).toBe('/p/prj_1')
    expect(targetHref({ target: { type: 'user', id: 'usr_1' }, meta: {} })).toBeNull()
  })
})

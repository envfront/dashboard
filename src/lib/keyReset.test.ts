import { describe, expect, test } from 'bun:test'
import type { KeyResetProject } from '@/api/types'
import { RESET_PHRASE, impactLine, phraseOK, splitImpact } from './keyReset'

const p = (over: Partial<KeyResetProject>): KeyResetProject => ({
  project_id: 'prj_1',
  name: 'App',
  org_id: 'org_1',
  kids: ['k_a'],
  active_kid: 'k_a',
  remaining_signers: 0,
  needs_rotation: true,
  publish_via: 'dashboard',
  ...over,
})

describe('user key reset helpers', () => {
  test('splits rotate vs re-grant', () => {
    const { regrant, rotate } = splitImpact([p({}), p({ project_id: 'prj_2', needs_rotation: false, remaining_signers: 2 }), p({ project_id: 'prj_3', needs_rotation: false, remaining_signers: 1 })])
    expect(rotate.map((x) => x.project_id)).toEqual(['prj_1'])
    expect(regrant.map((x) => x.project_id)).toEqual(['prj_2', 'prj_3'])
  })
  test('impact lines', () => {
    expect(impactLine(p({}))).toMatch(/only signer/)
    expect(impactLine(p({ needs_rotation: false, remaining_signers: 1 }))).toBe('1 other signer can re-grant you')
    expect(impactLine(p({ needs_rotation: false, remaining_signers: 3 }))).toBe('3 other signers can re-grant you')
  })
  test('confirmation phrase', () => {
    expect(phraseOK(RESET_PHRASE)).toBe(true)
    expect(phraseOK('  Reset My Key ')).toBe(true)
    expect(phraseOK('reset')).toBe(false)
  })
})

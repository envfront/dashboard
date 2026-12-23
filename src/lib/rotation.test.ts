import { describe, expect, test } from 'bun:test'
import type { Grant, SigningKeyInfo } from '@/api/types'
import { rotationState, stepOf } from './rotation'

const key = (kid: string, created: string, status: 'active' | 'retired' = 'active'): SigningKeyInfo => ({ kid, pub: `ed25519:${kid}`, status, created_at: created, created_by: 'usr_a' })
const grant = (kid: string, user: string): Grant => ({ id: `grt_${kid}_${user}`, project_id: 'prj', kid, user_id: user, email: `${user}@x`, granted_by: 'usr_a', created_at: '2026-01-01T00:00:00Z' })

describe('rotationState', () => {
  test('single key → generate', () => {
    const st = rotationState({ signing_keys: [key('k_old', '2026-01-01T00:00:00Z')], active_kid: 'k_old' }, [grant('k_old', 'usr_a')])
    expect(st.phase).toBe('generate')
    expect(st.signers.length).toBe(1)
    expect(stepOf(st.phase)).toBe(1)
  })
  test('pending key, signers missing → regrant', () => {
    const st = rotationState({ signing_keys: [key('k_old', '2026-01-01T00:00:00Z'), key('k_new', '2026-02-01T00:00:00Z')], active_kid: 'k_old' }, [grant('k_old', 'usr_a'), grant('k_old', 'usr_b'), grant('k_new', 'usr_a')])
    expect(st.phase).toBe('regrant')
    expect(st.pendingKey?.kid).toBe('k_new')
    expect(st.missing.map((m) => m.user_id)).toEqual(['usr_b'])
  })
  test('pending key, all signers granted → activate', () => {
    const st = rotationState({ signing_keys: [key('k_old', '2026-01-01T00:00:00Z'), key('k_new', '2026-02-01T00:00:00Z')], active_kid: 'k_old' }, [grant('k_old', 'usr_a'), grant('k_new', 'usr_a')])
    expect(st.phase).toBe('activate')
    expect(st.missing).toEqual([])
    expect(stepOf(st.phase)).toBe(3)
  })
  test('new key active, old still live → retire', () => {
    const st = rotationState({ signing_keys: [key('k_old', '2026-01-01T00:00:00Z'), key('k_new', '2026-02-01T00:00:00Z')], active_kid: 'k_new' }, [grant('k_new', 'usr_a')])
    expect(st.phase).toBe('retire')
    expect(st.oldKeys.map((k) => k.kid)).toEqual(['k_old'])
  })
  test('old retired → generate again (rotation complete)', () => {
    const st = rotationState({ signing_keys: [key('k_old', '2026-01-01T00:00:00Z', 'retired'), key('k_new', '2026-02-01T00:00:00Z')], active_kid: 'k_new' }, [])
    expect(st.phase).toBe('generate')
    expect(st.oldKeys).toEqual([])
  })
  test('newest of several pending keys is the target', () => {
    const st = rotationState({ signing_keys: [key('k_a', '2026-01-01T00:00:00Z'), key('k_b', '2026-02-01T00:00:00Z'), key('k_c', '2026-03-01T00:00:00Z')], active_kid: 'k_a' }, [grant('k_a', 'usr_a')])
    expect(st.pendingKey?.kid).toBe('k_c')
    expect(st.phase).toBe('regrant')
  })
  test('active kid missing (retired by mistake) → done, no crash', () => {
    const st = rotationState({ signing_keys: [key('k_a', '2026-01-01T00:00:00Z', 'retired')], active_kid: 'k_a' }, [])
    expect(st.phase).toBe('done')
    expect(st.activeKey).toBeNull()
  })
})

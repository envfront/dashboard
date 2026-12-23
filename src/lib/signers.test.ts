import { describe, expect, test } from 'bun:test'
import type { Grant, Project } from '@/api/types'
import { removeWarning, soleSignerProjects } from './signers'

const proj = (id: string, active: string): Project =>
  ({ id, org_id: 'o', team_id: 't', slug: id, name: id.toUpperCase(), signing_keys: [], active_kid: active, publish_via: 'dashboard', settings: { origins: [], sse_enabled: true, default_expires_days: 0 }, created_at: '' }) as Project
const g = (pid: string, kid: string, uid: string): Grant => ({ id: `${pid}-${kid}-${uid}`, project_id: pid, kid, user_id: uid, email: uid + '@x', granted_by: uid, created_at: '' })

describe('sole signer detection', () => {
  test('only grant on the active key counts', () => {
    const ps = [proj('p1', 'k1'), proj('p2', 'k2'), proj('p3', 'k3')]
    const grants = { p1: [g('p1', 'k1', 'u1')], p2: [g('p2', 'k2', 'u1'), g('p2', 'k2', 'u2')], p3: [g('p3', 'kold', 'u1'), g('p3', 'k3', 'u2')] }
    expect(soleSignerProjects('u1', ps, grants).map((p) => p.id)).toEqual(['p1'])
    expect(soleSignerProjects('u2', ps, grants).map((p) => p.id)).toEqual(['p3'])
    expect(soleSignerProjects('u1', ps, {})).toEqual([])
  })
  test('warning text', () => {
    expect(removeWarning('a@x', [])).toContain('grants on all projects')
    expect(removeWarning('a@x', [proj('p1', 'k')])).toContain('ONLY signer of: P1')
  })
})

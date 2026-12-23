// Pure rotation-state detection for the key rotation wizard (plan 03 §5.5).
import type { Grant, Project, SigningKeyInfo } from '@/api/types'

export type RotationPhase = 'generate' | 'regrant' | 'activate' | 'retire' | 'done'

export type RotationState = {
  phase: RotationPhase
  /** Key currently used for signing (active_kid). */
  activeKey: SigningKeyInfo | null
  /** Newest non-retired key created after the active one; the rotation target. */
  pendingKey: SigningKeyInfo | null
  /** Non-retired keys older than the active one: rotation finished, retire them. */
  oldKeys: SigningKeyInfo[]
  /** Signers (grants) of the active key. */
  signers: Grant[]
  /** Signers of the active key that have no grant on the pending key yet. */
  missing: Grant[]
}

function byCreated(a: SigningKeyInfo, b: SigningKeyInfo): number {
  return a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : a.kid < b.kid ? -1 : a.kid > b.kid ? 1 : 0
}

export function rotationState(project: Pick<Project, 'signing_keys' | 'active_kid'>, grants: Grant[]): RotationState {
  const live = project.signing_keys.filter((k) => k.status === 'active').sort(byCreated)
  const activeKey = live.find((k) => k.kid === project.active_kid) ?? null
  const signers = grants.filter((g) => g.kid === project.active_kid)
  if (!activeKey) return { phase: 'done', activeKey: null, pendingKey: null, oldKeys: [], signers, missing: [] }
  const newer = live.filter((k) => byCreated(k, activeKey) > 0)
  const older = live.filter((k) => byCreated(k, activeKey) < 0)
  const pendingKey = newer.length ? newer[newer.length - 1]! : null
  if (pendingKey) {
    const granted = new Set(grants.filter((g) => g.kid === pendingKey.kid).map((g) => g.user_id))
    const missing = signers.filter((s) => !granted.has(s.user_id))
    return { phase: missing.length ? 'regrant' : 'activate', activeKey, pendingKey, oldKeys: older, signers, missing }
  }
  if (older.length) return { phase: 'retire', activeKey, pendingKey: null, oldKeys: older, signers, missing: [] }
  return { phase: 'generate', activeKey, pendingKey: null, oldKeys: [], signers, missing: [] }
}

/** 1-based wizard step for display. */
export function stepOf(phase: RotationPhase): number {
  return { generate: 1, regrant: 2, activate: 3, retire: 5, done: 5 }[phase]
}

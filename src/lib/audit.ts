// Audit log presentation: action categories, inline meta chips, relative time, links to targets.
import type { Audit } from '@/api/types'
import { truncateEnd } from './text'

export type Tone = 'zinc' | 'green' | 'amber' | 'red' | 'blue'

/** Groups for the action filter (prefix match on the API). */
export const ACTION_GROUPS: { prefix: string; label: string }[] = [
  { prefix: 'release.', label: 'Releases' },
  { prefix: 'draft.', label: 'Drafts' },
  { prefix: 'key.', label: 'Signing keys' },
  { prefix: 'grant.', label: 'Grants' },
  { prefix: 'project.', label: 'Projects' },
  { prefix: 'env.', label: 'Environments' },
  { prefix: 'webhook.', label: 'Webhooks' },
  { prefix: 'user.', label: 'Users / auth' },
  { prefix: 'token.', label: 'Tokens' },
  { prefix: 'member.', label: 'Members' },
  { prefix: 'invite.', label: 'Invites' },
  { prefix: 'team.', label: 'Teams' },
  { prefix: 'org.', label: 'Org' },
  { prefix: 'billing.', label: 'Billing' },
  { prefix: 'sso.', label: 'SSO' },
  { prefix: 'platform.', label: 'Operator (envfront staff)' },
]

/** Something was taken away or replaced: a key, a right, a person, a whole project. */
const TAKEN_AWAY = new Set(['key.retire', 'grant.remove', 'user.userkey_reset', 'user.password_reset', 'org.delete', 'project.delete', 'env.delete', 'team.delete', 'token.revoke', 'invite.revoke', 'member.remove', 'webhook.delete', 'user.2fa_off'])
const ATTENTION = new Set(['billing.payment_failed', 'billing.read_only', 'user.2fa_failed', 'user.2fa_locked', 'user.recovery_code_used', 'user.recovery_key_used'])

/** Most entries are routine and stay neutral. Colour marks the few someone reading a log looks for: what went live, what
 *  was taken away, what envfront staff did, what needs attention. */
export function actionTone(action: string): Tone {
  if (action === 'release.publish') return 'green'
  if (TAKEN_AWAY.has(action) || action.startsWith('platform.')) return 'red'
  return ATTENTION.has(action) ? 'amber' : 'zinc'
}

export type Chip = { k: string; v: string; long: boolean }

/** Flat key=value chips for the inline view; nested values are JSON, long ones are truncated and flagged. */
export function metaChips(meta: Record<string, unknown> | null | undefined, max = 36): Chip[] {
  if (!meta) return []
  return Object.entries(meta).map(([k, raw]) => {
    const v = typeof raw === 'string' ? raw : JSON.stringify(raw)
    return { k, v: truncateEnd(v, max), long: v.length > max }
  })
}

export function metaPretty(meta: Record<string, unknown> | null | undefined): string {
  return meta && Object.keys(meta).length ? JSON.stringify(meta, null, 2) : ''
}

/** "just now" · "5m ago" · "3h ago" · "2d ago" · else the date. */
export function relTime(ts: string, now = Date.now()): string {
  const t = new Date(ts).getTime()
  if (Number.isNaN(t)) return ts
  const s = Math.max(0, Math.round((now - t) / 1000))
  if (s < 45) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)}m ago`
  if (s < 86400) return `${Math.round(s / 3600)}h ago`
  if (s < 7 * 86400) return `${Math.round(s / 86400)}d ago`
  return new Date(t).toLocaleDateString()
}

/** Dashboard path for a target when one exists. */
export function targetHref(a: Pick<Audit, 'target' | 'meta'>): string | null {
  const m = (a.meta ?? {}) as Record<string, unknown>
  const pid = typeof m.project_id === 'string' ? m.project_id : null
  switch (a.target.type) {
    case 'project':
      return `/p/${a.target.id}`
    case 'env': {
      const slug = typeof m.env === 'string' ? m.env : typeof m.slug === 'string' ? m.slug : null
      return pid && slug ? `/p/${pid}/env/${slug}` : pid ? `/p/${pid}` : null
    }
    case 'webhook':
      return pid ? `/p/${pid}/webhooks` : null
    default:
      return null
  }
}

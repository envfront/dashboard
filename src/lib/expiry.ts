// Pure helpers for release expiry (expires_at = unix seconds, null = never).
export type ExpiryKind = 'never' | 'ok' | 'soon' | 'expired'
export type ExpiryState = { kind: ExpiryKind; label: string; seconds: number | null }

/** Releases expiring within this window are flagged "soon". */
export const SOON_SECONDS = 3 * 86400

export function fmtDuration(s: number): string {
  s = Math.max(0, Math.round(s))
  const d = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  const m = Math.floor((s % 3600) / 60)
  if (d > 0) return h > 0 ? `${d}d ${h}h` : `${d}d`
  if (h > 0) return m > 0 ? `${h}h ${m}m` : `${h}h`
  if (m > 0) return `${m}m`
  return `${s}s`
}

export function expiryState(expiresAt: number | null | undefined, nowSec = Math.floor(Date.now() / 1000)): ExpiryState {
  if (!expiresAt) return { kind: 'never', label: 'never expires', seconds: null }
  const d = expiresAt - nowSec
  if (d <= 0) return { kind: 'expired', label: `expired ${fmtDuration(-d)} ago`, seconds: d }
  return { kind: d < SOON_SECONDS ? 'soon' : 'ok', label: `expires in ${fmtDuration(d)}`, seconds: d }
}

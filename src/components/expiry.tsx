import { Badge, fmtDate } from './ui'
import { expiryState } from '@/lib/expiry'

export function ExpiryBadge({ at, withDate = false }: { at: number | null | undefined; withDate?: boolean }) {
  const s = expiryState(at)
  if (s.kind === 'never') return withDate ? <span className="text-muted">never</span> : null
  const tone = s.kind === 'expired' ? 'red' : s.kind === 'soon' ? 'amber' : 'zinc'
  return (
    <>
      <Badge tone={tone}>{s.label}</Badge>
      {withDate ? <span className="ml-2 text-muted">{fmtDate(at)}</span> : null}
    </>
  )
}

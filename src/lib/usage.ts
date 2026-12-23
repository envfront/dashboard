// Pure aggregation for the usage page (GET /orgs/{org}/usage).
import type { UsageItem, UsageTotals } from '@/api/types'

export function isoDay(d: Date): string {
  return d.toISOString().slice(0, 10)
}

export function dayRange(from: string, to: string): string[] {
  const out: string[] = []
  const a = new Date(from + 'T00:00:00Z')
  const b = new Date(to + 'T00:00:00Z')
  for (let t = a.getTime(); t <= b.getTime() && out.length < 400; t += 86400_000) out.push(isoDay(new Date(t)))
  return out
}

export function defaultRange(days = 30, now = new Date()): { from: string; to: string } {
  const to = isoDay(now)
  const from = isoDay(new Date(now.getTime() - (days - 1) * 86400_000))
  return { from, to }
}

export type DayStack = { day: string; total: number; parts: { project_id: string; requests: number }[] }

/** Per-day stacks (requests) keyed by project, in a stable project order (largest total first). */
export function stackByDay(items: UsageItem[], days: string[]): { days: DayStack[]; projects: string[]; max: number } {
  const perProject = new Map<string, number>()
  for (const it of items) perProject.set(it.project_id, (perProject.get(it.project_id) ?? 0) + it.requests)
  const projects = [...perProject.entries()].sort((a, b) => b[1] - a[1]).map(([p]) => p)
  const byDay = new Map<string, Map<string, number>>()
  for (const it of items) {
    const m = byDay.get(it.day) ?? new Map<string, number>()
    m.set(it.project_id, (m.get(it.project_id) ?? 0) + it.requests)
    byDay.set(it.day, m)
  }
  let max = 0
  const out = days.map((day) => {
    const m = byDay.get(day)
    const parts = projects.map((p) => ({ project_id: p, requests: m?.get(p) ?? 0 }))
    const total = parts.reduce((s, x) => s + x.requests, 0)
    if (total > max) max = total
    return { day, total, parts }
  })
  return { days: out, projects, max }
}

export type ProjectRow = UsageTotals & { project_id: string }

export function perProject(items: UsageItem[]): ProjectRow[] {
  const m = new Map<string, ProjectRow>()
  for (const it of items) {
    const r = m.get(it.project_id) ?? { project_id: it.project_id, requests: 0, sse_peak: 0, bytes: 0 }
    r.requests += it.requests
    r.bytes += it.bytes
    r.sse_peak = Math.max(r.sse_peak, it.sse_peak)
    m.set(it.project_id, r)
  }
  return [...m.values()].sort((a, b) => b.requests - a.requests)
}

/** Sum of requests in the calendar month of `now` (UTC). */
export function monthRequests(items: UsageItem[], now = new Date()): number {
  const prefix = isoDay(now).slice(0, 7)
  return items.filter((i) => i.day.startsWith(prefix)).reduce((s, i) => s + i.requests, 0)
}

/** Bar geometry for a plain SVG chart. */
export function bars(stacks: DayStack[], max: number, width: number, height: number, gap = 2): { x: number; w: number; segs: { y: number; h: number; project_id: string; requests: number }[]; day: string; total: number }[] {
  const n = Math.max(1, stacks.length)
  const w = Math.max(1, (width - gap * (n - 1)) / n)
  const scale = max > 0 ? height / max : 0
  return stacks.map((s, i) => {
    let y = height
    const segs = s.parts
      .filter((p) => p.requests > 0)
      .map((p) => {
        const h = p.requests * scale
        y -= h
        return { y, h, project_id: p.project_id, requests: p.requests }
      })
    return { x: i * (w + gap), w, segs, day: s.day, total: s.total }
  })
}

export const PALETTE = ['#18181b', '#2563eb', '#059669', '#d97706', '#7c3aed', '#e11d48', '#0891b2', '#65a30d']
export const colorFor = (i: number) => PALETTE[i % PALETTE.length]!

// --- Chart helpers (components/chart.tsx) ----------------------------------------------------------------------------

/** Categorical slots the chart palette has (theme.css --series-1…8). A 9th series is never a new hue: it folds into Other. */
export const SERIES_SLOTS = 8
export const OTHER_ID = '__other__'

/**
 * Colour follows the project, not its rank: slots come from a stable order (`known`, the org's project list), so
 * changing the date range does not repaint a project. With more projects than slots, the smallest ones become Other.
 */
export function assignSlots(projects: string[], known: string[]): { slot: Map<string, number>; folded: string[] } {
  const order = [...known.filter((p) => projects.includes(p)), ...projects.filter((p) => !known.includes(p))]
  const slot = new Map<string, number>()
  if (order.length <= SERIES_SLOTS) {
    order.forEach((p, i) => slot.set(p, i))
    return { slot, folded: [] }
  }
  // `projects` is ordered largest first (stackByDay): the top 7 keep a hue, the rest share the Other slot
  const keep = new Set(projects.slice(0, SERIES_SLOTS - 1))
  let i = 0
  for (const p of order) if (keep.has(p)) slot.set(p, i++)
  return { slot, folded: projects.filter((p) => !keep.has(p)) }
}

/** Round a maximum up to a clean axis top: 1, 2, 2.5, 5 or 10 times a power of ten (never below 4, so integer ticks stay whole). */
export function niceMax(max: number): number {
  if (max <= 4) return 4
  const pow = Math.pow(10, Math.floor(Math.log10(max)))
  const m = max / pow
  const step = m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10
  return step * pow
}

/** Show every Nth x label so neighbours sit at least `minPx` apart. */
export function labelStep(bandPx: number, minPx = 52): number {
  return Math.max(1, Math.ceil(minPx / Math.max(1, bandPx)))
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** "2026-11-05" → "Nov 5" (the day is a UTC calendar day; no timezone maths). */
export function shortDay(iso: string): string {
  const m = Number(iso.slice(5, 7))
  const d = Number(iso.slice(8, 10))
  return MONTHS[m - 1] ? `${MONTHS[m - 1]} ${d}` : iso
}

// Calendar arithmetic for the date-range picker. Dates are ISO days (YYYY-MM-DD) treated as UTC calendar days.
export type Range = { from: string; to: string }

export function parseISO(iso: string): Date {
  return new Date(iso + 'T00:00:00Z')
}

export function toISO(d: Date): string {
  return d.toISOString().slice(0, 10)
}

export function addDays(iso: string, n: number): string {
  return toISO(new Date(parseISO(iso).getTime() + n * 86400_000))
}

export function spanDays(r: Range): number {
  return Math.round((parseISO(r.to).getTime() - parseISO(r.from).getTime()) / 86400_000) + 1
}

export function todayISO(now = new Date()): string {
  return toISO(now)
}

/** Monday-first 6×7 grid for a month (year, month 0-11): cells outside the month are flagged. */
export type Cell = { iso: string; day: number; inMonth: boolean }
export function monthGrid(year: number, month: number): Cell[] {
  const first = new Date(Date.UTC(year, month, 1))
  const lead = (first.getUTCDay() + 6) % 7 // Monday = 0
  const start = new Date(first.getTime() - lead * 86400_000)
  const cells: Cell[] = []
  for (let i = 0; i < 42; i++) {
    const d = new Date(start.getTime() + i * 86400_000)
    cells.push({ iso: toISO(d), day: d.getUTCDate(), inMonth: d.getUTCMonth() === month })
  }
  return cells
}

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
export const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']

export function monthLabel(year: number, month: number): string {
  return `${MONTHS[month]} ${year}`
}

/** The month (year, month) containing an ISO day. */
export function ym(iso: string): { year: number; month: number } {
  const d = parseISO(iso)
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() }
}

export function shiftMonth(y: number, m: number, by: number): { year: number; month: number } {
  const d = new Date(Date.UTC(y, m + by, 1))
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() }
}

export type Preset = { id: string; label: string; range: Range }

/** Presets ending today, capped at maxDays so they never exceed what the API accepts. */
export function presets(today: string, maxDays: number): Preset[] {
  const last = (n: number): Range => ({ from: addDays(today, -(Math.min(n, maxDays) - 1)), to: today })
  const { year, month } = ym(today)
  const thisFrom = toISO(new Date(Date.UTC(year, month, 1)))
  const prev = shiftMonth(year, month, -1)
  const lastFrom = toISO(new Date(Date.UTC(prev.year, prev.month, 1)))
  const lastTo = addDays(thisFrom, -1)
  const out: Preset[] = [
    { id: '7d', label: 'Last 7 days', range: last(7) },
    { id: '30d', label: 'Last 30 days', range: last(30) },
    { id: 'month', label: 'This month', range: { from: thisFrom, to: today } },
    { id: 'lastmonth', label: 'Last month', range: { from: lastFrom, to: lastTo } },
  ]
  if (maxDays >= 90) out.splice(2, 0, { id: '90d', label: 'Last 90 days', range: last(90) })
  return out.filter((p) => spanDays(p.range) <= maxDays)
}

const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "5 Nov 2026" · "1–30 Nov 2026" · "8 Aug – 5 Nov 2026" · "20 Dec 2025 – 5 Jan 2026". */
export function fmtRange(r: Range): string {
  const a = parseISO(r.from)
  const b = parseISO(r.to)
  const day = (d: Date) => d.getUTCDate()
  const mon = (d: Date) => SHORT[d.getUTCMonth()]
  const yr = (d: Date) => d.getUTCFullYear()
  if (r.from === r.to) return `${day(a)} ${mon(a)} ${yr(a)}`
  if (yr(a) === yr(b) && a.getUTCMonth() === b.getUTCMonth()) return `${day(a)}–${day(b)} ${mon(a)} ${yr(a)}`
  if (yr(a) === yr(b)) return `${day(a)} ${mon(a)} – ${day(b)} ${mon(b)} ${yr(a)}`
  return `${day(a)} ${mon(a)} ${yr(a)} – ${day(b)} ${mon(b)} ${yr(b)}`
}

/** Orders the two endpoints and enforces the span cap by moving `from`. */
export function normalizeRange(a: string, b: string, maxDays: number): Range {
  let [from, to] = a <= b ? [a, b] : [b, a]
  if (spanDays({ from, to }) > maxDays) from = addDays(to, -(maxDays - 1))
  return { from, to }
}

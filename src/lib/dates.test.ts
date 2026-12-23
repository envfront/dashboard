import { describe, expect, test } from 'bun:test'
import { addDays, fmtRange, monthGrid, normalizeRange, presets, shiftMonth, spanDays, ym } from './dates'

describe('date range helpers', () => {
  test('arithmetic', () => {
    expect(addDays('2026-11-05', -5)).toBe('2026-10-31')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(spanDays({ from: '2026-11-01', to: '2026-11-30' })).toBe(30)
    expect(ym('2026-02-10')).toEqual({ year: 2026, month: 1 })
    expect(shiftMonth(2026, 0, -1)).toEqual({ year: 2025, month: 11 })
    expect(shiftMonth(2026, 11, 1)).toEqual({ year: 2027, month: 0 })
  })
  test('month grid is Monday-first, 42 cells, flags out-of-month days', () => {
    const g = monthGrid(2026, 10) // November 2026 starts on a Sunday
    expect(g).toHaveLength(42)
    expect(g[0]!.iso).toBe('2026-10-26')
    expect(g[0]!.inMonth).toBe(false)
    expect(g[6]!.iso).toBe('2026-11-01')
    expect(g[6]!.inMonth).toBe(true)
    expect(g.filter((c) => c.inMonth)).toHaveLength(30)
  })
  test('presets end today and respect the cap', () => {
    const p = presets('2026-11-05', 92)
    expect(p.map((x) => x.id)).toEqual(['7d', '30d', '90d', 'month', 'lastmonth'])
    expect(p[0]!.range).toEqual({ from: '2026-10-30', to: '2026-11-05' })
    expect(p.find((x) => x.id === 'month')!.range).toEqual({ from: '2026-11-01', to: '2026-11-05' })
    expect(p.find((x) => x.id === 'lastmonth')!.range).toEqual({ from: '2026-10-01', to: '2026-10-31' })
    expect(presets('2026-11-05', 31).map((x) => x.id)).toEqual(['7d', '30d', 'month', 'lastmonth'])
  })
  test('range formatting', () => {
    expect(fmtRange({ from: '2026-11-05', to: '2026-11-05' })).toBe('5 Nov 2026')
    expect(fmtRange({ from: '2026-11-01', to: '2026-11-30' })).toBe('1–30 Nov 2026')
    expect(fmtRange({ from: '2026-08-08', to: '2026-11-05' })).toBe('8 Aug – 5 Nov 2026')
    expect(fmtRange({ from: '2025-12-20', to: '2026-01-05' })).toBe('20 Dec 2025 – 5 Jan 2026')
  })
  test('normalize orders endpoints and caps the span', () => {
    expect(normalizeRange('2026-11-05', '2026-11-01', 92)).toEqual({ from: '2026-11-01', to: '2026-11-05' })
    expect(normalizeRange('2026-01-01', '2026-11-05', 92)).toEqual({ from: '2026-08-06', to: '2026-11-05' })
  })
})

import { describe, expect, test } from 'bun:test'
import { bars, dayRange, defaultRange, monthRequests, perProject, stackByDay } from './usage'

const items = [
  { day: '2026-11-01', project_id: 'a', requests: 10, sse_peak: 2, bytes: 100 },
  { day: '2026-11-01', project_id: 'b', requests: 5, sse_peak: 1, bytes: 50 },
  { day: '2026-11-03', project_id: 'a', requests: 20, sse_peak: 5, bytes: 300 },
  { day: '2026-10-31', project_id: 'a', requests: 7, sse_peak: 1, bytes: 10 },
]

describe('usage aggregation', () => {
  test('day range and defaults', () => {
    expect(dayRange('2026-11-01', '2026-11-03')).toEqual(['2026-11-01', '2026-11-02', '2026-11-03'])
    const r = defaultRange(30, new Date('2026-11-04T10:00:00Z'))
    expect(r).toEqual({ from: '2026-10-06', to: '2026-11-04' })
  })
  test('stacks keep zero days and order projects by total', () => {
    const s = stackByDay(items, dayRange('2026-11-01', '2026-11-03'))
    expect(s.projects).toEqual(['a', 'b'])
    expect(s.days.map((d) => d.total)).toEqual([15, 0, 20])
    expect(s.max).toBe(20)
  })
  test('per project totals and sse peak', () => {
    const rows = perProject(items)
    expect(rows[0]).toEqual({ project_id: 'a', requests: 37, sse_peak: 5, bytes: 410 })
    expect(rows[1]?.project_id).toBe('b')
  })
  test('month total', () => {
    expect(monthRequests(items, new Date('2026-11-15T00:00:00Z'))).toBe(35)
  })
  test('bar geometry stacks segments bottom-up', () => {
    const s = stackByDay(items, ['2026-11-01'])
    const b = bars(s.days, s.max, 100, 50)
    expect(b).toHaveLength(1)
    expect(b[0]!.segs.map((x) => x.project_id)).toEqual(['a', 'b'])
    const top = b[0]!.segs[1]!
    expect(top.y + top.h).toBeCloseTo(b[0]!.segs[0]!.y)
    expect(b[0]!.segs[0]!.y + b[0]!.segs[0]!.h).toBeCloseTo(50)
  })
})

import { assignSlots, labelStep, niceMax, shortDay } from './usage'

describe('chart helpers', () => {
  test('slots follow the known project order, not the rank', () => {
    const { slot, folded } = assignSlots(['b', 'a'], ['a', 'b', 'c'])
    expect(slot.get('a')).toBe(0)
    expect(slot.get('b')).toBe(1)
    expect(folded).toEqual([])
  })
  test('a ninth project folds into Other; the largest seven keep a hue', () => {
    const projects = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8', 'p9']
    const { slot, folded } = assignSlots(projects, [...projects].reverse())
    expect(folded).toEqual(['p8', 'p9'])
    expect(slot.size).toBe(7)
    expect(new Set(slot.values()).size).toBe(7)
    expect(Math.max(...slot.values())).toBe(6)
  })
  test('axis top and label thinning', () => {
    expect(niceMax(0)).toBe(4)
    expect(niceMax(3)).toBe(4)
    expect(niceMax(17)).toBe(20)
    expect(niceMax(230)).toBe(250)
    expect(niceMax(1000)).toBe(1000)
    expect(niceMax(7300)).toBe(10000)
    expect(labelStep(36)).toBe(2)
    expect(labelStep(11)).toBe(5)
    expect(labelStep(80)).toBe(1)
  })
  test('short day label', () => {
    expect(shortDay('2026-11-05')).toBe('Nov 5')
    expect(shortDay('2026-01-31')).toBe('Jan 31')
  })
})

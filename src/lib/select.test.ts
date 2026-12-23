import { describe, expect, test } from 'bun:test'
import { edge, findByPrefix, normalizeOptions, optionLabel, step } from './select'

const opts = normalizeOptions(['owner', { value: 'admin', label: 'Admin', disabled: true }, 'member', 'viewer'])

describe('select keyboard model', () => {
  test('normalize + label', () => {
    expect(opts[0]).toEqual({ value: 'owner' })
    expect(optionLabel(opts[1]!)).toBe('Admin')
    expect(optionLabel(opts[2]!)).toBe('member')
  })
  test('step skips disabled and does not wrap', () => {
    expect(step(opts, 0, 1)).toBe(2) // admin disabled
    expect(step(opts, 2, 1)).toBe(3)
    expect(step(opts, 3, 1)).toBe(3)
    expect(step(opts, 2, -1)).toBe(0)
    expect(step(opts, 0, -1)).toBe(0)
    expect(step(opts, -1, 1)).toBe(0) // nothing highlighted yet → first enabled
    expect(step(opts, -1, -1)).toBe(3)
  })
  test('edges', () => {
    expect(edge(opts, 'first')).toBe(0)
    expect(edge(opts, 'last')).toBe(3)
    expect(edge(normalizeOptions([{ value: 'x', disabled: true }]), 'first')).toBe(-1)
  })
  test('type-ahead wraps and skips disabled', () => {
    expect(findByPrefix(opts, 'v', 0)).toBe(3)
    expect(findByPrefix(opts, 'o', 3)).toBe(0)
    expect(findByPrefix(opts, 'a', 0)).toBe(-1) // Admin is disabled
    expect(findByPrefix(opts, 'ME', 0)).toBe(2)
    expect(findByPrefix(opts, '', 0)).toBe(-1)
  })
})

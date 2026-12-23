import { describe, expect, test } from 'bun:test'
import { safeNext } from './safeNext'

describe('safeNext', () => {
  test('accepts absolute same-origin paths', () => {
    expect(safeNext('/')).toBe('/')
    expect(safeNext('/o/acme/billing?checkout=success#top')).toBe('/o/acme/billing?checkout=success#top')
    expect(safeNext('/invite/abc')).toBe('/invite/abc')
  })
  test('rejects open-redirect shapes', () => {
    for (const bad of ['//evil.com', '//evil.com/x', '/\\evil.com', 'https://evil.com', 'javascript:alert(1)', 'evil.com', '', '/\u0000x', '/%0d%0ahdr'.replace('%0d%0a', '\r\n')]) {
      expect(safeNext(bad, '/fallback')).toBe('/fallback')
    }
    expect(safeNext(undefined)).toBe('/')
    expect(safeNext(null, '/me')).toBe('/me')
    expect(safeNext('/' + 'a'.repeat(3000))).toBe('/')
  })
  test('normalises dot segments that would otherwise escape', () => {
    expect(safeNext('/a/../b')).toBe('/b')
  })
})

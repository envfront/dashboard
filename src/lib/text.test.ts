import { describe, expect, test } from 'bun:test'
import { truncateEnd, truncateMiddle } from './text'

describe('text truncation', () => {
  test('middle keeps both ends and the total length', () => {
    expect(truncateMiddle('short', 24)).toBe('short')
    const t = truncateMiddle('ed25519:OFz9D7a1meFAJuPKs14ICzo1foKjtyxWVi-Kdx8xz8k', 24)
    expect(t.length).toBe(24)
    expect(t.startsWith('ed25519:OFz9')).toBe(true)
    expect(t.endsWith('Kdx8xz8k')).toBe(true)
    expect(t).toContain('…')
    expect(truncateMiddle('abcdefghij', 5)).toBe('ab…ij')
  })
  test('end', () => {
    expect(truncateEnd('abc', 3)).toBe('abc')
    expect(truncateEnd('abcdef', 4)).toBe('abc…')
  })
})

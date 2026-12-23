import { describe, expect, test } from 'bun:test'
import { THEMES, htmlClass, parseTheme } from './theme'

describe('theme preference', () => {
  test('parse falls back to system', () => {
    expect(parseTheme('dark')).toBe('dark')
    expect(parseTheme('light')).toBe('light')
    expect(parseTheme(null)).toBe('system')
    expect(parseTheme('blue')).toBe('system')
  })
  test('html class per preference', () => {
    expect(htmlClass('dark')).toBe('dark')
    expect(htmlClass('light')).toBe('light')
    expect(htmlClass('system')).toBeNull()
    expect(THEMES).toEqual(['light', 'dark', 'system'])
  })
})

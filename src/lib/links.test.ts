import { describe, expect, test } from 'bun:test'
import { SUPPORT_EMAIL, contactHref } from './links'

describe('contact links', () => {
  test('mailto with encoded subject and body', () => {
    const h = contactHref('Raise org limit', 'account: a@b.c')
    expect(h.startsWith(`mailto:${SUPPORT_EMAIL}?`)).toBe(true)
    expect(h).toContain('subject=Raise%20org%20limit')
    expect(h).toContain('body=account%3A%20a%40b.c')
  })
})

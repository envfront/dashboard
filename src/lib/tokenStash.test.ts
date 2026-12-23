import { describe, expect, test } from 'bun:test'
import { stashToken, takeToken } from './tokenStash'

describe('token stash', () => {
  test('hands a token over exactly once, per kind', () => {
    stashToken('reset', 'abc')
    stashToken('verify', 'xyz')
    expect(takeToken('reset')).toBe('abc')
    expect(takeToken('reset')).toBeNull()
    expect(takeToken('verify')).toBe('xyz')
    expect(takeToken('nope')).toBeNull()
  })
})

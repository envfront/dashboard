import { describe, expect, test } from 'bun:test'
import { emailDomain, isValidIssuer, parseDomains, ssoErrorMessage, ssoStartUrl } from './sso'

describe('sso helpers', () => {
  test('start url', () => {
    expect(ssoStartUrl('/v1', 'acme', '/o/acme')).toBe('/v1/auth/sso/acme/start?next=%2Fo%2Facme')
    expect(ssoStartUrl('/v1', 'acme', 'https://evil')).toBe('/v1/auth/sso/acme/start?next=%2F')
  })
  test('domains', () => {
    expect(emailDomain('A@Example.COM')).toBe('example.com')
    expect(emailDomain('nope')).toBe('')
    expect(parseDomains('Example.com, @corp.io\nexample.com bad')).toEqual(['example.com', 'corp.io'])
  })
  test('issuer validation', () => {
    expect(isValidIssuer('https://accounts.google.com')).toBe(true)
    expect(isValidIssuer('http://localhost:9000/realms/x')).toBe(true)
    expect(isValidIssuer('http://idp.example.com')).toBe(false)
    expect(isValidIssuer('not a url')).toBe(false)
  })
  test('messages', () => {
    expect(ssoErrorMessage('sso_required')).toContain('single sign-on')
    expect(ssoErrorMessage('other')).toBeNull()
  })
})

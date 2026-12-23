import { describe, expect, test } from 'bun:test'
import { oauthErrorMessage, oauthStartUrl, providerLabel } from './oauth'

describe('oauth helpers', () => {
  test('start url encodes next and refuses external next', () => {
    expect(oauthStartUrl('/v1', 'google', '/p/prj_1?x=1')).toBe('/v1/auth/oauth/google?next=%2Fp%2Fprj_1%3Fx%3D1')
    expect(oauthStartUrl('https://api.envfront.app/v1', 'github', 'https://evil.example')).toBe('https://api.envfront.app/v1/auth/oauth/github?next=%2F')
  })
  test('labels and messages', () => {
    expect(providerLabel('github')).toBe('GitHub')
    expect(providerLabel('okta')).toBe('Okta')
    expect(oauthErrorMessage('email_unverified')).toContain('not verified')
    expect(oauthErrorMessage('weird_code')).toContain('weird_code')
  })
})

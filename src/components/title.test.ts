import { expect, test } from 'bun:test'
import { pageTitle } from './title'

test('page titles', () => {
  expect(pageTitle('/')).toBe('Organizations · envfront')
  expect(pageTitle('/login')).toBe('Log in · envfront')
  expect(pageTitle('/login/verify')).toBe('Confirm it is you · envfront')
  expect(pageTitle('/me/security')).toBe('Security · envfront')
  expect(pageTitle('/me/key')).toBe('Your key · envfront')
  expect(pageTitle('/o/acme', { org: 'Acme' })).toBe('Projects · Acme · envfront')
  expect(pageTitle('/o/acme/members', { org: 'Acme' })).toBe('Members · Acme · envfront')
  expect(pageTitle('/o/acme/billing')).toBe('Billing · acme · envfront')
  expect(pageTitle('/p/prj_1', { project: 'Shop' })).toBe('Overview · Shop · envfront')
  expect(pageTitle('/p/prj_1/keys', { project: 'Shop' })).toBe('Keys · Shop · envfront')
  expect(pageTitle('/p/prj_1/env/production', { project: 'Shop', env: 'production' })).toBe('production · Shop · envfront')
  expect(pageTitle('/p/prj_1/env/production/releases', { project: 'Shop' })).toBe('production releases · Shop · envfront')
  expect(pageTitle('/nope')).toBe('Not found · envfront')
})

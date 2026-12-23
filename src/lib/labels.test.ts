import { expect, test } from 'bun:test'
import { billingStatusLabel, kindLabel, planLabel, roleLabel } from './labels'

test('enum labels', () => {
  expect(planLabel('team')).toBe('Team')
  expect(kindLabel('org')).toBe('Organization')
  expect(roleLabel('owner')).toBe('Owner')
  expect(roleLabel(null)).toBe('—')
  expect(roleLabel('billing_admin')).toBe('Billing admin')
})

test('billing status: none is silent on free, explained on paid plans', () => {
  expect(billingStatusLabel('none', 'free')).toBeNull()
  expect(billingStatusLabel(undefined, 'free')).toBeNull()
  expect(billingStatusLabel('none', 'org')?.label).toBe('No subscription')
  expect(billingStatusLabel('past_due', 'team')).toMatchObject({ label: 'Past due', tone: 'amber' })
  expect(billingStatusLabel('read_only', 'team')?.tone).toBe('red')
})

import { describe, expect, test } from 'bun:test'
import { PLANS, effectiveLimits, fmtBytes, fmtLimit, fmtNum, fmtPrice, gauge, isUnlimited, planInfo, planLimitMessage, teamsNotice, UNLIMITED, priceLine, yearlySavings } from './plans'

describe('plans', () => {
  test('catalogue matches 08-tenancy-plans.md', () => {
    expect(PLANS.map((p) => p.id)).toEqual(['free', 'team', 'org'])
    expect(planInfo('free').limits).toMatchObject({ members: 1, teams: 1, projects: 3, envs_per_project: 2, webhooks: 3 })
    expect(planInfo('team').limits).toMatchObject({ members: 10, projects: 20, envs_per_project: 5, release_retention_days: 365 })
    expect(planInfo('org').limits).toMatchObject({ members: 100, teams: 25, projects: 100, envs_per_project: 20 })
    expect(isUnlimited(planInfo('org').limits.members)).toBe(false)
  })
  test('server limits win', () => {
    const srv = { ...planInfo('free').limits, projects: 99 }
    expect(effectiveLimits('free', srv).projects).toBe(99)
    expect(effectiveLimits('free', null).projects).toBe(3)
  })
  test('gauge and formatting', () => {
    expect(gauge('projects', 3, 3)).toMatchObject({ pct: 100, over: true })
    expect(gauge('projects', 1, 3).pct).toBe(33)
    expect(gauge('members', 5, 0)).toMatchObject({ pct: null, over: false })
    expect(fmtLimit(0)).toBe('unlimited')
    expect(fmtNum(500_000)).toBe('500k')
    expect(fmtNum(10_000_000)).toBe('10M')
    expect(fmtNum(1500)).toBe('1.5k')
    expect(fmtBytes(64 * 1024)).toBe('64 KB')
    expect(fmtPrice(null, 'month')).toBe('TBD')
    expect(fmtPrice(0, 'year')).toBe('$0')
    expect(fmtPrice(29, 'month')).toBe('$29/mo')
  })
  test('teams notice: default team is the single team of free/team plans', () => {
    expect(teamsNotice('free', 1, 1)).toMatch(/default team is it/)
    expect(teamsNotice('team', 1, 1)).toMatch(/Team plan includes one team/)
    expect(teamsNotice('org', UNLIMITED, 7)).toBeNull()
    expect(teamsNotice('team', 3, 2)).toBeNull()
    expect(teamsNotice('team', 3, 3)).toMatch(/allows 3 teams/)
  })
  test('price lines', () => {
    const team = planInfo('team')
    expect(priceLine(team, 'month')).toEqual({ amount: '$29', unit: '/mo', note: 'billed monthly' })
    expect(priceLine(team, 'year')).toEqual({ amount: '$24', unit: '/mo', note: '$290 billed yearly' })
    expect(priceLine(planInfo('org'), 'year')).toEqual({ amount: '$83', unit: '/mo', note: '$990 billed yearly' })
    expect(priceLine(planInfo('free'), 'year').amount).toBe('$0')
    expect(yearlySavings(team)).toBe(17)
    expect(yearlySavings(planInfo('free'))).toBe(0)
    expect(priceLine({ ...team, price: { month: null, year: null } }, 'month').amount).toBe('TBD')
  })
  test('402 messages', () => {
    expect(planLimitMessage('plan_limit', 'free')).toContain('Free plan')
    expect(planLimitMessage('plan_limit', 'org')).toContain('on request')
    expect(planLimitMessage('billing_read_only', 'team')).toContain('read-only')
  })
})

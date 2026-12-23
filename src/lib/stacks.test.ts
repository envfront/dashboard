import { describe, expect, test } from 'bun:test'
import { isStack, setupSteps, STACKS, type SetupContext } from './stacks'

const ctx: SetupContext = {
  projectId: 'prj_01TEST',
  environment: 'staging',
  publicKeys: ['ed25519:one', 'ed25519:two'],
  baseUrl: 'https://app.example.com',
  cdnUrl: 'https://cdn.example.com',
}
const all = (id: (typeof STACKS)[number]['id']) => setupSteps(id, ctx).flatMap((s) => s.blocks)

describe('setup steps', () => {
  for (const { id } of STACKS) {
    test(`${id}: carries the project's own id, environment, keys and delivery address`, () => {
      const text = all(id).map((b) => b.code).join('\n')
      for (const v of [ctx.projectId, ctx.environment, ...ctx.publicKeys, ctx.cdnUrl]) expect(text).toContain(v)
    })

    test(`${id}: every envfront package it imports is installed in step 1, and nothing else`, () => {
      const [first, ...rest] = setupSteps(id, ctx)
      const installed = new Set(first!.blocks[0]!.code.match(/@envfront\/[a-z]+/g))
      const imported = new Set(rest.flatMap((s) => s.blocks).flatMap((b) => [...b.code.matchAll(/from '(@envfront\/[a-z]+)/g)].map((m) => m[1]!)))
      expect([...installed].sort()).toEqual([...imported].sort())
    })

    test(`${id}: backticks in the explanations come in pairs`, () => {
      for (const s of setupSteps(id, ctx)) expect(s.why.split('`').length % 2).toBe(1)
    })

    test(`${id}: no file is written twice`, () => {
      const files = all(id).flatMap((b) => (b.file ? [b.file] : []))
      expect(new Set(files).size).toBe(files.length)
    })
  }

  test('envfront.json is valid JSON with both active keys, for a rotation', () => {
    const json = all('react').find((b) => b.file === 'envfront.json')!.code
    expect(JSON.parse(json)).toEqual({ projectId: ctx.projectId, environments: { default: 'staging' }, publicKeys: ctx.publicKeys, baseUrl: ctx.baseUrl, cdnUrl: ctx.cdnUrl })
  })
})

test('isStack accepts only known ids', () => {
  expect(isStack('vue')).toBe(true)
  for (const v of ['angular', '', undefined, 1, 'toString']) expect(isStack(v)).toBe(false)
})

import { expect, test } from 'bun:test'
import { isHosted } from './legal'

test('only the hosted dashboard shows our terms', () => {
  expect(isHosted('app.envfront.app')).toBe(true)
  for (const h of ['localhost', 'app.example.com', 'app.envfront.app.evil.example', 'envfront.app']) expect(isHosted(h)).toBe(false)
})

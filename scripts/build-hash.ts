#!/usr/bin/env bun
// Reproducible-build manifest for dist/.
//   bun scripts/build-hash.ts              build, then hash every file in dist/ → dist/BUILD-HASH.txt (+ stdout)
//   bun scripts/build-hash.ts --no-build   hash an existing dist/
//   bun scripts/build-hash.ts --verify <manifest> [--no-build]
//                                          compare the local build against a published manifest; exit 1 on any diff
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'

const MANIFEST = 'BUILD-HASH.txt'
const args = process.argv.slice(2)
const noBuild = args.includes('--no-build')
const verifyIdx = args.indexOf('--verify')
const verifyPath = verifyIdx >= 0 ? args[verifyIdx + 1] : null
const dist = join(import.meta.dir, '..', 'dist')

if (!noBuild) {
  const r = Bun.spawnSync(['bun', 'run', 'build'], { cwd: join(import.meta.dir, '..'), stdout: 'inherit', stderr: 'inherit' })
  if (r.exitCode !== 0) process.exit(r.exitCode)
}

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else out.push(p)
  }
  return out
}

const lines = walk(dist)
  .map((p) => relative(dist, p))
  .filter((rel) => rel !== MANIFEST)
  .sort()
  .map((rel) => `${createHash('sha256').update(readFileSync(join(dist, rel))).digest('hex')}  ${rel}`)
const manifest = lines.join('\n') + '\n'
const manifestHash = createHash('sha256').update(manifest).digest('hex')

if (verifyPath) {
  const published = readFileSync(verifyPath, 'utf8').split('\n').filter(Boolean)
  const local = new Map(lines.map((l) => [l.slice(66), l.slice(0, 64)]))
  const remote = new Map(published.map((l) => [l.slice(66), l.slice(0, 64)]))
  let bad = 0
  for (const [f, h] of remote) {
    const lh = local.get(f)
    if (lh === undefined) (bad++, console.log(`MISSING locally: ${f}`))
    else if (lh !== h) (bad++, console.log(`DIFFERENT: ${f}\n  published ${h}\n  local     ${lh}`))
  }
  for (const f of local.keys()) if (!remote.has(f)) (bad++, console.log(`EXTRA locally: ${f}`))
  console.log(bad === 0 ? `OK: ${remote.size} files match the published manifest (manifest sha256 ${manifestHash})` : `${bad} difference(s)`)
  process.exit(bad === 0 ? 0 : 1)
}

writeFileSync(join(dist, MANIFEST), manifest)
process.stdout.write(manifest)
console.log(`\n${lines.length} files · manifest sha256 ${manifestHash} · written dist/${MANIFEST}`)

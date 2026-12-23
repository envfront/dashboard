import { describe, expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { injectSri, sriHash } from './sri'

const html = `<!doctype html><html><head>
<script type="module" crossorigin src="/assets/index-abc.js"></script>
<link rel="modulepreload" crossorigin href="/assets/vendor-def.js">
<link rel="stylesheet" crossorigin href="/assets/index-ghi.css">
<link rel="icon" href="/favicon.svg">
<script src="https://cdn.example.com/x.js"></script>
<script src="/assets/already.js" integrity="sha384-zzz"></script>
</head><body></body></html>`

describe('injectSri', () => {
  const lookup = (u: string) => (u.startsWith('/assets/') && !u.includes('already') ? `sha384-H(${u})` : null)
  const out = injectSri(html, lookup)
  test('scripts and stylesheets/modulepreload get integrity, crossorigin kept', () => {
    expect(out).toContain('<script type="module" crossorigin src="/assets/index-abc.js" integrity="sha384-H(/assets/index-abc.js)"></script>')
    expect(out).toContain('<link rel="modulepreload" crossorigin href="/assets/vendor-def.js" integrity="sha384-H(/assets/vendor-def.js)">')
    expect(out).toContain('<link rel="stylesheet" crossorigin href="/assets/index-ghi.css" integrity="sha384-H(/assets/index-ghi.css)">')
  })
  test('adds crossorigin when missing', () => {
    expect(injectSri('<script src="/assets/a.js"></script>', () => 'sha384-x')).toBe('<script src="/assets/a.js" integrity="sha384-x" crossorigin="anonymous"></script>')
  })
  test('leaves icons, external and pre-hashed tags alone', () => {
    expect(out).toContain('<link rel="icon" href="/favicon.svg">')
    expect(out).toContain('<script src="https://cdn.example.com/x.js"></script>')
    expect(out).toContain('<script src="/assets/already.js" integrity="sha384-zzz"></script>')
  })
  test('unknown asset untouched', () => {
    expect(injectSri('<script src="/assets/missing.js"></script>', () => null)).toBe('<script src="/assets/missing.js"></script>')
  })
})

describe('sriHash', () => {
  test('matches node sha384 base64', async () => {
    const want = 'sha384-' + createHash('sha384').update('hello').digest('base64')
    expect(await sriHash('hello')).toBe(want)
    expect(await sriHash(new TextEncoder().encode('hello'))).toBe(want)
  })
})

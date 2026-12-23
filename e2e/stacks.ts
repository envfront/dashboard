// Runs what the Setup SDK tab tells people to paste (src/lib/stacks.ts). For every stack: a bare app, the packages from
// npm, the tab's files as they are, a type check, a production build, then a browser on it. The page must show the
// published value, take over a second release while it is open, and (Vite stacks) start from its bundle with the
// delivery server gone. Releases are signed here, by a small delivery server of this script: no envfront stack needed.
//
//   bun e2e/stacks.ts               # every stack
//   bun e2e/stacks.ts next node     # only these
// WORK=/some/folder keeps the apps there (default: a temp dir, removed at the end). Needs node, npm and a Chromium or Chrome.
import { chromium, type Browser } from 'playwright'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { generateSigningKey, hash, marshalPayload, sign, type Envelope } from '../src/crypto/bundle'
import { isStack, setupSteps, STACKS, type StackId } from '../src/lib/stacks'

const PROJECT = 'prj_01STACKSCHECK'
const ENVIRONMENT = 'production'
const V1 = 'https://api.example.com/first'
const V2 = 'https://api.example.com/second'

// ---- delivery: latest + events, one release at a time ----
const key = generateSigningKey()
let head: { envelope: Envelope; hash: string; version: number } | null = null
const listeners = new Set<ReadableStreamDefaultController<string>>()
const event = () => `event: release\ndata: ${JSON.stringify(head!.envelope)}\n\n`

function publish(apiUrl: string, fresh = false) {
  const prev = fresh ? null : head
  const payload = marshalPayload({
    v: 1,
    project: PROJECT,
    env: ENVIRONMENT,
    version: (prev?.version ?? 0) + 1,
    issued_at: Math.floor(Date.now() / 1000),
    expires_at: null,
    prev: prev?.hash ?? null,
    kid: key.kid,
    values: { API_URL: apiUrl, FEATURE_X: 'on' },
  })
  head = { envelope: sign(key.secret, payload), hash: hash(payload), version: (prev?.version ?? 0) + 1 }
  if (!fresh) for (const l of listeners) l.enqueue(event())
}

const cors = { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'etag' }
const cdn = Bun.serve({
  port: 0,
  idleTimeout: 0,
  fetch(req) {
    const path = new URL(req.url).pathname
    const base = `/v1/p/${PROJECT}/${ENVIRONMENT}`
    if (path === `${base}/latest`) {
      const etag = `"${head!.hash}"`
      if (req.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers: { ...cors, etag } })
      return Response.json(head!.envelope, { headers: { ...cors, etag, 'cache-control': 'no-cache' } })
    }
    if (path === `${base}/events`) {
      let me: ReadableStreamDefaultController<string>
      const body = new ReadableStream<string>({
        start(c) {
          me = c
          listeners.add(c)
          c.enqueue(': hello\n\n')
        },
        cancel: () => void listeners.delete(me),
      })
      return new Response(body, { headers: { ...cors, 'content-type': 'text/event-stream', 'cache-control': 'no-store' } })
    }
    return new Response('not found', { status: 404, headers: cors })
  },
})

// ---- the bare apps ----
const page = (root: string, script: string) => `<!doctype html><html lang="en"><head><meta charset="UTF-8" /><title>stack</title></head><body><div id="${root}"></div><script type="module" src="${script}"></script></body></html>\n`
const tsconfig = (extra: object = {}, include = ['src']) =>
  JSON.stringify({
    compilerOptions: { target: 'ES2022', lib: ['ES2023', 'DOM', 'DOM.Iterable'], module: 'ESNext', moduleResolution: 'bundler', strict: true, noEmit: true, skipLibCheck: true, resolveJsonModule: true, isolatedModules: true, ...extra },
    include,
  })
type App = {
  /** Beside what the tab installs: what the framework's own starter brings. */
  needs: string[]
  files: Record<string, string>
  build: string[]
  /** Left out for a program without a page. */
  serve?: (port: number) => string
  /** The bundle carries a release: it must start with the delivery server gone. */
  embeds?: boolean
  /** Where the blocks without a file name go for the type check. */
  loose: string
}
const APPS: Record<StackId, App> = {
  react: {
    needs: ['react', 'react-dom', '@types/react', '@types/react-dom', '@vitejs/plugin-react', 'vite', 'typescript@5'],
    files: { 'index.html': page('root', '/src/main.tsx'), 'tsconfig.json': tsconfig({ jsx: 'react-jsx' }) },
    build: ['npx vite build', 'npx tsc'],
    serve: (p) => `npx vite preview --strictPort --port ${p}`,
    embeds: true,
    loose: 'src',
  },
  next: {
    needs: ['next', 'react', 'react-dom', '@types/react', '@types/react-dom', '@types/node', 'typescript@5'],
    files: { 'app/page.tsx': "import { ApiUrl } from './api-url'\n\nexport default function Page() {\n  return <ApiUrl />\n}\n" },
    build: ['npx next build'],
    serve: (p) => `npx next start -p ${p}`,
    loose: 'app',
  },
  vue: {
    needs: ['vue', '@vitejs/plugin-vue', 'vite', 'typescript@5', 'vue-tsc'],
    files: { 'index.html': page('app', '/src/main.ts'), 'tsconfig.json': tsconfig(), 'src/main.ts': "import { createApp } from 'vue'\nimport App from './App.vue'\n\ncreateApp(App).mount('#app')\n" },
    build: ['npx vite build', 'npx vue-tsc'],
    serve: (p) => `npx vite preview --strictPort --port ${p}`,
    embeds: true,
    loose: 'src',
  },
  svelte: {
    needs: ['svelte', '@sveltejs/vite-plugin-svelte', 'vite', 'typescript@5', 'svelte-check'],
    files: { 'index.html': page('app', '/src/main.ts'), 'tsconfig.json': tsconfig(), 'src/main.ts': "import { mount } from 'svelte'\nimport App from './App.svelte'\n\nmount(App, { target: document.getElementById('app')! })\n" },
    build: ['npx vite build', 'npx svelte-check --threshold error'],
    serve: (p) => `npx vite preview --strictPort --port ${p}`,
    embeds: true,
    loose: 'src',
  },
  vanilla: {
    needs: ['vite', 'typescript@5'],
    files: { 'index.html': page('app', '/src/main.ts'), 'tsconfig.json': tsconfig() },
    build: ['npx vite build', 'npx tsc'],
    serve: (p) => `npx vite preview --strictPort --port ${p}`,
    embeds: true,
    loose: 'src',
  },
  node: {
    needs: ['typescript@5', '@types/node', 'tsx'],
    files: { 'tsconfig.json': tsconfig({ types: ['node'] }) },
    build: ['npx tsc'],
    loose: 'src',
  },
  other: {
    needs: ['typescript@5', 'esbuild'],
    files: { 'index.html': page('app', '/index.js'), 'tsconfig.json': tsconfig() },
    build: ['npx tsc', 'npx esbuild src/index.ts --bundle --format=esm --outfile=index.js'],
    serve: (p) => `npx esbuild --log-level=error --servedir=. --serve=127.0.0.1:${p}`,
    loose: 'src',
  },
}

// ---- running them ----
const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number }
      s.close(() => resolve(port))
    })
  })

async function sh(cwd: string, cmd: string) {
  const p = Bun.spawn(['bash', '-c', cmd], { cwd, stdout: 'pipe', stderr: 'pipe', env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1', CI: '1' } })
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited])
  if (code) throw new Error(`${cmd}: exit ${code}\n${(out + err).slice(-3000)}`)
  return out + err
}

async function until<T>(what: string, ms: number, f: () => Promise<T | false | undefined | null>): Promise<T> {
  const end = Date.now() + ms
  let last = ''
  while (Date.now() < end) {
    try {
      const v = await f()
      if (v) return v
    } catch (e) {
      last = (e as Error).message.split('\n')[0]!
    }
    await Bun.sleep(100)
  }
  throw new Error(`timed out: ${what} ${last}`)
}

async function checkPage(browser: Browser, dir: string, app: App) {
  const port = await freePort()
  const server = Bun.spawn(['bash', '-c', `exec ${app.serve!(port)}`], { cwd: dir, stdin: 'pipe', stdout: 'ignore', stderr: 'inherit' }) // esbuild stops serving when stdin closes
  const url = `http://localhost:${port}/`
  try {
    await until('the app to answer', 30_000, async () => (await fetch(url)).ok)
    const ctx = await browser.newContext()
    const tab = await ctx.newPage()
    const errors: string[] = []
    tab.on('pageerror', (e) => errors.push(e.message))
    tab.on('console', (m) => m.type() === 'error' && !/favicon/.test(m.location().url) && errors.push(m.text()))
    await tab.goto(url)
    await tab.getByText(V1, { exact: true }).waitFor({ timeout: 10_000 })
    await until('the live connection', 10_000, async () => listeners.size > 0)
    const loads = await tab.evaluate(() => performance.timeOrigin)
    publish(V2)
    await tab.getByText(V2, { exact: true }).waitFor({ timeout: 10_000 })
    if ((await tab.evaluate(() => performance.timeOrigin)) !== loads) throw new Error('the page reloaded')
    // again, as a returning visitor: what the browser kept must not upset the first render
    await tab.reload()
    await tab.getByText(V2, { exact: true }).waitFor({ timeout: 10_000 })
    if (errors.length) throw new Error(`errors in the page:\n${errors.join('\n')}`)
    await ctx.close()
    if (app.embeds) {
      const offline = await browser.newContext()
      await offline.route(`http://localhost:${cdn.port}/**`, (r) => r.abort())
      const lone = await offline.newPage()
      await lone.goto(url)
      await lone.getByText(V1, { exact: true }).waitFor({ timeout: 10_000 })
      await offline.close()
    }
  } finally {
    server.kill()
    await server.exited
  }
}

/** The program of the Node tab: the first value, then the next one from polling (5 s here, the SDK's floor). */
async function checkProgram(dir: string) {
  const envTs = join(dir, 'src/env.ts')
  writeFileSync(envTs, (await Bun.file(envTs).text()).replace('60_000', '5_000'))
  writeFileSync(join(dir, 'src/run.ts'), "import { env } from './env'\n\nconsole.log(env.get('API_URL'))\nenv.subscribe((v) => { console.log(v.API_URL); process.exit(0) })\nsetTimeout(() => process.exit(3), 20_000)\n")
  publish(V1, true)
  const run = sh(dir, 'npx tsx src/run.ts')
  await Bun.sleep(3000)
  publish(V2)
  const out = await run
  if (!out.includes(V1) || !out.includes(V2)) throw new Error(`printed: ${out}`)
}

const only = process.argv.slice(2)
if (!only.every(isStack)) {
  console.error(`stacks: ${STACKS.map((s) => s.id).join(' ')}`)
  process.exit(2)
}
if (only.length !== 1) {
  // one process per stack, each with its own delivery server, three at a time
  await cdn.stop(true)
  const queue = only.length ? [...only] : STACKS.map((s) => s.id as string)
  let bad = 0
  const worker = async () => {
    for (let id = queue.shift(); id; id = queue.shift()) {
      const p = Bun.spawn([process.execPath, import.meta.path, id], { stdout: 'inherit', stderr: 'inherit' })
      if (await p.exited) bad++
    }
  }
  await Promise.all([worker(), worker(), worker()])
  process.exit(bad ? 1 : 0)
}
const id = only[0] as StackId
const work = process.env.WORK ?? mkdtempSync(join(tmpdir(), 'envfront-stacks-'))
const browser = await chromium.launch().catch(() => chromium.launch({ channel: 'chrome' }))
let failed = false
const started = Date.now()
const app = APPS[id]
const dir = join(work, id)
try {
  const steps = setupSteps(id, { projectId: PROJECT, environment: ENVIRONMENT, publicKeys: [key.encoded], baseUrl: 'http://localhost:1', cdnUrl: `http://localhost:${cdn.port}` })
  const write = (file: string, text: string) => {
    mkdirSync(dirname(join(dir, file)), { recursive: true })
    writeFileSync(join(dir, file), text)
  }
  write('package.json', JSON.stringify({ name: `stack-${id}`, private: true, type: 'module' }))
  for (const [file, text] of Object.entries(app.files)) write(file, text)
  await sh(dir, `npm i --no-audit --no-fund ${app.needs.join(' ')}`)
  let n = 0
  for (const b of steps.flatMap((s) => s.blocks)) {
    if (b.lang === 'sh') await sh(dir, b.code)
    else write(b.file ?? `${app.loose}/loose-${++n}.ts`, b.code + '\n')
  }
  publish(V1, true)
  for (const cmd of app.build) await sh(dir, cmd)
  if (app.serve) await checkPage(browser, dir, app)
  else await checkProgram(dir)
  console.log(`ok      ${id}  (${Math.round((Date.now() - started) / 1000)}s)`)
} catch (e) {
  failed = true
  console.log(`FAILED  ${id}: ${(e as Error).message}`)
}
await browser.close()
await cdn.stop(true)
if (!process.env.WORK) rmSync(work, { recursive: true, force: true })
process.exit(failed ? 1 : 0)

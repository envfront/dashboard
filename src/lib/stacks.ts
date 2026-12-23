// The Setup SDK tab: for each stack, the files that make an app read verified values. Every block with a `file` is that
// whole file, ready to paste: e2e/stacks.ts writes them into a new app per stack, builds it, runs it and publishes to it.
// A new stack is an entry in STACKS and a case in setupSteps; add its bare app to e2e/stacks.ts as well.

export const STACKS = [
  { id: 'react', label: 'React' },
  { id: 'next', label: 'Next.js' },
  { id: 'vue', label: 'Vue' },
  { id: 'svelte', label: 'Svelte' },
  { id: 'vanilla', label: 'JavaScript' },
  { id: 'node', label: 'Node' },
  { id: 'other', label: 'Other bundler' },
] as const

export type StackId = (typeof STACKS)[number]['id']

export const isStack = (v: unknown): v is StackId => STACKS.some((s) => s.id === v)

export type SetupContext = {
  projectId: string
  /** The environment the app reads unless told otherwise. */
  environment: string
  /** The project's active signing keys. */
  publicKeys: string[]
  /** Dashboard origin (the CLI talks to it) and delivery origin (the SDK does). */
  baseUrl: string
  cdnUrl: string
}

export type SetupBlock = { file?: string; code: string; lang: 'sh' | 'json' | 'ts' | 'tsx' | 'vue' | 'svelte' }
/** `why`: words between backticks are code. */
export type SetupStep = { title: string; why: string; blocks: SetupBlock[] }

export const envfrontJson = (c: SetupContext) =>
  JSON.stringify({ projectId: c.projectId, environments: { default: c.environment }, publicKeys: c.publicKeys, baseUrl: c.baseUrl, cdnUrl: c.cdnUrl }, null, 2)

// ---- steps that several stacks share ----

const install = (why: string, ...commands: string[]): SetupStep => ({ title: 'Install', why, blocks: [{ code: commands.join('\n'), lang: 'sh' }] })

const configFile = (c: SetupContext, reader: string): SetupStep => ({
  title: 'Add envfront.json and commit it',
  why: `One file for the whole project, at its root. ${reader} and the envfront CLI both read it.`,
  blocks: [{ file: 'envfront.json', code: envfrontJson(c), lang: 'json' }],
})

const vitePlugin = (framework?: { name: string; from: string; call: string }): SetupStep => ({
  title: 'Add the Vite plugin',
  why: 'It verifies the latest release and puts it in your bundle, so the first render already has values, offline too. The first time Vite runs it also writes `src/envfront.d.ts`, the names of your keys as types. `vite dev` starts without a release, `vite build` needs one.',
  blocks: [
    {
      file: 'vite.config.ts',
      code: [
        "import { defineConfig } from 'vite'",
        ...(framework ? [`import ${framework.name} from '${framework.from}'`] : []),
        "import envfront from '@envfront/vite'",
        '',
        'export default defineConfig({',
        `  plugins: [${framework ? `${framework.call}, ` : ''}envfront()],`,
        '})',
      ].join('\n'),
      lang: 'ts',
    },
  ],
})

const viteClient: SetupStep = {
  title: 'Create the client',
  why: 'Once, in a module of its own. The plugin fills in both constants at build time, so nothing from `envfront.json` is repeated here.',
  blocks: [
    {
      file: 'src/env.ts',
      code: `import { createEnv } from '@envfront/core'
import type { EnvfrontEnv } from './envfront'

export const env = createEnv<EnvfrontEnv>({
  ...__ENVFRONT_CONFIG__,
  embedded: __ENVFRONT_EMBEDDED__,
})`,
      lang: 'ts',
    },
  ],
}

const outside = (where: string): SetupBlock => ({
  code: `// ${where}
import { env } from './env'

env.get('API_URL')
env.subscribe((values, meta) => console.log('release', meta.version, values))`,
  lang: 'ts',
})

const LIVE = 'A new release reaches the open page by itself: no rebuild, no reload.'

// ---- the stacks ----

export function setupSteps(stack: StackId, c: SetupContext): SetupStep[] {
  switch (stack) {
    case 'react':
      return [
        install('`core` fetches and verifies, `react` has the hooks, `vite` works at build time only.', 'npm i @envfront/core @envfront/react', 'npm i -D @envfront/vite'),
        configFile(c, 'The Vite plugin'),
        vitePlugin({ name: 'react', from: '@vitejs/plugin-react', call: 'react()' }),
        viteClient,
        {
          title: 'Wrap the app',
          why: 'The fallback shows only when the bundle holds no release yet.',
          blocks: [
            {
              file: 'src/main.tsx',
              code: `import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { EnvProvider } from '@envfront/react'
import { env } from './env'
import App from './App'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <EnvProvider env={env} fallback={<p>Loading…</p>}>
      <App />
    </EnvProvider>
  </StrictMode>,
)`,
              lang: 'tsx',
            },
          ],
        },
        {
          title: 'Read a value',
          why: LIVE,
          blocks: [
            {
              file: 'src/App.tsx',
              code: `import { useEnvValue } from '@envfront/react'

export default function App() {
  const apiUrl = useEnvValue('API_URL') // renders again only when API_URL changes
  return <p>{apiUrl}</p>
}`,
              lang: 'tsx',
            },
            outside('outside components: a fetch helper, analytics'),
          ],
        },
      ]

    case 'next':
      return [
        install('`node` verifies on the server, `core` and `react` keep the page live in the browser.', 'npm i @envfront/core @envfront/react @envfront/node'),
        configFile(c, 'Your app'),
        {
          title: 'Share the config',
          why: 'The server and the browser each verify with the same public keys.',
          blocks: [
            {
              file: 'lib/env-config.ts',
              code: `import envfront from '../envfront.json'

export const envConfig = {
  projectId: envfront.projectId,
  environment: envfront.environments.default,
  publicKeys: envfront.publicKeys,
  baseUrl: envfront.cdnUrl,
}`,
              lang: 'ts',
            },
          ],
        },
        {
          title: 'Create the client',
          why: 'One live client per tab. On the server each render gets its own, which never touches the network.',
          blocks: [
            {
              file: 'app/env-provider.tsx',
              code: `'use client'
import type { ReactNode } from 'react'
import { createEnv, type Env, type Envelope } from '@envfront/core'
import { EnvProvider } from '@envfront/react'
import { envConfig } from '../lib/env-config'

let browserEnv: Env | undefined

function getEnv(embedded: Envelope): Env {
  if (typeof window === 'undefined') return createEnv({ ...envConfig, embedded, autoStart: false })
  // memory: the page always brings a release, and the first render must match the server's HTML
  return (browserEnv ??= createEnv({ ...envConfig, embedded, persist: 'memory' }))
}

export function ClientEnv({ embedded, children }: { embedded: Envelope; children: ReactNode }) {
  return <EnvProvider env={getEnv(embedded)}>{children}</EnvProvider>
}`,
              lang: 'tsx',
            },
          ],
        },
        {
          title: 'Wrap the app',
          why: 'The server verifies the latest release and hands it to the browser, which verifies it again. Publish a release before you run `next build`.',
          blocks: [
            {
              file: 'app/layout.tsx',
              code: `import type { ReactNode } from 'react'
import { fetchEnv } from '@envfront/node'
import { envConfig } from '../lib/env-config'
import { ClientEnv } from './env-provider'

export const revalidate = 60 // static pages pick up a new release within a minute or two

export default async function RootLayout({ children }: { children: ReactNode }) {
  const { envelope } = await fetchEnv(envConfig)
  return (
    <html lang="en">
      <body>
        <ClientEnv embedded={envelope}>{children}</ClientEnv>
      </body>
    </html>
  )
}`,
              lang: 'tsx',
            },
          ],
        },
        {
          title: 'Read a value',
          why: `In client components: ${LIVE.charAt(0).toLowerCase()}${LIVE.slice(1)}`,
          blocks: [
            {
              file: 'app/api-url.tsx',
              code: `'use client'
import { useEnvValue } from '@envfront/react'

export function ApiUrl() {
  const apiUrl = useEnvValue('API_URL') // renders again only when API_URL changes
  return <p>{apiUrl}</p>
}`,
              lang: 'tsx',
            },
            {
              code: `// server components and route handlers; the release is kept in memory for 30 seconds
import { fetchEnv } from '@envfront/node'
import { envConfig } from '../lib/env-config'

const { values } = await fetchEnv(envConfig)
values.API_URL`,
              lang: 'ts',
            },
          ],
        },
      ]

    case 'vue':
      return [
        install('`core` fetches and verifies, `vue` has the composables (Vue 3), `vite` works at build time only.', 'npm i @envfront/core @envfront/vue', 'npm i -D @envfront/vite'),
        configFile(c, 'The Vite plugin'),
        vitePlugin({ name: 'vue', from: '@vitejs/plugin-vue', call: 'vue()' }),
        viteClient,
        {
          title: 'Wrap the app',
          why: 'The fallback shows only when the bundle holds no release yet.',
          blocks: [
            {
              file: 'src/App.vue',
              code: `<script setup lang="ts">
import { EnvProvider } from '@envfront/vue'
import { env } from './env'
import Page from './Page.vue'
</script>

<template>
  <EnvProvider :env="env">
    <template #fallback><p>Loading…</p></template>
    <Page />
  </EnvProvider>
</template>`,
              lang: 'vue',
            },
          ],
        },
        {
          title: 'Read a value',
          why: LIVE,
          blocks: [
            {
              file: 'src/Page.vue',
              code: `<script setup lang="ts">
import { useEnvValue } from '@envfront/vue'

const apiUrl = useEnvValue('API_URL') // a ref; triggers only when API_URL changes
</script>

<template>
  <p>{{ apiUrl }}</p>
</template>`,
              lang: 'vue',
            },
            outside('outside components: a fetch helper, a Pinia store'),
          ],
        },
      ]

    case 'svelte':
      return [
        install('`core` fetches and verifies, `svelte` has the stores (Svelte 4 and 5), `vite` works at build time only.', 'npm i @envfront/core @envfront/svelte', 'npm i -D @envfront/vite'),
        configFile(c, 'The Vite plugin'),
        vitePlugin({ name: '{ svelte }', from: '@sveltejs/vite-plugin-svelte', call: 'svelte()' }),
        viteClient,
        {
          title: 'Wrap the app',
          why: 'The fallback shows only when the bundle holds no release yet.',
          blocks: [
            {
              file: 'src/App.svelte',
              code: `<script lang="ts">
  import EnvProvider from '@envfront/svelte/EnvProvider.svelte'
  import { env } from './env'
  import Page from './Page.svelte'
</script>

<EnvProvider {env}>
  <p slot="fallback">Loading…</p>
  <Page />
</EnvProvider>`,
              lang: 'svelte',
            },
          ],
        },
        {
          title: 'Read a value',
          why: LIVE,
          blocks: [
            {
              file: 'src/Page.svelte',
              code: `<script lang="ts">
  import { envValue } from '@envfront/svelte'
  import { env } from './env'

  const apiUrl = envValue(env, 'API_URL') // a store; notifies only when API_URL changes
</script>

<p>{$apiUrl}</p>`,
              lang: 'svelte',
            },
            outside('outside components: a fetch helper, analytics'),
          ],
        },
      ]

    case 'vanilla':
      return [
        install('For an app built with Vite, without a framework. `core` fetches and verifies, `vite` works at build time only.', 'npm i @envfront/core', 'npm i -D @envfront/vite'),
        configFile(c, 'The Vite plugin'),
        vitePlugin(),
        viteClient,
        {
          title: 'Read a value',
          why: LIVE,
          blocks: [
            {
              file: 'src/main.ts',
              code: `import { env } from './env'

function render() {
  document.querySelector('#app')!.textContent = env.get('API_URL') ?? ''
}

env.ready.then(render)
env.subscribe(render)`,
              lang: 'ts',
            },
          ],
        },
      ]

    case 'node':
      return [
        install('For servers, workers and edge functions: Node 20 or newer, Bun, Deno, Cloudflare Workers.', 'npm i @envfront/node'),
        configFile(c, 'Your app'),
        {
          title: 'Create the client',
          why: 'For a process that keeps running. It asks for a new release every minute and does not keep the process alive.',
          blocks: [
            {
              file: 'src/env.ts',
              code: `import { createNodeEnv } from '@envfront/node'
import envfront from '../envfront.json' with { type: 'json' }

export const env = createNodeEnv({
  projectId: envfront.projectId,
  environment: process.env.ENVFRONT_ENV ?? envfront.environments.default,
  publicKeys: envfront.publicKeys,
  baseUrl: envfront.cdnUrl,
  pollInterval: 60_000,
})
env.on('error', (e) => console.error('envfront:', e.reason, e.message))

await env.ready
if (!env.version) throw new Error('envfront: no verified release to start with')`,
              lang: 'ts',
            },
          ],
        },
        {
          title: 'Read a value',
          why: 'Read it where you use it, not once at start, so a new release takes effect without a restart.',
          blocks: [
            {
              code: `import { env } from './env'

env.get('API_URL')
env.subscribe((values, meta) => console.log('release', meta.version, values))`,
              lang: 'ts',
            },
          ],
        },
        {
          title: 'Or fetch once per request',
          why: 'For serverless and edge functions, where nothing keeps running. The verified release is kept in memory for 30 seconds.',
          blocks: [
            {
              code: `import { fetchEnv } from '@envfront/node'
import envfront from '../envfront.json' with { type: 'json' }

const { values } = await fetchEnv({
  projectId: envfront.projectId,
  environment: envfront.environments.default,
  publicKeys: envfront.publicKeys,
  baseUrl: envfront.cdnUrl,
})
values.API_URL`,
              lang: 'ts',
            },
          ],
        },
      ]

    case 'other':
      return [
        install('For webpack, Rspack, esbuild, Parcel and the rest. Add `@envfront/react`, `@envfront/vue` or `@envfront/svelte` for the hooks or stores of your framework.', 'npm i @envfront/core'),
        {
          title: 'Create the client',
          why: 'Once, in a module of its own. Keep the public keys in source control: they decide which releases your app accepts.',
          blocks: [
            {
              file: 'src/env.ts',
              code: `import { createEnv } from '@envfront/core'

export const env = createEnv({
  projectId: '${c.projectId}',
  environment: '${c.environment}',
  publicKeys: [${c.publicKeys.map((k) => `'${k}'`).join(', ')}],
  baseUrl: '${c.cdnUrl}',
})`,
              lang: 'ts',
            },
          ],
        },
        {
          title: 'Start after the first release arrives',
          why: `Only the Vite plugin puts a release in the bundle, so on a first visit the values come from the network. ${LIVE}`,
          blocks: [
            {
              file: 'src/index.ts',
              code: `import { env } from './env'

function render() {
  document.querySelector('#app')!.textContent = env.get('API_URL') ?? ''
}

env.ready.then(render)
env.subscribe(render)`,
              lang: 'ts',
            },
          ],
        },
      ]
  }
}

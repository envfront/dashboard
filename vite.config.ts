import { defineConfig, type Plugin } from 'vite'
import { createHash } from 'node:crypto'
import { injectSri } from './scripts/sri'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath, URL } from 'node:url'

/**
 * Adds integrity="sha384-…" + crossorigin to every local <script>/<link rel=stylesheet|modulepreload> in the
 * built index.html, hashed from the exact bytes Vite emits. Chunks loaded later through Vite's dynamic-import
 * preload helper are not covered by SRI; CSP script-src 'self' still applies to them (see deploy/Caddyfile).
 */
function sri(): Plugin {
  return {
    name: 'envfront-sri',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        const bundle = ctx.bundle
        if (!bundle) return html
        return injectSri(html, (url) => {
          const item = bundle[url.replace(/^\//, '')]
          if (!item) return null
          const data = item.type === 'chunk' ? item.code : item.source
          return 'sha384-' + createHash('sha384').update(data).digest('base64')
        })
      },
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), sri()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    // ENVFRONT_DASHBOARD_PORT pins the port (strict) so the backend's ENVFRONT_DASHBOARD_ORIGIN
    // (Origin/CSRF check) always matches; without it Vite falls back to 44665 and may auto-bump.
    port: Number(process.env.ENVFRONT_DASHBOARD_PORT ?? 44665),
    strictPort: Boolean(process.env.ENVFRONT_DASHBOARD_PORT),
    proxy: { '/v1': { target: process.env.ENVFRONT_API_PROXY ?? 'http://localhost:51528', changeOrigin: true } },
  },
  build: { sourcemap: false, target: 'es2022' },
})

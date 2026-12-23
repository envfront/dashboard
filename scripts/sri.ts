// Subresource Integrity injection for the built index.html. Pure function, unit-tested; used by vite.config.ts.
export type HashLookup = (url: string) => string | null

const TAG_RE = /<(script|link)\b([^>]*)>/g
const ATTR_RE = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g

function attrs(raw: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const m of raw.matchAll(ATTR_RE)) out.set(m[1]!.toLowerCase(), m[2] ?? m[3] ?? m[4] ?? '')
  return out
}

function isLocal(url: string): boolean {
  return !/^(?:[a-z]+:)?\/\//i.test(url) && !url.startsWith('data:')
}

/**
 * Adds integrity + crossorigin to <script src> and <link rel=stylesheet|modulepreload href> tags whose
 * target `lookup` can hash. Tags that already carry integrity, or point off-origin, are left alone.
 */
export function injectSri(html: string, lookup: HashLookup): string {
  return html.replace(TAG_RE, (tag, name: string, raw: string) => {
    const a = attrs(raw)
    if (a.has('integrity')) return tag
    let url: string | undefined
    if (name === 'script') url = a.get('src')
    else {
      const rel = (a.get('rel') ?? '').toLowerCase()
      if (rel === 'stylesheet' || rel === 'modulepreload') url = a.get('href')
    }
    if (!url || !isLocal(url)) return tag
    const hash = lookup(url)
    if (!hash) return tag
    const extra = ` integrity="${hash}"` + (a.has('crossorigin') ? '' : ' crossorigin="anonymous"')
    const trimmed = raw.replace(/\s*\/?$/, '')
    const selfClose = /\/\s*$/.test(raw) ? ' /' : ''
    return `<${name}${trimmed}${extra}${selfClose}>`
  })
}

/** sha384 base64 in the SRI format, from raw bytes or text. */
export async function sriHash(data: Uint8Array | string): Promise<string> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data
  // bun-types vs lib.dom disagree on Uint8Array<ArrayBufferLike>; WebCrypto accepts any typed array view.
  const digest = await crypto.subtle.digest('SHA-384', bytes as unknown as BufferSource)
  let bin = ''
  for (const b of new Uint8Array(digest)) bin += String.fromCharCode(b)
  return 'sha384-' + btoa(bin)
}

/**
 * Only same-origin, absolute-path redirect targets are honoured after auth flows.
 * Rejects protocol-relative (`//evil`), backslash tricks (`/\evil`), schemes
 * (`javascript:`, `https://`) and control characters. Anything else → fallback.
 */
export function safeNext(next: string | null | undefined, fallback = '/'): string {
  if (typeof next !== 'string' || next.length === 0 || next.length > 2048) return fallback
  if (!next.startsWith('/')) return fallback
  if (next.startsWith('//') || next.startsWith('/\\')) return fallback
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(next)) return fallback
  try {
    const u = new URL(next, 'http://envfront.invalid')
    if (u.origin !== 'http://envfront.invalid') return fallback
    return u.pathname + u.search + u.hash
  } catch {
    return fallback
  }
}

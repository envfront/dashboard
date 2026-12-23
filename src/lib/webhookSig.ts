// X-Envfront-Signature: t=<unix>,v1=<hex hmac-sha256(secret, "<t>.<body>")> (contract 10 M2).
// WebCrypto only, so it runs in the browser (verification snippet preview) and in bun tests.
const enc = new TextEncoder()

export const SIGNATURE_TOLERANCE = 300

export type ParsedSignature = { t: number; v1: string[] }

export function parseSignature(header: string): ParsedSignature | null {
  let t: number | null = null
  const v1: string[] = []
  for (const part of header.split(',')) {
    const i = part.indexOf('=')
    if (i < 0) continue
    const k = part.slice(0, i).trim()
    const v = part.slice(i + 1).trim()
    if (k === 't') t = Number(v)
    else if (k === 'v1') v1.push(v.toLowerCase())
  }
  if (t === null || !Number.isFinite(t) || v1.length === 0) return null
  return { t, v1 }
}

export async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(message)))
  let out = ''
  for (const b of sig) out += b.toString(16).padStart(2, '0')
  return out
}

export async function signWebhook(secret: string, body: string, t = Math.floor(Date.now() / 1000)): Promise<string> {
  return `t=${t},v1=${await hmacHex(secret, `${t}.${body}`)}`
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let r = 0
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return r === 0
}

export async function verifyWebhook(
  header: string,
  secret: string,
  body: string,
  nowSec = Math.floor(Date.now() / 1000),
  tolerance = SIGNATURE_TOLERANCE,
): Promise<{ ok: boolean; reason?: string }> {
  const p = parseSignature(header)
  if (!p) return { ok: false, reason: 'malformed header' }
  if (Math.abs(nowSec - p.t) > tolerance) return { ok: false, reason: 'timestamp outside tolerance' }
  const expected = await hmacHex(secret, `${p.t}.${body}`)
  return p.v1.some((v) => constantTimeEqual(v, expected)) ? { ok: true } : { ok: false, reason: 'signature mismatch' }
}

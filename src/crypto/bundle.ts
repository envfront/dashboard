// Mirror of bundle. Keep in sync; vectors/bundle.json is the contract.
import * as ed from '@noble/ed25519'
import { sha256, sha512 } from '@noble/hashes/sha2.js'
import { b64url, b64urlDecode, concat, hex, utf8, utf8Decode } from './util'

ed.hashes.sha512 = sha512

export const DOMAIN = 'envfront/release/v1\n'
export const FORMAT_VERSION = 1
export const PUBLIC_KEY_PREFIX = 'ed25519:'
export const HASH_PREFIX = 'sha256:'
export const KID_PREFIX = 'k_'
export const MAX_KEY_LEN = 128
export const MAX_VALUE_LEN = 8 * 1024
export const CLOCK_SKEW = 300
export const KEY_RE = /^[A-Z][A-Z0-9_]*$/

export type BundleErrorCode =
  | 'unknown_key'
  | 'bad_sig'
  | 'bad_format'
  | 'mismatch'
  | 'rollback'
  | 'future'
  | 'stale'
  | 'too_large'
  | 'bad_chain'

export class BundleError extends Error {
  constructor(
    public code: BundleErrorCode,
    message?: string,
  ) {
    super(message ? `${code}: ${message}` : code)
    this.name = 'BundleError'
  }
}

export type Envelope = { payload: string; sig: string; kid: string }

export type Payload = {
  v: number
  project: string
  env: string
  version: number
  issued_at: number
  expires_at: number | null
  prev: string | null
  kid: string
  values: Record<string, string>
}

export type ChainItem = {
  version: number
  hash: string
  prev: string | null
  kid: string
  sig: string
  issued_at: number
  payload?: string
}

export type KeySet = Map<string, Uint8Array>

export type State = { version: number; hash: string }

export type CheckOptions = {
  project: string
  env: string
  current?: State
  now?: number // unix seconds
  onStale?: 'warn' | 'reject'
  maxPayload?: number
}

export type CheckResult = { gap: boolean; stale: boolean }

export function encodePublicKey(pub: Uint8Array): string {
  return PUBLIC_KEY_PREFIX + b64url(pub)
}

export function parsePublicKey(s: string): Uint8Array {
  if (!s.startsWith(PUBLIC_KEY_PREFIX)) throw new BundleError('bad_format', `public key must start with ${PUBLIC_KEY_PREFIX}`)
  let raw: Uint8Array
  try {
    raw = b64urlDecode(s.slice(PUBLIC_KEY_PREFIX.length))
  } catch {
    throw new BundleError('bad_format', 'public key base64url')
  }
  if (raw.length !== 32) throw new BundleError('bad_format', 'public key must be 32 raw bytes')
  return raw
}

export function kid(pub: Uint8Array): string {
  return KID_PREFIX + hex(sha256(pub)).slice(0, 8)
}

export function hash(payload: Uint8Array): string {
  return HASH_PREFIX + hex(sha256(payload))
}

export function keySet(...encoded: string[]): KeySet {
  const ks: KeySet = new Map()
  for (const e of encoded) {
    const pub = parsePublicKey(e)
    ks.set(kid(pub), pub)
  }
  return ks
}

export type SigningKey = { secret: Uint8Array; pub: Uint8Array; kid: string; encoded: string }

export function generateSigningKey(seed?: Uint8Array): SigningKey {
  const { secretKey, publicKey } = ed.keygen(seed)
  return { secret: secretKey, pub: publicKey, kid: kid(publicKey), encoded: encodePublicKey(publicKey) }
}

export function signingKeyFromSecret(secret: Uint8Array): SigningKey {
  const pub = ed.getPublicKey(secret)
  return { secret, pub, kid: kid(pub), encoded: encodePublicKey(pub) }
}

function signInput(payload: Uint8Array): Uint8Array {
  return concat(utf8(DOMAIN), payload)
}

export function marshalPayload(p: Payload): Uint8Array {
  const values: Record<string, string> = {}
  for (const k of Object.keys(p.values).sort()) values[k] = p.values[k]!
  const ordered = {
    v: p.v,
    project: p.project,
    env: p.env,
    version: p.version,
    issued_at: p.issued_at,
    expires_at: p.expires_at ?? null,
    prev: p.prev ?? null,
    kid: p.kid,
    values,
  }
  return utf8(JSON.stringify(ordered))
}

export function sign(secret: Uint8Array, payload: Uint8Array): Envelope {
  const pub = ed.getPublicKey(secret)
  const sig = ed.sign(signInput(payload), secret)
  return { payload: b64url(payload), sig: b64url(sig), kid: kid(pub) }
}

export function validateValues(values: Record<string, string>): void {
  for (const [k, v] of Object.entries(values)) {
    if (k.length > MAX_KEY_LEN || !KEY_RE.test(k)) throw new BundleError('bad_format', `invalid key ${JSON.stringify(k)}`)
    if (typeof v !== 'string') throw new BundleError('bad_format', `value for ${k} must be string`)
    if (utf8(v).length > MAX_VALUE_LEN) throw new BundleError('too_large', `value for ${k} exceeds ${MAX_VALUE_LEN} bytes`)
  }
}

export function parsePayload(b: Uint8Array): Payload {
  let raw: unknown
  try {
    raw = JSON.parse(utf8Decode(b))
  } catch (e) {
    throw new BundleError('bad_format', String(e))
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new BundleError('bad_format', 'payload must be object')
  const o = raw as Record<string, unknown>
  if (o.v !== FORMAT_VERSION) throw new BundleError('bad_format', `unsupported v=${String(o.v)}`)
  const str = (k: string) => (typeof o[k] === 'string' ? (o[k] as string) : '')
  const project = str('project')
  const env = str('env')
  const k = str('kid')
  if (!project || !env || !k) throw new BundleError('bad_format', 'project, env, kid required')
  if (typeof o.version !== 'number' || !Number.isInteger(o.version) || o.version < 1) throw new BundleError('bad_format', 'version must be >= 1')
  if (typeof o.issued_at !== 'number' || o.issued_at <= 0) throw new BundleError('bad_format', 'issued_at required')
  const expires_at = o.expires_at == null ? null : o.expires_at
  if (expires_at !== null && typeof expires_at !== 'number') throw new BundleError('bad_format', 'expires_at must be number or null')
  const prev = o.prev == null ? null : o.prev
  if (prev !== null && (typeof prev !== 'string' || !prev.startsWith(HASH_PREFIX))) throw new BundleError('bad_format', 'prev must be sha256:<hex>')
  const values = (o.values ?? {}) as Record<string, string>
  if (typeof values !== 'object' || values === null || Array.isArray(values)) throw new BundleError('bad_format', 'values must be object')
  validateValues(values)
  return { v: 1, project, env, version: o.version, issued_at: o.issued_at, expires_at, prev, kid: k, values }
}

export type Verified = { payload: Uint8Array; parsed: Payload; hash: string }

/** Steps 1-3: known kid, valid signature over the exact bytes, parseable payload. */
export function verify(e: Envelope, keys: KeySet): Verified {
  const pub = keys.get(e.kid)
  if (!pub) throw new BundleError('unknown_key', e.kid)
  let payload: Uint8Array
  let sig: Uint8Array
  try {
    payload = b64urlDecode(e.payload)
  } catch {
    throw new BundleError('bad_format', 'payload base64url')
  }
  try {
    sig = b64urlDecode(e.sig)
  } catch {
    throw new BundleError('bad_format', 'sig base64url')
  }
  if (sig.length !== 64) throw new BundleError('bad_format', 'sig must be 64 bytes')
  let ok = false
  try {
    ok = ed.verify(sig, signInput(payload), pub)
  } catch {
    ok = false
  }
  if (!ok) throw new BundleError('bad_sig')
  const parsed = parsePayload(payload)
  if (parsed.kid !== e.kid) throw new BundleError('bad_format', `envelope kid ${e.kid} != payload kid ${parsed.kid}`)
  return { payload, parsed, hash: hash(payload) }
}

/** Steps 4-8 against the client's current state. */
export function check(p: Payload, payload: Uint8Array, o: CheckOptions): CheckResult {
  const r: CheckResult = { gap: false, stale: false }
  if (o.maxPayload && payload.length > o.maxPayload) throw new BundleError('too_large', `payload ${payload.length} > ${o.maxPayload}`)
  if (p.project !== o.project || p.env !== o.env) throw new BundleError('mismatch', `payload ${p.project}/${p.env}, expected ${o.project}/${o.env}`)
  const cur = o.current ?? { version: 0, hash: '' }
  if (p.version <= cur.version) throw new BundleError('rollback', `got ${p.version}, current ${cur.version}`)
  const now = o.now ?? Math.floor(Date.now() / 1000)
  if (p.issued_at > now + CLOCK_SKEW) throw new BundleError('future', `issued_at ${p.issued_at}`)
  if (p.expires_at !== null && now > p.expires_at) {
    r.stale = true
    if (o.onStale === 'reject') throw new BundleError('stale', `expired at ${p.expires_at}`)
  }
  if (cur.version > 0 && (p.prev === null || p.prev !== cur.hash)) r.gap = true
  return r
}

/** Strict server-side rule, mirrored for client-side pre-flight. */
export function checkNext(p: Payload, latestVersion: number, latestHash: string): void {
  if (p.version !== latestVersion + 1) throw new BundleError('bad_chain', `version ${p.version}, expected ${latestVersion + 1}`)
  if (latestVersion === 0) {
    if (p.prev !== null) throw new BundleError('bad_chain', 'genesis must have prev=null')
    return
  }
  if (p.prev === null || p.prev !== latestHash) throw new BundleError('bad_chain', 'prev does not match latest hash')
}

export function verifyChain(items: ChainItem[], keys: KeySet): void {
  if (items.length === 0) return
  const sorted = [...items].sort((a, b) => a.version - b.version)
  for (let i = 0; i < sorted.length; i++) {
    const it = sorted[i]!
    if (i === 0) {
      if (it.version === 1 && it.prev !== null) throw new BundleError('bad_chain', 'genesis has prev')
    } else {
      const prev = sorted[i - 1]!
      if (it.version !== prev.version + 1) throw new BundleError('bad_chain', `version gap ${prev.version} -> ${it.version}`)
      if (it.prev === null || it.prev !== prev.hash) throw new BundleError('bad_chain', `v${it.version} prev does not link to v${prev.version}`)
    }
    if (!it.payload) continue
    let v: Verified
    try {
      v = verify({ payload: it.payload, sig: it.sig, kid: it.kid }, keys)
    } catch (e) {
      if (e instanceof BundleError) throw new BundleError(e.code, `v${it.version}: ${e.message}`)
      throw e
    }
    if (v.hash !== it.hash) throw new BundleError('bad_chain', `v${it.version} hash mismatch`)
    if (v.parsed.version !== it.version) throw new BundleError('bad_chain', `v${it.version} payload version ${v.parsed.version}`)
    if ((v.parsed.prev === null) !== (it.prev === null) || (v.parsed.prev !== null && v.parsed.prev !== it.prev))
      throw new BundleError('bad_chain', `v${it.version} prev mismatch payload/item`)
  }
}

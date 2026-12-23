// In-memory unlocked key material. Never persisted. Lives in a module closure.
import { ApiError } from '@/api/client'
import { fetchMyGrants, fetchUserKey } from '@/api/hooks'
import { decryptUserKey, publicFromPrivate, unwrap } from './keys'
import { signingKeyFromSecret, type SigningKey } from './bundle'

export const IDLE_MS = 15 * 60 * 1000

type Snapshot = { unlocked: boolean; unlockedAt: number | null }

let userPriv: Uint8Array | null = null
let userPub: Uint8Array | null = null
const signing = new Map<string, SigningKey>()
let snapshot: Snapshot = { unlocked: false, unlockedAt: null }
const listeners = new Set<() => void>()
let idleTimer: ReturnType<typeof setTimeout> | null = null
let installed = false

function emit() {
  for (const l of listeners) l()
}

function wipe(b: Uint8Array | null) {
  if (b) b.fill(0)
}

function clearIdle() {
  if (idleTimer) clearTimeout(idleTimer)
  idleTimer = null
}

function touch() {
  if (!snapshot.unlocked) return
  clearIdle()
  idleTimer = setTimeout(() => keystore.lock('idle'), IDLE_MS)
}

function install() {
  if (installed || typeof window === 'undefined') return
  installed = true
  let last = 0
  const onActivity = () => {
    const now = Date.now()
    if (now - last > 5000) {
      last = now
      touch()
    }
  }
  for (const ev of ['mousemove', 'keydown', 'click', 'touchstart', 'scroll']) window.addEventListener(ev, onActivity, { passive: true })
  window.addEventListener('pagehide', () => keystore.lock('pagehide'))
}

export const keystore = {
  subscribe(cb: () => void) {
    listeners.add(cb)
    return () => listeners.delete(cb)
  },
  getSnapshot(): Snapshot {
    return snapshot
  },
  isUnlocked(): boolean {
    return userPriv !== null
  },
  userPub(): Uint8Array | null {
    return userPub
  },
  /** GET /me/user-key → Argon2id → AES-GCM. Throws KeysError('decrypt_failed') on wrong passphrase. */
  async unlock(passphrase: string): Promise<void> {
    const blob = await fetchUserKey()
    const priv = await decryptUserKey(blob, passphrase)
    keystore.unlockWith(priv)
  },
  /** Use directly after key setup so the user does not have to re-enter the passphrase. */
  unlockWith(priv: Uint8Array): void {
    install()
    wipe(userPriv)
    userPriv = priv
    userPub = publicFromPrivate(priv)
    snapshot = { unlocked: true, unlockedAt: Date.now() }
    touch()
    emit()
  },
  lock(_reason?: string): void {
    wipe(userPriv)
    userPriv = null
    userPub = null
    for (const k of signing.values()) wipe(k.secret)
    signing.clear()
    clearIdle()
    if (snapshot.unlocked) {
      snapshot = { unlocked: false, unlockedAt: null }
      emit()
    }
  },
  /** Resolve the project signing key for kid from my grants; cached until lock. */
  async signingKey(pid: string, kid: string): Promise<SigningKey> {
    if (!userPriv) throw new Error('locked')
    const ck = `${pid}:${kid}`
    const cached = signing.get(ck)
    if (cached) return cached
    let grants: Awaited<ReturnType<typeof fetchMyGrants>>
    try {
      grants = await fetchMyGrants(pid)
    } catch (e) {
      if (e instanceof ApiError && e.code === 'cli_only') throw new Error('cli_only: this project is CLI-only; the dashboard never unwraps its signing key. Use `envfront publish` / `envfront key grant`.')
      throw e
    }
    const g = grants.find((x) => x.kid === kid)
    if (!g) throw new Error(`You are not a signer of ${kid}, so this browser cannot use it. Ask a signer to grant you on the Signers tab; if the key has no signers left, rotate it on the Keys tab.`)
    const secret = await unwrap(g.wrapped, userPriv)
    const key = signingKeyFromSecret(secret)
    if (key.kid !== kid) throw new Error(`grant for ${kid} unwrapped to a different key (${key.kid})`)
    signing.set(ck, key)
    return key
  },
  cacheSigningKey(pid: string, key: SigningKey): void {
    signing.set(`${pid}:${key.kid}`, key)
  },
}

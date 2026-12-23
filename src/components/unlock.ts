// Global "please unlock" request, rendered by <UnlockModal/> in the layout.
import { useSyncExternalStore } from 'react'
import { keystore } from '@/crypto/keystore'

type State = { open: boolean }
let state: State = { open: false }
let resolvers: ((ok: boolean) => void)[] = []
const listeners = new Set<() => void>()

function set(s: State) {
  state = s
  for (const l of listeners) l()
}

export const unlockRequest = {
  subscribe(cb: () => void) {
    listeners.add(cb)
    return () => listeners.delete(cb)
  },
  get: () => state,
  /** Resolves true when the keystore is unlocked, false if the user cancels. */
  request(): Promise<boolean> {
    if (keystore.isUnlocked()) return Promise.resolve(true)
    set({ open: true })
    return new Promise((resolve) => resolvers.push(resolve))
  },
  done(ok: boolean) {
    const rs = resolvers
    resolvers = []
    set({ open: false })
    for (const r of rs) r(ok)
  },
}

export const useUnlockRequest = () => useSyncExternalStore(unlockRequest.subscribe, unlockRequest.get, unlockRequest.get)

export const ensureUnlocked = () => unlockRequest.request()

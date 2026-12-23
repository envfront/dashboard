import { useSyncExternalStore } from 'react'
import { keystore } from './keystore'

export function useKeystore() {
  return useSyncExternalStore(keystore.subscribe, keystore.getSnapshot, keystore.getSnapshot)
}

// "Current org" for global error rendering (402 plan_limit / billing_read_only → link to billing).
// Set by OrgLayout / ProjectLayout; read by <ErrorBox/> without needing router hooks.
import { useEffect, useSyncExternalStore } from 'react'
import type { Org } from '@/api/types'

export type OrgCtx = Pick<Org, 'id' | 'slug' | 'name' | 'plan' | 'role'> | null
let current: OrgCtx = null
const listeners = new Set<() => void>()

export const orgCtx = {
  get: () => current,
  set(o: OrgCtx) {
    current = o
    for (const l of listeners) l()
  },
  subscribe(cb: () => void) {
    listeners.add(cb)
    return () => listeners.delete(cb)
  },
}

export const useOrgCtx = () => useSyncExternalStore(orgCtx.subscribe, orgCtx.get, orgCtx.get)

/** Publish the org for the lifetime of the calling component. */
export function useSetOrgCtx(o: OrgCtx) {
  const key = o ? `${o.id}|${o.slug}|${o.plan}|${o.role}` : ''
  useEffect(() => {
    orgCtx.set(o)
    return () => {
      if (orgCtx.get() === o) orgCtx.set(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
}

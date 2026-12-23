// Styled replacement for window.confirm: confirmDialog(opts) resolves true/false; <ConfirmHost/> (mounted once in the
// Layout) renders the modal. Enter confirms, Escape/backdrop cancels. Tests drive it via data-confirm-ok / -cancel.
import { useSyncExternalStore, type ReactNode } from 'react'
import { Modal } from './ui'

export type ConfirmOpts = { title: string; body?: ReactNode; confirmLabel?: string; cancelLabel?: string; danger?: boolean }
type State = { open: boolean; opts: ConfirmOpts | null }

let state: State = { open: false, opts: null }
let resolver: ((ok: boolean) => void) | null = null
const listeners = new Set<() => void>()

function set(s: State) {
  state = s
  for (const l of listeners) l()
}

function done(ok: boolean) {
  const r = resolver
  resolver = null
  set({ open: false, opts: null })
  r?.(ok)
}

export function confirmDialog(opts: ConfirmOpts): Promise<boolean> {
  if (resolver) resolver(false) // a newer question supersedes an unanswered one
  set({ open: true, opts })
  return new Promise((resolve) => {
    resolver = resolve
  })
}

/** Fire-and-forget form for onClick handlers: runs fn only after the user confirmed. */
export function confirmThen(opts: ConfirmOpts, fn: () => void): void {
  void confirmDialog(opts).then((ok) => {
    if (ok) fn()
  })
}

const subscribe = (cb: () => void) => {
  listeners.add(cb)
  return () => {
    listeners.delete(cb)
  }
}
const get = () => state

export function ConfirmHost() {
  const s = useSyncExternalStore(subscribe, get, get)
  if (!s.open || !s.opts) return null
  const o = s.opts
  return (
    <Modal title={o.title} onClose={() => done(false)}>
      <form
        className="space-y-4"
        data-confirm
        onSubmit={(e) => {
          e.preventDefault()
          done(true)
        }}
      >
        {o.body ? <div className="text-sm leading-relaxed whitespace-pre-line text-ink-2">{o.body}</div> : null}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={() => done(false)} data-confirm-cancel>
            {o.cancelLabel ?? 'Cancel'}
          </button>
          <button type="submit" className={`btn ${o.danger ? 'btn-danger' : 'btn-primary'}`} autoFocus data-confirm-ok>
            {o.confirmLabel ?? 'Confirm'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

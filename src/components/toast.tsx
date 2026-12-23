// Short confirmation after an action that changes nothing visible ("Saved", "Copied"). toast(text) from anywhere;
// <ToastHost/> is mounted once in the Layout. Errors stay inline (ErrorBox) next to what caused them.
import { useSyncExternalStore } from 'react'

type Item = { id: number; text: string }
let items: Item[] = []
let seq = 0
const listeners = new Set<() => void>()
const emit = () => {
  for (const l of listeners) l()
}

export function toast(text: string, ms = 2600): void {
  const id = ++seq
  items = [...items.slice(-2), { id, text }]
  emit()
  setTimeout(() => {
    items = items.filter((i) => i.id !== id)
    emit()
  }, ms)
}

const subscribe = (cb: () => void) => {
  listeners.add(cb)
  return () => {
    listeners.delete(cb)
  }
}
const get = () => items

export function ToastHost() {
  const list = useSyncExternalStore(subscribe, get, get)
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[70] flex flex-col items-center gap-2 px-4" role="status" aria-live="polite" data-toasts>
      {list.map((t) => (
        <div key={t.id} className="toast flex items-center gap-2 px-3.5 py-2 text-[0.8125rem] font-medium" data-toast>
          <svg className="h-4 w-4 shrink-0 text-go" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
            <path d="M5 10l3.5 3.5L15 7" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          {t.text}
        </div>
      ))}
    </div>
  )
}

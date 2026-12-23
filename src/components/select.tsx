// Custom dropdown replacing the native <select>: same look as .input, a styled listbox instead of the OS popup,
// full keyboard support (arrows, Home/End, Enter/Space, Escape, type-ahead) and ARIA combobox/listbox roles.
// The trigger carries data-value, every option data-option, so tests can read and drive it without a <select>.
import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { edge, findByPrefix, normalizeOptions, optionLabel, step, type SelectOption } from '@/lib/select'

type DataAttrs = { [key: `data-${string}`]: string | number | boolean | undefined }

type Props<T extends string> = DataAttrs & {
  value: T
  onChange: (value: T) => void
  options: readonly (T | SelectOption<T>)[]
  disabled?: boolean
  /** Extra classes for the trigger (width, …). */
  className?: string
  /** Shown when `value` matches no option. */
  placeholder?: string
  'aria-label'?: string
  id?: string
}

export function Select<T extends string>({ value, onChange, options, disabled, className = '', placeholder = '—', ...rest }: Props<T>) {
  const opts = normalizeOptions(options)
  const listId = useId()
  const wrap = useRef<HTMLDivElement>(null)
  const btn = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [hi, setHi] = useState(-1)
  const [pos, setPos] = useState<CSSProperties>({})
  const typed = useRef({ text: '', at: 0 })
  const selectedIdx = opts.findIndex((o) => o.value === value)
  const current = selectedIdx >= 0 ? optionLabel(opts[selectedIdx]!) : placeholder

  const place = () => {
    const r = btn.current?.getBoundingClientRect()
    if (!r) return
    const below = window.innerHeight - r.bottom
    const style: CSSProperties = { position: 'fixed', left: r.left, minWidth: r.width, maxHeight: Math.max(120, Math.min(240, below - 8 > 120 ? below - 8 : window.innerHeight - 16)) }
    if (below < 160 && r.top > below) style.bottom = window.innerHeight - r.top + 4
    else style.top = r.bottom + 4
    setPos(style)
  }
  const show = (highlight = selectedIdx >= 0 ? selectedIdx : edge(opts, 'first')) => {
    if (disabled) return
    place()
    setHi(highlight)
    setOpen(true)
  }
  const hide = () => {
    setOpen(false)
    setHi(-1)
  }
  const choose = (i: number) => {
    const o = opts[i]
    if (!o || o.disabled) return
    hide()
    if (o.value !== value) onChange(o.value)
    btn.current?.focus()
  }

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) hide()
    }
    const onMove = () => place()
    document.addEventListener('mousedown', onDown)
    window.addEventListener('resize', onMove)
    window.addEventListener('scroll', onMove, true)
    return () => {
      document.removeEventListener('mousedown', onDown)
      window.removeEventListener('resize', onMove)
      window.removeEventListener('scroll', onMove, true)
    }
  }, [open])

  useEffect(() => {
    if (open && hi >= 0) document.getElementById(`${listId}-${hi}`)?.scrollIntoView({ block: 'nearest' })
  }, [open, hi, listId])

  const onKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return
    switch (e.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        e.preventDefault()
        const delta = e.key === 'ArrowDown' ? 1 : -1
        if (!open) return show(step(opts, selectedIdx, delta) === selectedIdx && selectedIdx >= 0 ? selectedIdx : step(opts, selectedIdx, delta))
        setHi((h) => step(opts, h, delta))
        return
      }
      case 'Home':
      case 'End':
        if (!open) return
        e.preventDefault()
        setHi(edge(opts, e.key === 'Home' ? 'first' : 'last'))
        return
      case 'Enter':
      case ' ':
        e.preventDefault()
        if (!open) return show()
        choose(hi)
        return
      case 'Escape':
        if (open) {
          e.preventDefault()
          hide()
        }
        return
      case 'Tab':
        if (open) hide()
        return
      default: {
        if (e.key.length !== 1 || e.altKey || e.ctrlKey || e.metaKey) return
        const now = Date.now()
        typed.current = { text: (now - typed.current.at < 800 ? typed.current.text : '') + e.key, at: now }
        const from = open ? hi : selectedIdx
        const i = findByPrefix(opts, typed.current.text, from)
        if (i < 0) return
        if (open) setHi(i)
        else choose(i)
      }
    }
  }

  return (
    <div ref={wrap} className="relative inline-block max-w-full align-middle">
      <button
        ref={btn}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open && hi >= 0 ? `${listId}-${hi}` : undefined}
        className={`input flex items-center justify-between gap-2 text-left disabled:cursor-not-allowed disabled:opacity-60 ${open ? 'border-go' : ''} ${className}`}
        disabled={disabled}
        data-value={value}
        onClick={() => (open ? hide() : show())}
        onKeyDown={onKey}
        onBlur={(e) => {
          if (open && !wrap.current?.contains(e.relatedTarget as Node | null)) hide()
        }}
        {...rest}
      >
        <span className={`truncate ${selectedIdx < 0 ? 'text-muted' : ''}`}>{current}</span>
        <svg className={`h-3.5 w-3.5 shrink-0 text-muted transition-transform ${open ? 'rotate-180' : ''}`} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M6 8l4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open ? (
        // onClick preventDefault: when the Select sits inside a <label> (Field), a click in the list would otherwise
        // activate the label, which re-dispatches the click to the trigger and reopens the list.
        <ul role="listbox" id={listId} aria-label={rest['aria-label']} style={pos} onClick={(e) => e.preventDefault()} className="popover z-[60] overflow-auto py-1 text-sm" data-select-list>
          {opts.map((o, i) => (
            <li
              key={o.value}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={o.value === value}
              aria-disabled={o.disabled || undefined}
              data-option={o.value}
              className={`mx-1 flex cursor-pointer items-center rounded-[5px] justify-between gap-3 px-2 py-1.5 ${i === hi ? 'bg-wash' : ''} ${o.disabled ? 'cursor-not-allowed opacity-50' : ''} ${o.value === value ? 'font-medium' : ''}`}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => !o.disabled && setHi(i)}
              onClick={(e) => {
                e.preventDefault()
                choose(i)
              }}
            >
              <span className="truncate">{optionLabel(o)}</span>
              {o.value === value ? (
                <svg className="h-3.5 w-3.5 shrink-0 text-ink-2" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
                  <path d="M5 10l3.5 3.5L15 7" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

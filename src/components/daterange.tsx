// Date-range picker replacing two native <input type=date>: one trigger showing "8 Aug – 5 Nov 2026", a popover with
// presets on the left and two months on the right. Click a start day then an end day (hover previews the span);
// presets apply at once. Dates after `max` (today) are disabled; the span is capped at `maxDays` (the API limit).
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { WEEKDAYS, fmtRange, monthGrid, monthLabel, normalizeRange, presets, shiftMonth, spanDays, todayISO, ym, type Range } from '@/lib/dates'

type Props = { value: Range; onChange: (r: Range) => void; maxDays?: number; max?: string; className?: string } & { [key: `data-${string}`]: string | boolean | undefined }

export function DateRangePicker({ value, onChange, maxDays = 92, max = todayISO(), className = '', ...rest }: Props) {
  const wrap = useRef<HTMLDivElement>(null)
  const btn = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<CSSProperties>({})
  const [view, setView] = useState(() => shiftMonth(ym(value.to).year, ym(value.to).month, -1))
  const [start, setStart] = useState<string | null>(null) // first click of a new range
  const [hover, setHover] = useState<string | null>(null)
  const list = presets(max, maxDays)
  const activePreset = list.find((p) => p.range.from === value.from && p.range.to === value.to)?.id

  const place = () => {
    const r = btn.current?.getBoundingClientRect()
    if (!r) return
    const width = Math.min(640, window.innerWidth - 16)
    const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8))
    const style: CSSProperties = { position: 'fixed', left, width }
    if (window.innerHeight - r.bottom < 360 && r.top > 360) style.bottom = window.innerHeight - r.top + 4
    else style.top = r.bottom + 4
    setPos(style)
  }
  const show = () => {
    place()
    const end = ym(value.to)
    setView(shiftMonth(end.year, end.month, -1))
    setStart(null)
    setHover(null)
    setOpen(true)
  }
  const hide = () => {
    setOpen(false)
    setStart(null)
    setHover(null)
  }
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) hide()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        hide()
        btn.current?.focus()
      }
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [open])

  const commit = (r: Range) => {
    onChange(r)
    hide()
    btn.current?.focus()
  }
  const pick = (iso: string) => {
    if (iso > max) return
    if (!start) {
      setStart(iso)
      setHover(iso)
      return
    }
    commit(normalizeRange(start, iso, maxDays))
  }
  // what the grid paints: the committed range, or the range being built
  const paint: Range = start ? normalizeRange(start, hover ?? start, maxDays) : value
  const second = shiftMonth(view.year, view.month, 1)
  const canNext = new Date(Date.UTC(second.year, second.month, 1)) <= new Date(max + 'T00:00:00Z')

  const Month = ({ year, month }: { year: number; month: number }) => (
    <div className="min-w-0 flex-1">
      <div className="mb-1 text-center text-xs font-medium">{monthLabel(year, month)}</div>
      <div className="grid grid-cols-7 text-center text-[0.6875rem] text-muted">
        {WEEKDAYS.map((w) => (
          <span key={w} className="py-0.5">
            {w}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-7 text-center text-xs" role="grid" aria-label={monthLabel(year, month)}>
        {monthGrid(year, month).map((c) => {
          const disabled = c.iso > max
          const inRange = c.iso >= paint.from && c.iso <= paint.to
          const edge = c.iso === paint.from || c.iso === paint.to
          const isToday = c.iso === max
          return (
            <button
              key={c.iso}
              type="button"
              role="gridcell"
              aria-selected={inRange}
              disabled={disabled}
              data-day={c.iso}
              onMouseEnter={() => start && setHover(c.iso)}
              onClick={() => pick(c.iso)}
              className={`relative h-7 w-full ${!c.inMonth ? 'text-muted' : ''} ${disabled ? 'cursor-not-allowed text-faint opacity-50' : 'hover:bg-wash'} ${
                inRange && c.inMonth ? (edge ? 'rounded-[5px] bg-action text-on-action hover:bg-action' : 'bg-wash/60') : ''
              } ${isToday && !edge ? 'font-semibold underline underline-offset-2' : ''}`}
            >
              {c.day}
            </button>
          )
        })}
      </div>
    </div>
  )

  return (
    <div ref={wrap} className="relative inline-block max-w-full align-middle">
      <button
        ref={btn}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        className={`input flex items-center gap-2 text-left whitespace-nowrap ${open ? 'border-go' : ''} ${className}`}
        onClick={() => (open ? hide() : show())}
        data-value={`${value.from}..${value.to}`}
        {...rest}
      >
        <svg className="h-3.5 w-3.5 shrink-0 text-muted" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <rect x="3" y="4.5" width="14" height="12" rx="1.5" />
          <path d="M3 8.5h14M7 3v3M13 3v3" strokeLinecap="round" />
        </svg>
        <span className="truncate text-[0.8125rem]">{fmtRange(value)}</span>
        <span className="text-[11px] text-muted">{spanDays(value)}d</span>
        <svg className={`ml-auto h-3.5 w-3.5 shrink-0 text-muted transition-transform ${open ? 'rotate-180' : ''}`} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M6 8l4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open ? (
        <div role="dialog" aria-label="Pick a date range" style={pos} onClick={(e) => e.preventDefault()} className="popover z-[60] flex max-w-[calc(100vw-1rem)] flex-wrap gap-3 p-3 text-sm" data-daterange-popover>
          <div className="flex w-32 shrink-0 flex-col gap-0.5 border-r border-rule-soft pr-3">
            {list.map((p) => (
              <button key={p.id} type="button" className={`rounded-md px-2 py-1 text-left text-xs hover:bg-wash ${activePreset === p.id ? 'bg-wash-2 font-medium text-ink hover:bg-wash-2' : 'text-ink-2'}`} onClick={() => commit(p.range)} data-preset={p.id}>
                {p.label}
              </button>
            ))}
          </div>
          <div className="min-w-0 flex-1">
            <div className="mb-1 flex items-center justify-between gap-2">
              <button type="button" className="btn btn-sm" onClick={() => setView(shiftMonth(view.year, view.month, -1))} aria-label="Previous month">
                ‹
              </button>
              <span className="text-xs text-muted">
                {start ? 'Pick the end day' : `${spanDays(value)} day${spanDays(value) === 1 ? '' : 's'}`}
                {maxDays ? <span> · max {maxDays}</span> : null}
              </span>
              <button type="button" className="btn btn-sm" onClick={() => setView(second)} disabled={!canNext} aria-label="Next month">
                ›
              </button>
            </div>
            <div className="flex gap-4">
              <Month year={view.year} month={view.month} />
              <div className="hidden min-w-0 flex-1 sm:block">
                <Month year={second.year} month={second.month} />
              </div>
            </div>
            <p className="mt-2 text-[11px] text-muted">Click a start day, then an end day.</p>
          </div>
        </div>
      ) : null}
    </div>
  )
}

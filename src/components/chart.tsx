// Stacked column chart in plain SVG (no chart library). Drawn at the measured pixel width, so text is real px on a
// phone and on a wide screen. One readout for the hovered/focused day lists every series; the table under the chart
// carries the same numbers without hovering. Colours are CSS variables (theme.css) with their own dark steps.
import { useEffect, useRef, useState } from 'react'
import { labelStep, niceMax } from '@/lib/usage'

export type ChartSeries = { id: string; label: string; color: string }
export type ChartColumn = { key: string; label: string; values: number[] }

const M = { top: 10, right: 20, bottom: 22, left: 40 }
const BAR_MAX = 24
const GAP = 2

function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T | null>(null)
  const [w, setW] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    setW(el.clientWidth)
    const ro = new ResizeObserver(() => setW(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, w]
}

/** Column with a 4px rounded data-end, square at the baseline. */
function topRounded(x: number, y: number, w: number, h: number): string {
  const r = Math.min(4, w / 2, h)
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`
}

export function StackedColumns({
  columns,
  series,
  height = 200,
  format = String,
  unit,
  ariaLabel,
  ...rest
}: {
  columns: ChartColumn[]
  series: ChartSeries[]
  height?: number
  format?: (n: number) => string
  unit: string
  ariaLabel: string
} & { [key: `data-${string}`]: string | boolean | undefined }) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const [active, setActive] = useState<number | null>(null)
  const n = columns.length
  const plotW = Math.max(0, width - M.left - M.right)
  const plotH = height - M.top - M.bottom
  const band = n ? plotW / n : 0
  const barW = Math.max(1, Math.min(BAR_MAX, band - GAP))
  const totals = columns.map((c) => c.values.reduce((s, v) => s + v, 0))
  const top = niceMax(Math.max(0, ...totals))
  const y = (v: number) => M.top + plotH - (v / top) * plotH
  const ticks = [0, top / 2, top]
  const step = labelStep(band)
  const cur = active !== null ? columns[active] : undefined
  const curTotal = active !== null ? (totals[active] ?? 0) : 0
  const tipLeft = active !== null ? Math.min(Math.max(M.left + band * (active + 0.5), 96), Math.max(96, width - 96)) : 0

  return (
    <div
      ref={ref}
      className="relative outline-none focus-visible:[&_svg]:outline-2 focus-visible:[&_svg]:outline-offset-4"
      tabIndex={0}
      role="group"
      aria-label={`${ariaLabel}. Use the arrow keys to read each day.`}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
        e.preventDefault()
        setActive((a) => (a === null ? n - 1 : Math.min(n - 1, Math.max(0, a + (e.key === 'ArrowRight' ? 1 : -1)))))
      }}
      onBlur={() => setActive(null)}
      onPointerLeave={() => setActive(null)}
    >
      <svg width={width} height={height} role="img" aria-label={ariaLabel} className="block" {...rest}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={M.left} x2={width - M.right} y1={Math.round(y(t)) + 0.5} y2={Math.round(y(t)) + 0.5} stroke={t === 0 ? 'var(--viz-axis)' : 'var(--viz-grid)'} strokeWidth="1" />
            <text x={M.left - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize="11" fill="var(--viz-muted)" className="tabular">
              {format(t)}
            </text>
          </g>
        ))}
        {columns.map((c, i) => {
          const x = M.left + band * i + (band - barW) / 2
          let acc = 0
          const live = c.values.map((v, si) => ({ v, si })).filter((s) => s.v > 0)
          return (
            <g key={c.key}>
              {active === i ? <rect x={M.left + band * i} y={M.top} width={band} height={plotH} fill="var(--viz-hover)" /> : null}
              {live.map((s, k) => {
                const y1 = y(acc)
                acc += s.v
                const y0 = y(acc)
                // 2px surface gap between stacked segments; the topmost segment carries the rounded data-end
                const h = Math.max(1, y1 - y0 - (k < live.length - 1 ? GAP : 0))
                const yy = y1 - h
                const fill = series[s.si]?.color ?? 'var(--viz-other)'
                return k === live.length - 1 ? <path key={s.si} d={topRounded(x, yy, barW, h)} fill={fill} /> : <rect key={s.si} x={x} y={yy} width={barW} height={h} fill={fill} />
              })}
              {(n - 1 - i) % step === 0 ? (
                <text x={M.left + band * (i + 0.5)} y={height - 6} textAnchor="middle" fontSize="11" fill="var(--viz-muted)">
                  {c.label}
                </text>
              ) : null}
              {/* the whole band is the hit target, not just the painted bar */}
              <rect x={M.left + band * i} y={M.top} width={band} height={plotH + M.bottom} fill="transparent" onPointerEnter={() => setActive(i)} onPointerDown={() => setActive(i)} />
            </g>
          )
        })}
      </svg>
      {cur ? (
        <div className="popover pointer-events-none absolute top-1 z-10 w-44 -translate-x-1/2 px-2.5 py-2 text-xs" style={{ left: tipLeft }} role="status" data-chart-tip>
          <div className="mb-1 text-muted">{cur.label}</div>
          {series.length > 1 ? (
            <>
              {series.map((s, si) =>
                (cur.values[si] ?? 0) > 0 ? (
                  <div key={s.id} className="flex items-center gap-1.5">
                    <span className="h-0.5 w-2.5 shrink-0 rounded-full" style={{ background: s.color }} />
                    <b className="tabular font-semibold text-ink">{format(cur.values[si] ?? 0)}</b>
                    <span className="truncate text-muted">{s.label}</span>
                  </div>
                ) : null,
              )}
              <div className="mt-1 border-t border-rule-soft pt-1 text-muted">
                <b className="tabular font-semibold text-ink">{format(curTotal)}</b> {unit} total
              </div>
            </>
          ) : (
            <div className="text-muted">
              <b className="tabular font-semibold text-ink">{format(curTotal)}</b> {unit}
            </div>
          )}
        </div>
      ) : null}
    </div>
  )
}

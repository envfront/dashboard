import { Link, useParams } from '@tanstack/react-router'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { API_URL, api } from '@/api/client'
import { qk, useMembers, useOrg } from '@/api/hooks'
import type { Audit, List } from '@/api/types'
import { CopyText } from '@/components/copy'
import { DateRangePicker } from '@/components/daterange'
import { Select } from '@/components/select'
import { Badge, ErrorBox, Mono, Notice, Spinner, fmtDate, EmptyState, PanelHead, STACK_CAP, STACK_TABLE } from '@/components/ui'
import { ACTION_GROUPS, actionTone, metaChips, metaPretty, relTime, targetHref } from '@/lib/audit'
import { defaultRange } from '@/lib/usage'
import { isOrgAdmin } from './org'

/** On a phone an entry is a line of the event's card: the caption in the margin, the value beside it. */
const PHONE_ENTRY = `max-sm:relative max-sm:block max-sm:min-w-0 max-sm:basis-full max-sm:py-1! max-sm:pr-0! max-sm:pl-16 ${STACK_CAP} max-sm:before:absolute max-sm:before:top-1.5 max-sm:before:left-0`

export function auditExportUrl(apiUrl: string, org: string, from: string, to: string, format: 'csv' | 'jsonl'): string {
  return `${apiUrl}/orgs/${encodeURIComponent(org)}/audit/export?from=${from}&to=${to}&format=${format}`
}

/** Fetches with the session cookie and triggers a browser download. Returns the byte size. */
export async function downloadExport(url: string, filename: string): Promise<number> {
  const res = await fetch(url, { credentials: 'include' })
  if (!res.ok) {
    let code = `http_${res.status}`
    try {
      code = (await res.json()).error?.code ?? code
    } catch {
      /* ignore */
    }
    throw new Error(`export failed: ${code}`)
  }
  const blob = await res.blob()
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
  return blob.size
}

const PAGE_SIZES = ['10', '25', '50', '100'] as const
type PageSize = (typeof PAGE_SIZES)[number]

export function OrgAudit() {
  const { org } = useParams({ from: '/_authed/o/$org' })
  const o = useOrg(org)
  const members = useMembers(org)
  const [range, setRange] = useState(() => defaultRange(30))
  const [action, setAction] = useState('')
  const [actor, setActor] = useState('')
  const [limit, setLimitRaw] = useState<PageSize>('10')
  const [expandAll, setExpandAll] = useState(false)
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [state, setState] = useState<{ busy: boolean; msg: string; err: unknown }>({ busy: false, msg: '', err: null })
  // cursor pagination as pages: cursors[i] is the cursor that opens page i (page 0 = newest, cursor '')
  const [cursors, setCursors] = useState<string[]>([''])
  const page = cursors.length - 1
  const cursor = cursors[page] ?? ''
  const resetPages = () => setCursors([''])
  const setLimit = (v: PageSize) => {
    setLimitRaw(v)
    resetPages()
  }
  const log = useQuery({
    queryKey: [...qk.audit(org), range.from, range.to, action, actor, limit, cursor] as const,
    queryFn: () => {
      const q = new URLSearchParams({ limit, from: range.from, to: range.to })
      if (action) q.set('action', action)
      if (actor) q.set('actor', actor)
      if (cursor) q.set('cursor', cursor)
      return api.get<List<Audit>>(`/orgs/${org}/audit?${q}`)
    },
    placeholderData: keepPreviousData,
  })
  if (!o.data) return <Spinner />
  if (!isOrgAdmin(o.data)) return <Notice tone="warn">Only org admins can read the audit log.</Notice>
  const items = log.data?.items ?? []
  const nextCursor = log.data?.next_cursor ?? null
  const first = page * Number(limit) + 1
  const who = new Map((members.data ?? []).map((m) => [m.user_id, m.email]))
  const doExport = async (format: 'csv' | 'jsonl') => {
    setState({ busy: true, msg: '', err: null })
    try {
      const n = await downloadExport(auditExportUrl(API_URL, org, range.from, range.to, format), `envfront-audit-${org}-${range.from}_${range.to}.${format}`)
      setState({ busy: false, msg: `Downloaded ${n} bytes (${format}).`, err: null })
    } catch (e) {
      setState({ busy: false, msg: '', err: e })
    }
  }
  const isOpen = (id: string) => open[id] ?? expandAll
  const toggle = (id: string) => setOpen((s) => ({ ...s, [id]: !isOpen(id) }))
  return (
    <div className="space-y-3" data-audit>
      {state.msg ? <Notice tone="ok">{state.msg}</Notice> : null}
      <ErrorBox error={state.err ?? log.error} />
      <section className="card overflow-hidden p-0">
        <PanelHead
          title="Audit log"
          className="px-4 pt-3"
          aside={
            <>
              <button className="btn btn-sm" disabled={state.busy} onClick={() => void doExport('csv')} data-export="csv">
                Export CSV
              </button>
              <button className="btn btn-sm" disabled={state.busy} onClick={() => void doExport('jsonl')} data-export="jsonl">
                Export JSONL
              </button>
            </>
          }
        />
        <div className="flex flex-wrap items-center gap-2 px-4 py-3 text-xs">
          <DateRangePicker
            value={range}
            onChange={(r) => {
              setRange(r)
              resetPages()
            }}
            maxDays={92}
            className="w-64"
            data-audit-range
          />
          <Select
            value={action}
            options={[{ value: '', label: 'All actions' }, ...ACTION_GROUPS.map((g) => ({ value: g.prefix, label: g.label }))]}
            onChange={(v) => {
              setAction(v)
              resetPages()
            }}
            className="w-36"
            aria-label="action filter"
            data-audit-action
          />
          <Select
            value={actor}
            options={[{ value: '', label: 'Anyone' }, ...(members.data ?? []).map((m) => ({ value: m.user_id, label: m.email }))]}
            onChange={(v) => {
              setActor(v)
              resetPages()
            }}
            className="w-44"
            aria-label="actor filter"
            data-audit-actor
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-rule-soft px-4 py-2 text-xs text-muted">
          <span className="min-w-0 flex-1 basis-64 leading-relaxed">
            <b className="font-medium text-ink-2">{log.isLoading ? 'Loading…' : items.length ? `Events ${first}–${first + items.length - 1}` : 'No events'}</b> · retention follows the plan (Free 7 days, Team 90 days, Org 1
            year); exports cover the picked range only.
          </span>
          <span className="flex items-center gap-2">
            <button
              className="btn btn-sm"
              onClick={() => {
                setExpandAll((v) => !v)
                setOpen({})
              }}
              data-audit-expand-all
            >
              {expandAll ? 'Collapse meta' : 'Expand meta'}
            </button>
            <span>per page</span>
            <Select<PageSize> value={limit} options={PAGE_SIZES} onChange={setLimit} className="w-20" aria-label="page size" data-audit-page-size />
          </span>
        </div>
        <div className="table-wrap">
        <table role="table" className={`w-full text-sm ${STACK_TABLE}`}>
          <thead role="rowgroup" className="text-left text-muted">
            <tr role="row">
              <th role="columnheader" className="py-2 pl-4">Time</th>
              <th role="columnheader">Actor</th>
              <th role="columnheader">Action</th>
              <th role="columnheader">Target</th>
              <th role="columnheader">Meta</th>
              <th role="columnheader" className="w-8"></th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {items.map((a) => {
              const chips = metaChips(a.meta)
              const href = targetHref(a)
              const expanded = isOpen(a.id)
              return [
                <tr role="row" key={a.id} className={`border-t border-rule-soft align-top hover:bg-wash/60 max-sm:relative max-sm:flex max-sm:flex-wrap max-sm:items-center max-sm:gap-x-2 max-sm:px-3 max-sm:py-2`} data-audit-row={a.action}>
                  <td role="cell" className="py-1.5 pl-4 whitespace-nowrap max-sm:basis-full max-sm:p-0 max-sm:pr-7">
                    <span title={fmtDate(a.ts)} className="text-ink">
                      {relTime(a.ts)}
                    </span>
                    <div className="text-[11px] text-muted max-sm:ml-2 max-sm:inline">{fmtDate(a.ts)}</div>
                  </td>
                  <td role="cell" data-cap="Actor" className={`py-1.5 pr-2 ${PHONE_ENTRY}`}>
                    {a.actor.type === 'user' ? <span className="block truncate max-sm:break-all max-sm:whitespace-normal">{who.get(a.actor.id) ?? <Mono>{a.actor.id}</Mono>}</span> : <Badge tone="amber">{a.actor.type}</Badge>}
                    <CopyText value={a.actor.id} max={18} className="text-muted" />
                  </td>
                  <td role="cell" className="py-1.5 pr-2 max-sm:order-first max-sm:p-0">
                    <Badge tone={actionTone(a.action)}>{a.action}</Badge>
                  </td>
                  <td role="cell" data-cap="Target" className={`py-1.5 pr-2 ${PHONE_ENTRY}`}>
                    <span className="block text-xs text-muted">{a.target.type}</span>
                    <div className="flex items-center gap-1">
                      {href ? (
                        <Link to={href} className="mono text-xs underline-offset-2 hover:underline">
                          {a.target.id.length > 18 ? a.target.id.slice(0, 8) + '…' + a.target.id.slice(-6) : a.target.id}
                        </Link>
                      ) : null}
                      <CopyText value={a.target.id} max={href ? 0 : 18} className={href ? '[&>span]:hidden' : ''} />
                    </div>
                  </td>
                  <td role="cell" data-cap="Meta" className={`py-1.5 pr-2 ${PHONE_ENTRY}`}>
                    {chips.length === 0 ? (
                      <span className="text-faint">—</span>
                    ) : expanded ? (
                      <pre className="mono max-h-64 overflow-auto rounded-md bg-wash p-2 text-[11px] whitespace-pre-wrap break-all text-ink-2" data-audit-meta-full>
                        {metaPretty(a.meta)}
                      </pre>
                    ) : (
                      <div className="flex flex-wrap gap-x-4 gap-y-0.5" data-audit-meta-inline>
                        {chips.map((c) => (
                          <span key={c.k} className="inline-flex max-w-full min-w-0 items-baseline text-xs" title={`${c.k}: ${typeof a.meta?.[c.k] === 'string' ? (a.meta[c.k] as string) : JSON.stringify(a.meta?.[c.k])}`}>
                            <span className="text-muted">{c.k}=</span>
                            <span className="mono min-w-0 truncate text-ink">{c.v}</span>
                          </span>
                        ))}
                      </div>
                    )}
                  </td>
                  <td role="cell" className="py-1.5 pr-2 text-right max-sm:absolute max-sm:top-2 max-sm:right-1 max-sm:p-0">
                    {chips.length ? (
                      <button className="rounded p-0.5 text-faint hover:bg-wash hover:text-ink" onClick={() => toggle(a.id)} aria-expanded={expanded} aria-label={expanded ? 'Collapse' : 'Expand'} data-audit-toggle>
                        <svg className={`h-3.5 w-3.5 transition-transform ${expanded ? 'rotate-180' : ''}`} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                          <path d="M6 8l4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      </button>
                    ) : null}
                  </td>
                </tr>,
                expanded ? (
                  <tr role="row" key={a.id + ':d'} className="bg-wash/60 text-[11px] text-muted max-sm:block" data-audit-detail>
                    <td role="cell" colSpan={6} className="px-4 pb-2 max-sm:block">
                      <span className="mr-3">
                        id <CopyText value={a.id} max={30} />
                      </span>
                      <span className="mr-3">ip {a.ip || '—'}</span>
                      <span>at {new Date(a.ts).toISOString()}</span>
                    </td>
                  </tr>
                ) : null,
              ]
            })}
            {!log.isLoading && items.length === 0 ? (
              <tr role="row" className="max-sm:block">
                <td role="cell" colSpan={6} className="max-sm:block">
                  <EmptyState title="No events" compact>
                    Nothing was recorded in this range{action || actor ? ' with these filters' : ''}. Widen the dates or clear a filter.
                  </EmptyState>
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
        </div>
        <div className="flex items-center justify-between border-t border-rule-soft px-4 py-2 text-xs text-muted">
          <span>
            Page {page + 1}
            {log.isFetching ? ' · loading…' : nextCursor ? '' : items.length ? ' · last page' : ''}
          </span>
          <span className="flex gap-1">
            <button className="btn btn-sm" disabled={page === 0 || log.isFetching} onClick={() => setCursors((c) => c.slice(0, -1))} data-audit-prev>
              ‹ Prev
            </button>
            <button className="btn btn-sm" disabled={!nextCursor || log.isFetching} onClick={() => nextCursor && setCursors((c) => [...c, nextCursor])} data-audit-next>
              Next ›
            </button>
          </span>
        </div>
      </section>
    </div>
  )
}

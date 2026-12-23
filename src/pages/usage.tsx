import { Link, useParams } from '@tanstack/react-router'
import { useQueries } from '@tanstack/react-query'
import { useState } from 'react'
import { api } from '@/api/client'
import { qk, useBilling, useOrg, useTeams, useUsage } from '@/api/hooks'
import type { List, Project } from '@/api/types'
import { Badge, EmptyState, ErrorBox, Mono, Notice, Skeleton, Spinner, PanelHead } from '@/components/ui'
import { StackedColumns } from '@/components/chart'
import { DateRangePicker } from '@/components/daterange'
import { fmtBytes, fmtNum, planInfo } from '@/lib/plans'
import { OTHER_ID, assignSlots, dayRange, defaultRange, monthRequests, perProject, shortDay, stackByDay } from '@/lib/usage'

export function OrgUsage() {
  const { org } = useParams({ from: '/_authed/o/$org' })
  const o = useOrg(org)
  const [range, setRange] = useState(() => defaultRange(30))
  const usage = useUsage(org, range.from, range.to)
  const billing = useBilling(org)
  const teams = useTeams(org)
  const projectQs = useQueries({
    queries: (teams.data ?? []).map((t) => ({ queryKey: qk.projects(org, t.slug), queryFn: () => api.get<List<Project>>(`/orgs/${org}/teams/${t.slug}/projects`).then((r) => r.items) })),
  })
  const known = projectQs.flatMap((q) => q.data ?? [])
  const names = new Map(known.map((p) => [p.id, p.name]))
  if (!o.data) return <Spinner />
  const items = usage.data?.items ?? []
  const days = dayRange(range.from, range.to)
  const stacked = stackByDay(items, days)
  // colour follows the project (stable slot), never its rank in this range; past eight series the rest fold into Other
  const { slot, folded } = assignSlots(
    stacked.projects,
    known.map((p) => p.id),
  )
  const shown = stacked.projects.filter((p) => slot.has(p)).sort((a, b) => slot.get(a)! - slot.get(b)!)
  const series = [
    ...shown.map((p) => ({ id: p, label: names.get(p) ?? p, color: `var(--series-${slot.get(p)! + 1})` })),
    ...(folded.length ? [{ id: OTHER_ID, label: `Other (${folded.length} projects)`, color: 'var(--viz-other)' }] : []),
  ]
  const columns = stacked.days.map((d) => {
    const by = new Map(d.parts.map((x) => [x.project_id, x.requests]))
    const values = shown.map((p) => by.get(p) ?? 0)
    if (folded.length) values.push(folded.reduce((s, p) => s + (by.get(p) ?? 0), 0))
    return { key: d.day, label: shortDay(d.day), values }
  })
  const rangeTotal = stacked.days.reduce((s, d) => s + d.total, 0)
  const rows = perProject(items)
  const quota = planInfo(o.data.plan).requestsPerMonth
  const month = billing.data?.usage_month?.requests ?? monthRequests(items)
  const pct = quota ? Math.min(100, Math.round((month / quota) * 100)) : null
  return (
    <div className="space-y-4" data-usage>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="panel-title">Delivery usage</h2>
        <div className="flex items-center gap-2 text-xs">
          <DateRangePicker value={range} onChange={setRange} maxDays={92} className="w-64" data-usage-range />
        </div>
      </div>
      <ErrorBox error={usage.error} />
      <section className="card">
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm">
          <span className="text-ink-2">
            This month: <b className="text-ink tabular-nums">{fmtNum(month)}</b> requests {quota ? `of ${fmtNum(quota)}` : `· no monthly quota on the ${planInfo(o.data.plan).name} plan`}
          </span>
          {pct !== null ? <Badge tone={pct >= 80 ? 'amber' : 'zinc'}>{pct}% of quota</Badge> : null}
        </div>
        {pct !== null ? (
          <div className="meter" role="progressbar" aria-label="Requests this month against the plan quota" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
            <div className={pct >= 100 ? 'bg-warn' : 'bg-muted'} style={{ width: `${Math.max(pct, month > 0 ? 1 : 0)}%` }} />
          </div>
        ) : null}
        {pct !== null && pct >= 100 ? <Notice tone="warn">Over the plan quota. Delivery keeps running; the owner gets one email per month. Upgrade for headroom.</Notice> : null}
      </section>
      <section className="card" data-usage-chart>
        <PanelHead
          as="h3"
          className="mb-3"
          title={
            <>
              Requests per day{series.length === 1 ? <span className="font-normal text-muted"> · {series[0]!.label}</span> : null}
            </>
          }
          count={usage.isLoading ? 'Loading…' : `${fmtNum(rangeTotal)} in ${days.length} days · UTC`}
        />
        {usage.isLoading ? (
          <Skeleton className="h-[200px] w-full" />
        ) : rangeTotal === 0 ? (
          <EmptyState title="No delivery traffic in this range">Requests show up here within a minute of your app fetching a release. Counters are flushed every minute.</EmptyState>
        ) : (
          <StackedColumns columns={columns} series={series} format={fmtNum} unit="requests" ariaLabel={`Requests per day, ${range.from} to ${range.to}`} data-usage-plot />
        )}
        {series.length > 1 && rangeTotal > 0 ? (
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-ink-2" data-usage-legend>
            {series.map((s) => (
              <span key={s.id} className="flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} /> {s.label}
              </span>
            ))}
          </div>
        ) : null}
      </section>
      <section className="card">
        <div className="table-wrap">
        <table className="records text-sm">
          <thead className="text-left text-muted">
            <tr>
              <th>Project</th>
              <th className="text-right">Requests</th>
              <th className="text-right" title="Highest number of concurrent live (SSE) connections">
                SSE peak
              </th>
              <th className="text-right">Transferred</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.project_id} data-usage-project={r.project_id}>
                <td className="py-1.5">
                  <span className="flex min-w-0 items-center gap-2">
                    {series.length > 1 ? <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: slot.has(r.project_id) ? `var(--series-${slot.get(r.project_id)! + 1})` : 'var(--viz-other)' }} aria-hidden="true" /> : null}
                    <Link to="/p/$pid" params={{ pid: r.project_id }} className="truncate font-medium underline-offset-2 hover:underline">
                      {names.get(r.project_id) ?? r.project_id}
                    </Link>
                    <Mono className="truncate text-muted max-sm:hidden">{r.project_id}</Mono>
                  </span>
                </td>
                <td className="text-right">{fmtNum(r.requests)}</td>
                <td className="text-right">{r.sse_peak}</td>
                <td className="text-right">{fmtBytes(r.bytes)}</td>
              </tr>
            ))}
            <tr className="border-rule! font-medium">
              <td className="py-1.5">Total</td>
              <td className="text-right">{fmtNum(usage.data?.totals.requests ?? rows.reduce((s, r) => s + r.requests, 0))}</td>
              <td className="text-right">{usage.data?.totals.sse_peak ?? Math.max(0, ...rows.map((r) => r.sse_peak))}</td>
              <td className="text-right">{fmtBytes(usage.data?.totals.bytes ?? rows.reduce((s, r) => s + r.bytes, 0))}</td>
            </tr>
          </tbody>
        </table>
        </div>
      </section>
    </div>
  )
}

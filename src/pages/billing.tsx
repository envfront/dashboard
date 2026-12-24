import { Link, useParams, useSearch } from '@tanstack/react-router'
import { useQueries, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { ApiError, api } from '@/api/client'
import { qk, useBilling, useMembers, useOrg, useTeams } from '@/api/hooks'
import type { List, Plan, Project } from '@/api/types'
import { confirmDialog } from '@/components/confirm'
import { toast } from '@/components/toast'
import { Badge, ErrorBox, Mono, Notice, Spinner, fmtDate, plural, PanelHead } from '@/components/ui'
import { billingStatusLabel } from '@/lib/labels'
import { changeConfirm, changeDone, changeName, checkoutReturn, checkoutReturnMessage, statusBanner, type ChangeResult, type PlanChange } from '@/lib/billing'
import { PLANS, effectiveLimits, fmtBytes, fmtLimit, fmtNum, gauge, planInfo, priceLine, yearlySavings, type Gauge, type PlanInfo } from '@/lib/plans'

export function OrgBilling() {
  const { org } = useParams({ from: '/_authed/o/$org' })
  const search = useSearch({ from: '/_authed/o/$org/billing' })
  const o = useOrg(org)
  const billing = useBilling(org)
  const members = useMembers(org)
  const teams = useTeams(org)
  const projectQs = useQueries({
    queries: (teams.data ?? []).map((t) => ({ queryKey: qk.projects(org, t.slug), queryFn: () => api.get<List<Project>>(`/orgs/${org}/teams/${t.slug}/projects`).then((r) => r.items) })),
  })
  const qc = useQueryClient()
  const [interval, setInterval] = useState<'month' | 'year'>('month')
  const [busy, setBusy] = useState<string>('')
  // Shown under the button that failed: the plan cards are taller than the screen. '' = the current plan panel.
  const [err, setErr] = useState<{ at: Plan | ''; error: unknown } | null>(null)
  const [devMsg, setDevMsg] = useState('')
  if (!o.data) return <Spinner />
  if (o.data.role !== 'owner') return <Notice tone="warn">Only the organization owner can see billing.</Notice>
  const b = billing.data
  const enabled = b ? b.enabled !== false : undefined
  const plan: Plan = b?.plan ?? o.data.plan
  const limits = effectiveLimits(plan, b?.limits ?? o.data.limits)
  const projects = projectQs.flatMap((q) => q.data ?? [])
  const ret = checkoutReturn(search.checkout)
  const retMsg = checkoutReturnMessage(ret)
  const banner = statusBanner(b?.status ?? o.data.billing?.status, { graceUntil: b?.grace_until ?? o.data.billing?.grace_until, periodEnd: b?.current_period_end ?? o.data.billing?.current_period_end, cancelAtPeriodEnd: b?.cancel_at_period_end ?? o.data.billing?.cancel_at_period_end })

  const go = async (what: 'checkout' | 'portal', at: Plan | '' = '') => {
    setErr(null)
    setBusy(what + at)
    try {
      const r = what === 'checkout' ? await api.post<{ url: string }>(`/orgs/${org}/billing/checkout`, { plan: at, interval }) : await api.post<{ url: string }>(`/orgs/${org}/billing/portal`)
      if (!/^https:\/\//.test(r.url) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(r.url)) throw new Error('billing returned a non-https URL; refusing to redirect')
      window.location.assign(r.url)
    } catch (e) {
      setErr({ at, error: e })
      setBusy('')
    }
  }

  // A live subscription is changed, never bought a second time.
  const current: PlanChange | null = b?.subscribed && plan !== 'free' ? { plan, interval: b.interval === 'year' ? 'year' : 'month' } : null
  const pending: PlanChange | null = current && b?.pending_plan ? { plan: b.pending_plan, interval: b.pending_interval === 'year' ? 'year' : 'month' } : null
  const change = async (to: PlanChange, ask = true) => {
    if (!current) return
    if (ask && !(await confirmDialog(changeConfirm(current, to, b?.current_period_end)))) return
    setErr(null)
    setBusy('change' + to.plan)
    try {
      const r = await api.post<ChangeResult>(`/orgs/${org}/billing/change`, to)
      await Promise.all([qc.invalidateQueries({ queryKey: qk.billing(org) }), qc.invalidateQueries({ queryKey: qk.org(org) }), qc.invalidateQueries({ queryKey: qk.orgs })])
      toast(changeDone(r, b?.current_period_end), 5000)
    } catch (e) {
      setErr({ at: to.plan, error: e })
    } finally {
      setBusy('')
    }
  }

  const devSwitch = b?.dev_plan_switch === true
  const devGo = async (target: Plan) => {
    setErr(null)
    setDevMsg('')
    setBusy('dev' + target)
    try {
      await api.post(`/orgs/${org}/billing/dev-plan`, { plan: target })
      await Promise.all([qc.invalidateQueries({ queryKey: qk.billing(org) }), qc.invalidateQueries({ queryKey: qk.org(org) }), qc.invalidateQueries({ queryKey: qk.orgs })])
      setDevMsg(`Plan switched to ${planInfo(target).name} (dev, no subscription).`)
    } catch (e) {
      setErr({ at: target, error: e })
    } finally {
      setBusy('')
    }
  }

  const gauges: Gauge[] = [gauge('Members', members.data?.length ?? 0, limits.members), gauge('Teams', teams.data?.length ?? 0, limits.teams), gauge('Projects', projects.length, limits.projects)]
  const monthReq = b?.usage_month?.requests
  const quota = planInfo(plan).requestsPerMonth
  const status = billing.data ? billingStatusLabel(b?.status, plan) : null

  return (
    <div className="space-y-5" data-billing>
      {retMsg ? <Notice tone={retMsg.tone}>{retMsg.text}</Notice> : null}
      {billing.error && !(billing.error instanceof ApiError && billing.error.status === 404) ? <ErrorBox error={billing.error} /> : null}
      {enabled === false ? (
        <Notice tone="warn" >
          <span data-billing-disabled>Billing is not configured on this server (no Polar access token). Plans can only be changed by an operator.</span>
        </Notice>
      ) : null}
      {banner ? (
        <Notice tone={banner.tone}>
          <b>{banner.title}.</b> {banner.body}
        </Notice>
      ) : null}
      {current && pending ? (
        <Notice tone="info">
          <span data-pending-plan={pending.plan}>
            <b>Change scheduled.</b> {changeName(pending)} starts {b?.current_period_end ? `on ${new Date(b.current_period_end).toLocaleDateString()}` : 'with the next period'}.{' '}
            <button className="underline" onClick={() => void change(current, false)} disabled={busy !== ''} data-keep-plan>
              Keep {changeName(current)}
            </button>
          </span>
        </Notice>
      ) : null}
      {devSwitch ? (
        <Notice tone="warn">
          <span data-dev-plan-switch>
            <b>Dev plan switch is on</b> (<Mono>ENVFRONT_DEV_PLAN_SWITCH=true</Mono>). The plan buttons below change the plan directly, without a checkout. {devMsg ? <span data-dev-plan-msg>{devMsg}</span> : null}
          </span>
        </Notice>
      ) : null}
      <section className="card">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div>
            <div className="cap">Current plan</div>
            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xl font-semibold tracking-tight" data-current-plan={plan} data-billing-status={b?.status}>
              {planInfo(plan).name}
              {status ? (
                <Badge tone={status.tone} title={status.hint}>
                  {status.label}
                </Badge>
              ) : null}
            </div>
            <div className="mt-0.5 text-xs text-muted">
              {[planInfo(plan).tagline, b?.current_period_end ? `${b.cancel_at_period_end ? 'Ends' : 'Renews'} ${fmtDate(b.current_period_end)}` : '', b?.seats ? plural(b.seats, 'seat') : ''].filter(Boolean).join(' · ')}
            </div>
          </div>
          {enabled !== false && plan !== 'free' ? (
            <button className="btn" onClick={() => void go('portal')} disabled={busy !== ''}>
              {busy === 'portal' ? 'Opening…' : 'Manage billing'}
            </button>
          ) : null}
        </div>
        {err?.at === '' ? (
          <div className="mt-3">
            <ErrorBox error={err.error} />
          </div>
        ) : null}
      </section>

      <section>
        <div className="card overflow-hidden p-0">
          <PanelHead
            title="Plans"
            description="Security is never gated by plan. Plans size collaboration, scale and retention."
            className="border-b border-rule-soft px-4 py-3"
            aside={
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <div className="seg" role="group" aria-label="billing interval">
                  {(['month', 'year'] as const).map((i) => (
                    <button key={i} className={`seg-item px-2.5! text-xs! leading-5! ${interval === i ? 'seg-on' : ''}`} onClick={() => setInterval(i)} data-interval={i} aria-pressed={interval === i}>
                      {i === 'month' ? 'Monthly' : 'Yearly'}
                    </button>
                  ))}
                </div>
                <span className="text-muted">2 months free yearly</span>
              </div>
            }
          />
          <div className="grid divide-rule-soft max-md:divide-y md:grid-cols-3 md:divide-x">
            {PLANS.map((p) => (
              <PlanCard key={p.id} p={p} plan={plan} interval={interval} enabled={enabled} busy={busy} go={go} current={current} pending={pending} change={change} error={err?.at === p.id ? err.error : null} devGo={devSwitch ? devGo : undefined} />
            ))}
          </div>
        </div>
        <p className="mt-3 max-w-4xl text-xs leading-relaxed text-muted">
          End-to-end signing, chain verification, CLI-only mode, key rotation and the audit log are in Free. Prices are per organization, not per seat; taxes may apply. Need SAML, a self-hosted delivery node or an SLA? Contact us.
        </p>
      </section>

      <section className="card">
        <PanelHead
          className="mb-3"
          aside={
            <Link to="/o/$org/usage" params={{ org }} search={{ checkout: undefined }} className="text-xs text-muted underline">
              Delivery usage by day
            </Link>
          }
          title={
            <>
              Usage against limits <span className="font-normal text-muted">on the {planInfo(plan).name} plan</span>
            </>
          }
        />
        <div className="grid gap-x-8 gap-y-3 sm:grid-cols-3">
          {gauges.map((g) => (
            <GaugeRow key={g.label} g={g} />
          ))}
        </div>
        <dl className="mt-5 grid grid-cols-2 gap-x-8 gap-y-3 border-t border-rule-soft pt-4 lg:grid-cols-4">
          {(
            [
              ['Envs per project', fmtLimit(limits.envs_per_project)],
              ['Webhooks per project', fmtLimit(limits.webhooks)],
              ['Payload', fmtBytes(limits.payload_bytes)],
              ['SSE concurrent', fmtNum(limits.sse)],
              ['Min poll interval', `${limits.poll_min_s}s`],
              ['Release history', limits.release_retention_days ? `${limits.release_retention_days} days` : 'unlimited'],
              ['Audit retention', `${limits.audit_retention_days} days`],
            ] as [string, string][]
          ).map(([k, v]) => (
            <div key={k}>
              <dt className="cap">{k}</dt>
              <dd className="text-ink tabular-nums">{v}</dd>
            </div>
          ))}
          <div title={quota ? 'Delivery requests used this month of the plan quota (advisory: delivery never stops)' : 'Delivery requests used this month; this plan has no monthly quota'} data-requests-month>
            <dt className="cap">Requests this month</dt>
            <dd className="text-ink tabular-nums">
              {monthReq !== undefined ? fmtNum(monthReq) : '—'} <span className="text-muted">{quota ? `of ${fmtNum(quota)}` : '· unlimited'}</span>
            </dd>
          </div>
        </dl>
      </section>
    </div>
  )
}

function PlanCard({ p, plan, interval, enabled, busy, go, current: sub, pending, change, error, devGo }: { p: PlanInfo; plan: Plan; interval: 'month' | 'year'; enabled: boolean | undefined; busy: string; go: (what: 'checkout' | 'portal', at?: Plan | '') => Promise<void>; current: PlanChange | null; pending: PlanChange | null; change: (to: PlanChange) => Promise<void>; error: unknown; devGo?: (target: Plan) => Promise<void> }) {
  const current = p.id === plan
  const popular = p.id === 'team'
  const upgradable = p.id !== 'free' && !current && enabled !== false
  const price = priceLine(p, interval)
  const saving = yearlySavings(p)
  const rows: [string, string][] = [
    ['Members', fmtLimit(p.limits.members)],
    ['Teams', fmtLimit(p.limits.teams)],
    ['Projects', fmtLimit(p.limits.projects)],
    ['Envs / project', fmtLimit(p.limits.envs_per_project)],
    ['Requests / mo', p.requestsPerMonth ? fmtNum(p.requestsPerMonth) : 'unlimited'],
    ['SSE concurrent', fmtNum(p.limits.sse)],
    ['Payload', fmtBytes(p.limits.payload_bytes)],
    ['Webhooks / project', fmtLimit(p.limits.webhooks)],
    ['Release history', p.limits.release_retention_days ? `${p.limits.release_retention_days} days` : 'unlimited'],
    ['Audit log', `${p.limits.audit_retention_days} days`],
  ]
  return (
    <div className={`flex min-w-0 flex-col p-4 ${current ? 'bg-wash/60' : ''}`} data-plan={p.id}>
      <div className="flex min-h-6 items-center justify-between gap-2">
        <span className="panel-title">{p.name}</span>
        {popular && !current ? <Badge>Most popular</Badge> : null}
        {current ? <Badge>Current plan</Badge> : null}
      </div>
      <p className="mt-0.5 min-h-10 text-[0.8125rem] leading-relaxed text-muted">{p.tagline}</p>
      <div className="mt-3 flex items-baseline gap-1">
        <span className="text-3xl font-semibold tracking-tight" data-plan-price>
          {price.amount}
        </span>
        <span className="text-sm text-ink-2">{price.unit}</span>
      </div>
      <div className="mt-0.5 flex min-h-5 items-center gap-2 text-xs text-ink-2">
        <span>{price.note}</span>
        {interval === 'year' && saving ? <span className="badge text-go">save {saving}%</span> : null}
      </div>
      <div className="mt-4">
        {devGo && !current ? (
          <button className="btn w-full justify-center text-warn!" onClick={() => void devGo(p.id)} disabled={busy !== ''} data-dev-plan={p.id}>
            {busy === 'dev' + p.id ? 'Switching…' : `Use ${p.name} (dev)`}
          </button>
        ) : pending?.plan === p.id && pending.interval === interval ? (
          <button className="btn w-full justify-center" disabled data-scheduled={p.id}>
            Scheduled
          </button>
        ) : sub && current && sub.interval !== interval && enabled !== false ? (
          <button className="btn w-full justify-center" onClick={() => void change({ plan: p.id, interval })} disabled={busy !== ''} data-change-interval={interval}>
            {busy === 'change' + p.id ? 'Changing…' : interval === 'year' ? 'Switch to yearly billing' : 'Switch to monthly billing'}
          </button>
        ) : upgradable ? (
          <button className={`btn w-full justify-center ${popular ? 'btn-primary' : ''}`} onClick={() => void (sub ? change({ plan: p.id, interval }) : go('checkout', p.id))} disabled={busy !== ''} data-upgrade={p.id}>
            {busy === 'checkout' + p.id ? 'Redirecting…' : busy === 'change' + p.id ? 'Changing…' : plan === 'free' || p.id === 'org' ? `Upgrade to ${p.name}` : `Switch to ${p.name}`}
          </button>
        ) : current && p.id !== 'free' && enabled !== false ? (
          <button className="btn w-full justify-center" onClick={() => void go('portal', p.id)} disabled={busy !== ''}>
            {busy === 'portal' + p.id ? 'Opening…' : 'Manage or cancel'}
          </button>
        ) : (
          <button className="btn w-full justify-center" disabled>
            {current ? 'Your plan' : enabled === false ? 'Billing disabled' : 'Included'}
          </button>
        )}
        {error ? (
          <div className="mt-2">
            <ErrorBox error={error} />
          </div>
        ) : null}
      </div>
      <dl className="mt-4 text-[0.8125rem]">
        {rows.map(([k, v]) => (
          <div key={k} className="flex items-baseline justify-between gap-3 border-t border-rule-soft py-1.5">
            <dt className="text-muted">{k}</dt>
            <dd className="text-right text-ink tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      <ul className="mt-3 space-y-1.5 text-[0.8125rem] text-ink-2">
        {p.features.map((f) => (
          <li key={f} className="flex items-start gap-1.5">
            <svg className="mt-1 h-3.5 w-3.5 shrink-0 text-muted" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M5 10l3.5 3.5L15 7" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span>{f}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function GaugeRow({ g }: { g: Gauge }) {
  return (
    <div className="text-sm" data-gauge={g.label}>
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        <span className="cap">{g.label}</span>
        <span className={`text-xs ${g.over ? 'font-medium text-warn' : 'text-muted'}`}>
          <span className="text-ink">{g.used}</span> / {g.pct === null ? 'unlimited' : g.limit}
        </span>
      </div>
      <div className="meter" role="progressbar" aria-label={g.label} aria-valuemin={0} aria-valuemax={g.pct === null ? undefined : g.limit} aria-valuenow={g.used}>
        <div className={g.over ? 'bg-warn' : 'bg-muted'} style={{ width: `${g.pct === null ? 0 : Math.max(g.pct, g.used > 0 ? 2 : 0)}%` }} />
      </div>
    </div>
  )
}

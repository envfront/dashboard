// Breadcrumb under the top bar: Organizations › org › project › env. Built from the matched route params; names come
// from what the pages already loaded (me.orgs, the project query), falling back to ids while loading.
import { useQuery } from '@tanstack/react-query'
import { Link, useMatches, useRouteContext } from '@tanstack/react-router'
import { api } from '@/api/client'
import { qk } from '@/api/hooks'
import type { Project } from '@/api/types'

type Crumb = { label: string; to?: string; params?: Record<string, string>; mono?: boolean }

export function Breadcrumb() {
  const { me } = useRouteContext({ from: '__root__' })
  const matches = useMatches()
  const params = Object.assign({}, ...matches.map((m) => m.params as Record<string, string>)) as { org?: string; pid?: string; env?: string }
  const path = matches[matches.length - 1]?.pathname ?? '/'
  const project = useQuery({ queryKey: qk.project(params.pid ?? '-'), queryFn: () => api.get<Project>(`/projects/${params.pid}`), enabled: !!params.pid, staleTime: 60_000 })
  if (!me) return null
  const crumbs: Crumb[] = [{ label: 'Organizations', to: '/' }]
  const orgOf = (slugOrId: string | undefined) => me.orgs.find((o) => o.slug === slugOrId || o.id === slugOrId)
  if (params.org) {
    const o = orgOf(params.org)
    crumbs.push({ label: o?.name ?? params.org, to: '/o/$org', params: { org: params.org }, mono: !o })
    if (path.includes('/new-project')) crumbs.push({ label: 'New project' })
  } else if (params.pid) {
    const o = orgOf(project.data?.org_id)
    if (o) crumbs.push({ label: o.name, to: '/o/$org', params: { org: o.slug } })
    crumbs.push({ label: project.data?.name ?? params.pid, to: '/p/$pid', params: { pid: params.pid }, mono: !project.data })
    if (params.env) crumbs.push({ label: params.env, to: '/p/$pid/env/$env', params: { pid: params.pid, env: params.env }, mono: true })
  } else if (path.startsWith('/me')) {
    crumbs.push({ label: 'Account', to: '/me' })
    if (path.startsWith('/me/key')) crumbs.push({ label: 'Key' })
    if (path.startsWith('/me/security')) crumbs.push({ label: 'Security' })
    if (path.startsWith('/me/tokens')) crumbs.push({ label: 'CLI tokens' })
  } else if (path === '/') return null
  else if (path.startsWith('/device')) crumbs.push({ label: 'Approve CLI login' })
  if (crumbs.length < 2) return null
  return (
    <nav aria-label="Breadcrumb" className="mb-5 flex flex-wrap items-center gap-1.5 text-[0.8125rem] text-muted" data-breadcrumb>
      {crumbs.map((c, i) => {
        const last = i === crumbs.length - 1
        const cls = `${c.mono ? 'mono text-xs' : ''} ${last ? 'text-ink-2' : 'transition-colors hover:text-ink'} max-w-[18rem] truncate`
        return (
          <span key={i} className="flex items-center gap-1.5">
            {i > 0 ? <span className="text-faint">›</span> : null}
            {c.to && !last ? (
              <Link to={c.to} params={c.params ?? {}} search={{ checkout: undefined }} className={cls}>
                {c.label}
              </Link>
            ) : (
              <span className={cls} aria-current={last ? 'page' : undefined}>
                {c.label}
              </span>
            )}
          </span>
        )
      })}
    </nav>
  )
}

// document.title follows the route: "Members · Acme · envfront". Names come from what is already cached (me.orgs, the
// project query the breadcrumb also uses); ids stand in while loading.
import { useQuery } from '@tanstack/react-query'
import { useMatches, useRouteContext } from '@tanstack/react-router'
import { useEffect } from 'react'
import { api } from '@/api/client'
import { qk } from '@/api/hooks'
import type { Project } from '@/api/types'

const ORG_SECTIONS: Record<string, string> = { members: 'Members', usage: 'Usage', audit: 'Audit log', billing: 'Billing', sso: 'SSO', settings: 'Settings', 'new-project': 'New project' }
const PROJECT_SECTIONS: Record<string, string> = { setup: 'Setup SDK', grants: 'Signers', keys: 'Keys', webhooks: 'Webhooks' }
const STATIC: [prefix: string, title: string][] = [
  ['/login/verify', 'Confirm it is you'],
  ['/login', 'Log in'],
  ['/signup', 'Create account'],
  ['/forgot-password', 'Reset password'],
  ['/reset-password', 'Reset password'],
  ['/verify', 'Verify email'],
  ['/invite', 'Invitation'],
  ['/device', 'Approve CLI login'],
  ['/me/key', 'Your key'],
  ['/me/security', 'Security'],
  ['/me/tokens', 'CLI tokens'],
  ['/me', 'Account'],
]

/** Pure part: the title for a path, given the names that are known. */
export function pageTitle(path: string, names: { org?: string; project?: string; env?: string } = {}): string {
  const seg = path.split('/').filter(Boolean)
  const parts: string[] = []
  if (seg[0] === 'o' && seg[1]) {
    parts.push(ORG_SECTIONS[seg[2] ?? ''] ?? 'Projects', names.org ?? seg[1])
  } else if (seg[0] === 'p' && seg[1]) {
    if (seg[2] === 'env' && seg[3]) parts.push(`${names.env ?? seg[3]}${seg[4] === 'releases' ? ' releases' : ''}`)
    else parts.push(PROJECT_SECTIONS[seg[2] ?? ''] ?? 'Overview')
    parts.push(names.project ?? 'Project')
  } else if (path === '/' || path === '') {
    parts.push('Organizations')
  } else {
    const hit = STATIC.find(([p]) => path === p || path.startsWith(p + '/'))
    parts.push(hit ? hit[1] : 'Not found')
  }
  return [...parts, 'envfront'].join(' · ')
}

export function useDocumentTitle(): void {
  const { me } = useRouteContext({ from: '__root__' })
  const matches = useMatches()
  const params = Object.assign({}, ...matches.map((m) => m.params as Record<string, string>)) as { org?: string; pid?: string; env?: string }
  const path = matches[matches.length - 1]?.pathname ?? '/'
  const project = useQuery({ queryKey: qk.project(params.pid ?? '-'), queryFn: () => api.get<Project>(`/projects/${params.pid}`), enabled: !!params.pid && !!me, staleTime: 60_000 })
  const org = me?.orgs.find((o) => o.slug === params.org)?.name
  const title = pageTitle(path, { org, project: project.data?.name, env: params.env })
  useEffect(() => {
    document.title = title
  }, [title])
}

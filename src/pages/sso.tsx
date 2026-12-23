import { Link, useParams } from '@tanstack/react-router'
import { useEffect, useState, type FormEvent } from 'react'
import { API_URL, ApiError, api } from '@/api/client'
import { qk, useApiMutation, useOrg, useSSO } from '@/api/hooks'
import type { SSOConfig } from '@/api/types'
import { Badge, Code, ErrorBox, Field, Notice, Spinner, Mono, PanelHead } from '@/components/ui'
import { isValidIssuer, parseDomains, ssoStartUrl } from '@/lib/sso'
import { Select } from '@/components/select'

const EMPTY: SSOConfig = { enabled: false, issuer: '', client_id: '', domains: [], enforce: false, auto_provision_role: 'member' }

export function OrgSSO() {
  const { org } = useParams({ from: '/_authed/o/$org' })
  const o = useOrg(org)
  const isOwner = o.data?.role === 'owner'
  const isOrgPlan = o.data?.plan === 'org'
  const cfg = useSSO(org, !!o.data && isOwner)
  const [form, setForm] = useState<SSOConfig>(EMPTY)
  const [secret, setSecret] = useState('')
  const [domainsText, setDomainsText] = useState('')
  const [chip, setChip] = useState('')
  const save = useApiMutation((v: SSOConfig & { client_secret?: string }) => api.put<SSOConfig>(`/orgs/${org}/sso`, v), () => [qk.sso(org)])
  useEffect(() => {
    if (cfg.data) {
      setForm(cfg.data)
      setDomainsText(cfg.data.domains.join(', '))
    }
  }, [cfg.data])
  if (!o.data) return <Spinner />
  if (!isOwner) return <Notice tone="warn">Only the organization owner can configure single sign-on.</Notice>
  const notFound = cfg.error instanceof ApiError && (cfg.error.status === 404 || cfg.error.status === 402)
  const domains = parseDomains(domainsText)
  const issuerOk = !form.issuer || isValidIssuer(form.issuer)
  const addChip = () => {
    const d = parseDomains(chip)
    if (d.length) setDomainsText([...domains, ...d].join(', '))
    setChip('')
  }
  const verify = useApiMutation((domain: string) => api.post<{ domain: string; verified: boolean }>(`/orgs/${org}/sso/verify-domain`, { domain }), () => [qk.sso(org)])
  const submit = (e: FormEvent) => {
    e.preventDefault()
    save.mutate({ ...form, domains, ...(secret ? { client_secret: secret } : {}) }, { onSuccess: () => setSecret('') })
  }
  return (
    <div className="space-y-4" data-sso>
      {!isOrgPlan ? (
        <Notice tone="warn">
          SSO (OIDC) is part of the <b>Org</b> plan. Your organization is on <b>{o.data.plan}</b>.{' '}
          <Link to="/o/$org/billing" params={{ org }} search={{ checkout: undefined }} className="underline">
            Upgrade
          </Link>{' '}
          to configure it. The form below is read-only until then.
        </Notice>
      ) : null}
      {cfg.error && !notFound ? <ErrorBox error={cfg.error} /> : null}
      {/* the form leads; the provider instructions and the test stand beside it on a wide screen */}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] lg:grid-rows-[auto_1fr] lg:items-start">
      <div className="lg:col-start-2 lg:row-start-1">
      <Notice>
        Any OpenID Connect provider works (Okta, Entra ID, Google Workspace, Keycloak…). Register a web app at your IdP with redirect URI{' '}
        <code className="[overflow-wrap:anywhere]">{cfg.data?.redirect_uri ?? `${API_URL.startsWith('/') ? window.location.origin + API_URL : API_URL}/auth/sso/${org}/callback`}</code> and paste the issuer, client id and secret here. The secret is stored encrypted and never returned.
      </Notice>
      </div>
      <form onSubmit={submit} className="card space-y-4 lg:col-start-1 lg:row-span-2 lg:row-start-1 [&>label]:max-w-2xl">
        <PanelHead title="SSO (OIDC)" />
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={form.enabled} onChange={(e) => setForm({ ...form, enabled: e.target.checked })} disabled={!isOrgPlan} data-sso-enabled /> Enable SSO for this organization
          {cfg.data?.enabled ? <Badge tone="green">Active</Badge> : null}
        </label>
        <Field label="Issuer URL" hint="The OIDC issuer; discovery happens at <issuer>/.well-known/openid-configuration.">
          <input className={`input mono ${issuerOk ? '' : 'border-no'}`} placeholder="https://login.example.com/realms/acme" value={form.issuer} onChange={(e) => setForm({ ...form, issuer: e.target.value })} disabled={!isOrgPlan} data-sso-issuer />
        </Field>
        <Field label="Client ID">
          <input className="input mono" value={form.client_id} onChange={(e) => setForm({ ...form, client_id: e.target.value })} disabled={!isOrgPlan} />
        </Field>
        <Field label="Client secret" hint={cfg.data?.client_id ? 'Leave empty to keep the current secret.' : 'Write-only.'}>
          <input className="input mono" type="password" autoComplete="off" value={secret} onChange={(e) => setSecret(e.target.value)} disabled={!isOrgPlan} />
        </Field>
        <Field label="Email domains" hint="Only users whose verified email is in one of these domains can sign in through this IdP.">
          <div className="mb-1 flex flex-wrap gap-1">
            {domains.map((d) => (
              <span key={d} className="badge mono gap-1 bg-wash text-ink-2" data-sso-domain={d}>
                {d}
                <button type="button" className="rounded text-faint transition-colors hover:text-ink" onClick={() => setDomainsText(domains.filter((x) => x !== d).join(', '))} aria-label={`remove ${d}`} disabled={!isOrgPlan}>
                  ×
                </button>
              </span>
            ))}
          </div>
          <div className="flex gap-2">
            <input
              className="input mono"
              placeholder="example.com"
              value={chip}
              onChange={(e) => setChip(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ',') {
                  e.preventDefault()
                  addChip()
                }
              }}
              disabled={!isOrgPlan}
            />
            <button type="button" className="btn" onClick={addChip} disabled={!isOrgPlan}>
              Add
            </button>
          </div>
        </Field>
        {cfg.data?.verify_token && domains.length ? (
          <div className="space-y-2" data-sso-verify>
            <h3 className="text-[0.8125rem]">Domain verification (DNS TXT)</h3>
            <p className="text-xs text-muted">
              SSO can only be enabled for domains you prove you own. Publish the TXT record below for each domain, wait for DNS to propagate, then click Verify.
            </p>
            <div className="table-wrap">
            <table role="table" className="records text-sm max-sm:block max-sm:[&>tbody]:block">
              <tbody role="rowgroup">
                {domains.map((d) => {
                  const ok = cfg.data?.verified_domains?.includes(d) ?? false
                  return (
                    <tr role="row" key={d} className="max-sm:flex max-sm:flex-wrap max-sm:items-center max-sm:gap-x-2">
                      <td role="cell" className="py-1.5 pr-2">
                        <Mono>{d}</Mono>
                      </td>
                      <td role="cell" className="py-1.5 pr-2">{ok ? <Badge tone="green">Verified</Badge> : <Badge tone="amber">Unverified</Badge>}</td>
                      <td role="cell" className="py-1.5 pr-2 text-xs [overflow-wrap:anywhere] max-sm:order-last max-sm:basis-full">
                        <Mono>{`_envfront.${d}`}</Mono> TXT <Mono>{cfg.data?.dns_record_value ?? ''}</Mono>
                      </td>
                      <td role="cell" className="py-1.5 text-right max-sm:ml-auto">
                        {!ok ? (
                          <button type="button" className="btn btn-sm" disabled={!isOrgPlan || verify.isPending} onClick={() => verify.mutate(d)}>
                            {verify.isPending ? 'Checking…' : 'Verify'}
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            </div>
            <ErrorBox error={verify.error} />
          </div>
        ) : null}
        <Field label="Auto-provision role" hint="Role given to users who sign in through SSO for the first time.">
          <Select<'member' | 'admin'> className="w-40" value={form.auto_provision_role} options={[{ value: 'member', label: 'Member' }, { value: 'admin', label: 'Admin' }]} onChange={(auto_provision_role) => setForm({ ...form, auto_provision_role })} disabled={!isOrgPlan} aria-label="auto-provision role" data-sso-role />
        </Field>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={form.enforce} onChange={(e) => setForm({ ...form, enforce: e.target.checked })} disabled={!isOrgPlan} />
          <span>
            <b>Enforce.</b> Members with an email in these domains can no longer log in with a password or Google/GitHub (401 <code>sso_required</code>). Owners are exempt so you cannot lock yourself out.
          </span>
        </label>
        <ErrorBox error={save.error} />
        {save.isSuccess ? <Notice tone="ok">Saved.</Notice> : null}
        <div className="flex items-center justify-between">
          <button className="btn btn-primary" disabled={!isOrgPlan || save.isPending || !issuerOk}>
            {save.isPending ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
      <section className="card space-y-2 text-sm lg:col-start-2 lg:row-start-2">
        <PanelHead title="Test it" as="h3" />
        <p className="leading-relaxed text-ink-2">Open the start URL in a private window. It should bounce through your IdP and land back on the dashboard, logged in.</p>
        {/* one long URL in a narrow column: wrap it, and keep the lines clear of the copy button */}
        <div className="[&_pre]:break-all [&_pre]:whitespace-pre-wrap">
          <Code text={ssoStartUrl(API_URL.startsWith('/') ? window.location.origin + API_URL : API_URL, org, '/')} />
        </div>
        <p className="text-xs text-muted">
          Users can also pick "Continue with SSO" on the login page and type their email; the dashboard looks up the org by email domain (<code className="break-all">GET /v1/auth/sso/lookup</code>).
        </p>
      </section>
      </div>
    </div>
  )
}

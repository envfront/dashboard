import { Link, Outlet, useParams, useRouteContext } from '@tanstack/react-router'
import { useSetOrgCtx } from '@/components/orgctx'
import { useState, type FormEvent } from 'react'
import { ApiError, api, CDN_URL } from '@/api/client'
import { fetchUserPub, qk, useApiMutation, useEnvs, useGrants, useMembers, useOrg, useProject } from '@/api/hooks'
import type { Env, Grant, Project } from '@/api/types'
import { ensureUnlocked } from '@/components/unlock'
import { Badge, Code, EmptyState, ErrorBox, Field, Mono, Notice, Spinner, fmtDate, plural, slugify, PanelHead, STACK_CAP, STACK_CELL, STACK_ROW, STACK_TABLE } from '@/components/ui'
import { toast } from '@/components/toast'
import { truncateMiddle } from '@/lib/text'
import { b64urlDecode } from '@/crypto/util'
import { wrap } from '@/crypto/keys'
import { keystore } from '@/crypto/keystore'
import { Select } from '@/components/select'
import { CopyText } from '@/components/copy'
import { confirmThen } from '@/components/confirm'

export function ProjectLayout() {
  const { pid } = useParams({ from: '/_authed/p/$pid' })
  const { me } = useRouteContext({ from: '/_authed' })
  const p = useProject(pid)
  const envs = useEnvs(pid)
  const org = me?.orgs.find((o) => o.id === p.data?.org_id) ?? null
  useSetOrgCtx(org ? { id: org.id, slug: org.slug, name: org.name, plan: org.plan, role: org.role } : null)
  if (p.isLoading) return <Spinner />
  if (p.error) return <ErrorBox error={p.error} />
  if (!p.data) return null
  const tab = 'tab'
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h1 className="truncate text-xl tracking-tight">{p.data.name}</h1>
          <CopyText value={p.data.id} max={40} className="text-muted" />
        </div>
        <Badge title={p.data.publish_via === 'cli' ? 'Releases are signed by the envfront CLI only' : 'Releases are signed in the browser after you unlock'}>
          {p.data.publish_via === 'cli' ? 'CLI-only publishing' : 'Publish via dashboard'}
        </Badge>
      </div>
      <nav className="tabs" aria-label="Project sections">
        <Link to="/p/$pid" params={{ pid }} className={tab} activeOptions={{ exact: true }} activeProps={{ className: 'tab tab-active' }}>
          Overview
        </Link>
        <Link to="/p/$pid/setup" params={{ pid }} className={tab} activeProps={{ className: 'tab tab-active' }}>
          Setup SDK
        </Link>
        <Link to="/p/$pid/grants" params={{ pid }} className={tab} activeProps={{ className: 'tab tab-active' }}>
          Signers
        </Link>
        <Link to="/p/$pid/keys" params={{ pid }} className={tab} activeProps={{ className: 'tab tab-active' }}>
          Keys
        </Link>
        <Link to="/p/$pid/webhooks" params={{ pid }} className={tab} activeProps={{ className: 'tab tab-active' }}>
          Webhooks
        </Link>
        {envs.data?.length ? <span className="mx-2 my-2.5 w-px shrink-0 bg-wash-2" aria-hidden="true" /> : null}
        {envs.data?.map((e) => (
          <Link key={e.id} to="/p/$pid/env/$env" params={{ pid, env: e.slug }} className={tab} activeProps={{ className: 'tab tab-active' }} title={`Environment ${e.name || e.slug}`}>
            <span className="mono">{e.slug}</span> <span className="text-xs font-normal text-muted">v{e.latest_version}</span>
          </Link>
        ))}
      </nav>
      <Outlet />
    </div>
  )
}

export function ProjectOverview() {
  const { pid } = useParams({ from: '/_authed/p/$pid/' })
  const p = useProject(pid)
  const envs = useEnvs(pid)
  if (!p.data) return null
  return (
    <div className="grid items-start gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] [&>*]:min-w-0">
      <EnvsBlock pid={pid} envs={envs.data ?? []} />
      <KeysBlock project={p.data} />
      <PublishViaBlock project={p.data} />
      <SettingsBlock project={p.data} />
    </div>
  )
}

function KeysBlock({ project }: { project: Project }) {
  return (
    <section className="card">
      <PanelHead title="Signing keys" count={project.signing_keys.length} />
      <div className="table-wrap mt-1">
        <table role="table" className={`records text-sm ${STACK_TABLE}`}>
          <thead role="rowgroup" className="text-left text-muted">
            <tr role="row">
              <th role="columnheader">Key id</th>
              <th role="columnheader">Public key</th>
              <th role="columnheader">Status</th>
              <th role="columnheader" className="text-right">Signers</th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {project.signing_keys.map((k) => (
              <tr role="row" key={k.kid} className={`border-t border-rule-soft ${STACK_ROW}`}>
                <td role="cell" data-cap="Key id" className={`whitespace-nowrap ${STACK_CELL} ${STACK_CAP}`}>
                  <CopyText value={k.kid} max={16} />
                </td>
                <td role="cell" data-cap="Public key" className={`whitespace-nowrap ${STACK_CELL} ${STACK_CAP}`}>
                  <CopyText value={k.pub} max={30} data-pub={k.kid} />
                </td>
                <td role="cell" data-cap="Status" className={`whitespace-nowrap ${STACK_CELL} ${STACK_CAP}`}>
                  <KeyStatusBadge status={k.status} current={k.kid === project.active_kid} />
                </td>
                <td role="cell" data-cap="Signers" className={`text-right text-xs whitespace-nowrap text-muted ${STACK_CELL} ${STACK_CAP}`}>
                  {k.grants === 0 && k.kid === project.active_kid ? (
                    <Link to="/p/$pid/grants" params={{ pid: project.id }} className="font-medium text-no underline" title="No one holds this key: nothing can be published until it is rotated">
                      0 · rotate
                    </Link>
                  ) : k.grants !== undefined ? (
                    k.grants
                  ) : (
                    '—'
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-muted">
        Rotate or retire keys in the{' '}
        <Link to="/p/$pid/keys" params={{ pid: project.id }} className="underline">
          rotation wizard
        </Link>
        . Rotation needs one app deploy that trusts both public keys.
      </p>
    </section>
  )
}

/** One badge per key: the key that signs new releases is "Signing", other live keys "Active", then Pending / Retired. */
export function KeyStatusBadge({ status, current }: { status: string; current: boolean }) {
  if (current) return <Badge tone="green" title="New releases are signed with this key">Signing</Badge>
  if (status === 'active') return <Badge title="Still trusted by the SDK; not used for new releases">Active</Badge>
  if (status === 'pending') return <Badge tone="amber" title="Generated, not activated yet">Pending</Badge>
  return <Badge title="No longer trusted for new releases">{status === 'retired' ? 'Retired' : status}</Badge>
}

function EnvsBlock({ pid, envs }: { pid: string; envs: Env[] }) {
  const [slug, setSlug] = useState('')
  const [name, setName] = useState('')
  const create = useApiMutation((v: { slug: string; name: string }) => api.post<Env>(`/projects/${pid}/envs`, v), () => [qk.envs(pid)])
  const del = useApiMutation((s: string) => api.del(`/projects/${pid}/envs/${s}`), () => [qk.envs(pid)])
  const toggleProtected = useApiMutation((e: Env) => api.patch<Env>(`/projects/${pid}/envs/${e.slug}`, { protected: !e.protected }), () => [qk.envs(pid)])
  return (
    <section className="card">
      <PanelHead title="Environments" count={envs.length} />
      <ul className="divide-y divide-rule-soft text-sm">
        {envs.map((e) => (
          <li key={e.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 py-3">
            <span className="flex min-w-0 items-center gap-2.5">
              <Link to="/p/$pid/env/$env" params={{ pid, env: e.slug }} className="mono truncate font-medium underline-offset-2 hover:underline">
                {e.slug}
              </Link>
              <span className="text-[0.8125rem] text-muted tabular-nums">{e.latest_version > 0 ? `v${e.latest_version}` : 'no release'}</span>
              {e.protected ? <Badge title="Publishing asks for confirmation">Protected</Badge> : null}
            </span>
            <span className="flex shrink-0 gap-1">
              <button className="btn btn-sm btn-quiet" onClick={() => toggleProtected.mutate(e)}>
                {e.protected ? 'Unprotect' : 'Protect'}
              </button>
              <button className="btn btn-sm btn-quiet btn-danger" onClick={() => confirmThen({ title: `Delete environment ${e.slug}?`, body: 'Every release of this environment is deleted. Running apps keep the last release they verified.', confirmLabel: 'Delete', danger: true }, () => del.mutate(e.slug))}>
                Delete
              </button>
            </span>
          </li>
        ))}
      </ul>
      {envs.length === 0 ? <EmptyState title="No environments" compact>Add one below, for example production or staging.</EmptyState> : null}
      <form
        className="flex flex-wrap gap-2 border-t border-rule-soft pt-4 sm:flex-nowrap"
        onSubmit={(e: FormEvent) => {
          e.preventDefault()
          create.mutate({ slug, name: name || slug }, { onSuccess: () => (setSlug(''), setName('')) })
        }}
      >
        <input className="input mono min-w-0 flex-1 basis-32" placeholder="slug (e.g. preview)" aria-label="environment slug" value={slug} onChange={(e) => setSlug(slugify(e.target.value))} pattern="[a-z0-9\-]+" required />
        <input className="input min-w-0 flex-1 basis-32" placeholder="name (optional)" aria-label="environment name" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="btn" disabled={create.isPending}>
          Add
        </button>
      </form>
      <ErrorBox error={create.error ?? del.error ?? toggleProtected.error} />
    </section>
  )
}

function PublishViaBlock({ project }: { project: Project }) {
  const toggle = useApiMutation((v: Project['publish_via']) => api.patch<Project>(`/projects/${project.id}`, { publish_via: v }), () => [qk.project(project.id)])
  const cli = project.publish_via === 'cli'
  const onToggle = () => {
    const body = cli
      ? `The dashboard will again be able to unwrap the project signing key in your browser (after you unlock). Members with a grant can publish and grant from here.`
      : `• The server will refuse releases and grants coming from a browser session (403 cli_only).\n• The dashboard will never receive the wrapped signing key for this project.\n• Publish, grant and rotation only via the envfront CLI (PAT auth).\n• Draft editing and read-only views keep working here.\n\nUse this when you do not want to trust the web app's JavaScript with key material.`
    confirmThen({ title: cli ? 'Publish via the dashboard again?' : 'Switch this project to CLI-only mode?', body, confirmLabel: cli ? 'Use the dashboard' : 'Go CLI-only', danger: !cli }, () => toggle.mutate(cli ? 'dashboard' : 'cli'))
  }
  const err = toggle.error instanceof ApiError && toggle.error.code === 'session_required' ? new Error('Changing publish mode requires a browser session (team admin), not a token.') : toggle.error
  return (
    <section className="card md:col-span-2">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-72">
          <h2 className="panel-title">Publish mode</h2>
          <p className="mt-1 max-w-3xl text-[0.8125rem] leading-relaxed text-muted">
            {cli
              ? 'CLI-only: the dashboard never touches the private key. Publish, grant and rotate with the envfront CLI.'
              : 'Dashboard: releases are signed in the browser after you unlock. Switch to CLI-only if you do not want to trust web JavaScript with key material.'}
          </p>
        </div>
        <button className="btn" onClick={onToggle} disabled={toggle.isPending} data-publish-via={project.publish_via}>
          {toggle.isPending ? '…' : cli ? 'Switch to dashboard publishing' : 'Switch to CLI-only'}
        </button>
      </div>
      {cli ? (
        <div className="mt-3">
        <Code
          text={`envfront init --project ${project.id}\nenvfront push --env production --from .env.production\nenvfront publish --env production\nenvfront key grant someone@example.com --project ${project.id}`}
        />
        </div>
      ) : null}
      <ErrorBox error={err} />
    </section>
  )
}

function SettingsBlock({ project }: { project: Project }) {
  const [days, setDays] = useState(project.settings.default_expires_days)
  const [origins, setOrigins] = useState(project.settings.origins.join('\n'))
  const save = useApiMutation(
    (v: Partial<Project>) => api.patch<Project>(`/projects/${project.id}`, v),
    () => [qk.project(project.id)],
  )
  const changed = Number(days) !== project.settings.default_expires_days || origins.split(/\s+/).filter(Boolean).join('\n') !== project.settings.origins.join('\n')
  return (
    <section className="card md:col-span-2">
      <PanelHead title="Settings" />
      <form
        className="mt-3 grid gap-x-6 gap-y-3 md:grid-cols-2"
        onSubmit={(e: FormEvent) => {
          e.preventDefault()
          save.mutate(
            {
              settings: { ...project.settings, default_expires_days: Number(days) || 0, origins: origins.split(/\s+/).filter(Boolean) },
            },
            { onSuccess: () => toast('Project settings saved') },
          )
        }}
      >
        <Field
          label="Default expires (days)"
          hint="0 = never. New releases get expires_at = now + days. Past that, the SDK applies onStale: 'warn' (default) keeps the values and emits a stale error; 'reject' refuses the release. Publishing again refreshes it."
        >
          <input className="input max-w-40" type="number" min={0} value={days} onChange={(e) => setDays(Number(e.target.value))} />
        </Field>
        <Field label="Allowed origins (soft CORS)" hint="One per line. Empty = any.">
          <textarea className="input mono" rows={3} placeholder="https://app.example.com" spellCheck={false} value={origins} onChange={(e) => setOrigins(e.target.value)} />
        </Field>
        <div className="md:col-span-2">
          <button className="btn btn-primary" disabled={save.isPending || !changed}>
            {save.isPending ? 'Saving…' : 'Save'}
          </button>
          <ErrorBox error={save.error} />
        </div>
      </form>
    </section>
  )
}

export function ProjectSetup() {
  const { pid } = useParams({ from: '/_authed/p/$pid/setup' })
  const p = useProject(pid)
  const envs = useEnvs(pid)
  if (!p.data) return null
  const keys = p.data.signing_keys.filter((k) => k.status === 'active').map((k) => k.pub)
  const firstEnv = envs.data?.[0]?.slug ?? 'production'
  const keysLit = keys.map((k) => `'${k}'`).join(', ')
  const json = JSON.stringify({ projectId: pid, environments: { default: firstEnv }, publicKeys: keys, baseUrl: window.location.origin, cdnUrl: CDN_URL }, null, 2)
  const vite = `// vite.config.ts
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import envfront from '@envfront/vite'

export default defineConfig({
  plugins: [react(), envfront()],   // reads envfront.json; embeds the latest verified release; writes src/envfront.d.ts
})`
  const envTs = `// src/env.ts — the one place the client is created; import it everywhere else
import { createEnv } from '@envfront/core'

export const env = createEnv({
  ...__ENVFRONT_CONFIG__,              // projectId, environment, publicKeys, baseUrl — injected by @envfront/vite from envfront.json
  embedded: __ENVFRONT_EMBEDDED__,     // release verified at build time: first render already has values, works offline
  // environment: () => location.hostname.startsWith('staging') ? 'staging' : 'production',   // pick by hostname instead
})`
  const mainTsx = `// src/main.tsx — import env first so SSE connects and the embedded release is applied before anything renders
import { env } from './env'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { EnvProvider } from '@envfront/react'
import { App } from './App'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <EnvProvider env={env} fallback={<p>Loading…</p>}>
      <App />
    </EnvProvider>
  </StrictMode>,
)`
  const usage = `// anywhere in React
import { useEnvValue } from '@envfront/react'
const apiUrl = useEnvValue('API_URL')        // typed via src/envfront.d.ts; re-renders only when API_URL changes

// outside React (fetch helpers, analytics, …)
import { env } from './env'
env.get('API_URL')
env.subscribe((values, meta) => console.log('env v' + meta.version, values))`
  const inline = `// no Vite plugin: pass the options yourself (keep publicKeys in source control, they are the trust anchor)
import { createEnv } from '@envfront/core'

export const env = createEnv({
  projectId: '${pid}',
  environment: '${firstEnv}',
  publicKeys: [${keysLit}],
  baseUrl: '${CDN_URL}',
})
await env.ready   // first values arrive from the network; nothing is embedded`
  const step = (n: number, title: string, why: string, code: string, lang?: string) => (
    <section className="grid grid-cols-[auto_minmax(0,1fr)] content-start items-center gap-x-3 gap-y-2 py-5" data-setup-step={n}>
      <span className="step-no sm:row-span-2 sm:self-start" aria-hidden="true">
        {n}
      </span>
      <h2 className="panel-title min-w-0">
        <span className="sr-only">{n}. </span>
        {title}
      </h2>
      <div className="col-span-2 min-w-0 space-y-2 sm:col-span-1 sm:col-start-2">
        <p className="max-w-3xl text-[0.8125rem] leading-relaxed text-muted">{why}</p>
        <Code text={code} lang={lang} />
      </div>
    </section>
  )
  return (
    <div className="space-y-6">
      <Notice>
        The public keys in <Mono>envfront.json</Mono> are the <b>trust anchor</b>: the SDK verifies every release against them and never asks the server which key to trust. Review changes to that file like a
        dependency bump.
      </Notice>
      <div className="card sm:px-6">
      <PanelHead title="Setup SDK" />
      <div className="divide-y divide-rule-soft">
      {step(1, 'Install', 'Core does the fetching and verifying; react gives you hooks; vite embeds a verified release at build time and generates types.', 'bun add @envfront/core @envfront/react @envfront/vite   # or npm i')}
      {step(
        2,
        'envfront.json (commit it)',
        'One config file, read by both the Vite plugin (step 3) and the envfront CLI (pull, push, publish, run). The runtime client never reads it: step 4 gets these values injected at build time.',
        json,
        'json',
      )}
      {step(3, 'Vite plugin', 'Embeds the latest verified release into the bundle (no empty first paint, offline start, version floor), defines __ENVFRONT_CONFIG__ / __ENVFRONT_EMBEDDED__ and writes src/envfront.d.ts with your keys as types.', vite, 'ts')}
      {step(4, 'src/env.ts', 'Create the client once, in its own module, from the injected config. Nothing from envfront.json is repeated here.', envTs, 'ts')}
      {step(5, 'Import it first', 'The first import of src/main.tsx (or index.ts) so the SSE connection opens and the embedded release is applied before React mounts. EnvProvider shows the fallback only when there is no embedded release yet.', mainTsx, 'tsx')}
      {step(6, 'Use the values', 'Hooks for components; env.get / env.subscribe anywhere else. Values update live when a release is published.', usage, 'ts')}
      </div>
      </div>
      <details className="card text-sm" data-setup-inline>
        <summary className="font-semibold">Not using Vite?</summary>
        <p className="my-2 text-xs text-muted">Any bundler works: create the client with inline options instead of the injected config. You lose the build-time embed, so render after env.ready.</p>
        <Code text={inline} lang="ts" />
      </details>
      <section className="space-y-2">
        <PanelHead title="Delivery endpoints (public, cacheable)" />
        <Code text={`${CDN_URL}/v1/p/${pid}/${firstEnv}/latest\n${CDN_URL}/v1/p/${pid}/${firstEnv}/events   (SSE)\n${CDN_URL}/v1/p/${pid}/${firstEnv}/chain`} />
      </section>
    </div>
  )
}

export function ProjectGrants() {
  const { pid } = useParams({ from: '/_authed/p/$pid/grants' })
  const { me } = useRouteContext({ from: '/_authed' })
  const p = useProject(pid)
  const grants = useGrants(pid)
  const org = useOrg(p.data?.org_id ?? '')
  const members = useMembers(p.data?.org_id ?? '', { enabled: !!p.data })
  const [userId, setUserId] = useState('')
  const [err, setErr] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const grant = useApiMutation((v: { kid: string; user_id: string; wrapped: unknown }) => api.post<Grant>(`/projects/${pid}/grants`, v), () => [qk.grants(pid)])
  const revoke = useApiMutation((id: string) => api.del(`/projects/${pid}/grants/${id}`), () => [qk.grants(pid)])
  if (!p.data) return null
  const project = p.data
  const kid = project.active_kid
  const granted = new Set((grants.data ?? []).filter((g) => g.kid === kid).map((g) => g.user_id))
  const candidates = (members.data ?? []).filter((m) => m.has_user_key && !granted.has(m.user_id))
  const who = (userId: string) => members.data?.find((m) => m.user_id === userId)?.email ?? truncateMiddle(userId, 18)
  const signers = (grants.data ?? []).filter((g) => g.kid === kid)
  // Granting re-wraps the private key in this browser, which only works for someone who already holds a grant.
  const iSign = signers.some((g) => g.user_id === me?.user.id)
  // No grant left = the private key is held by nobody (user key reset, or the last signer was removed): only a rotation helps.
  const lost = !!grants.data && signers.length === 0

  const doGrant = async (e: FormEvent) => {
    e.preventDefault()
    setErr(null)
    setBusy(true)
    try {
      if (!(await ensureUnlocked())) throw new Error('Unlock required')
      const key = await keystore.signingKey(pid, kid)
      const { pub } = await fetchUserPub(userId)
      const wrapped = await wrap(key.secret, b64urlDecode(pub))
      await grant.mutateAsync({ kid, user_id: userId, wrapped })
      setUserId('')
    } catch (e) {
      setErr(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <Notice>
        A <b>signer</b> holds a copy of the project signing key wrapped for their user key. Roles gate the API; only a signer can produce a valid signature. The server cannot create grants: it never has the private key.
      </Notice>
      {project.publish_via === 'cli' ? (
        <Notice tone="warn">
          This project is in <b>CLI-only mode</b>. The dashboard never unwraps the signing key. Grant signers with <code>envfront key grant &lt;email&gt;</code>.
        </Notice>
      ) : null}
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_21rem]">
      <section className="card min-w-0 lg:only:col-span-2">
        <div className="panel-head">
          <h2 className="panel-title flex min-w-0 flex-wrap items-baseline gap-x-1.5">
            Signers <span className="font-normal text-muted">of the signing key</span> <Mono className="font-normal text-ink-2">{kid}</Mono>
          </h2>
          {grants.data ? <span className="panel-count ml-auto">{plural(signers.length, 'signer')}</span> : null}
        </div>
        <ErrorBox error={grants.error} />
        {grants.isLoading ? <Spinner /> : null}
        <ul className="divide-y divide-rule-soft text-sm">
          {signers.map((g) => (
              <li key={g.id} className="flex flex-wrap items-center justify-between gap-2 py-3" data-signer={g.email}>
                <span className="min-w-0">
                  <span className="block truncate font-medium">{g.email}</span>
                  <span className="block text-xs text-muted" title={`granted by ${g.granted_by}`}>
                    granted by {g.granted_by === g.user_id ? 'themselves' : who(g.granted_by)} · {fmtDate(g.created_at)}
                  </span>
                </span>
                {project.publish_via !== 'cli' ? (
                  <button className="btn btn-sm btn-quiet btn-danger" onClick={() =>
                      confirmThen(
                        {
                          title: signers.length === 1 ? `Revoke the last signer (${g.email})?` : `Revoke ${g.email}?`,
                          body:
                            signers.length === 1
                              ? `This is the only grant of ${kid}. After it is revoked no one holds the key: nothing can be published until you rotate the signing key, and the app must ship the new public key.`
                              : 'They can no longer sign releases. If they may have kept a copy of the key, rotate it.',
                          confirmLabel: signers.length === 1 ? 'Revoke and lose the key' : 'Revoke',
                          danger: true,
                        },
                        () => revoke.mutate(g.id),
                      )
                    }>
                    Revoke
                  </button>
                ) : null}
              </li>
            ))}
        </ul>
        {lost ? (
          <div className="notice notice-no" role="alert" data-key-lost>
            <div className="font-semibold">No one holds this key, so nothing can be published.</div>
            <p className="mt-1 text-ink">
              The private half of <Mono>{kid}</Mono> only ever existed wrapped for its signers, and the last grant is gone (a user key was reset, or the last signer was removed). Nobody can grant it again, envfront included.
              Releases already published stay valid for the apps that trust this key.
            </p>
            <p className="mt-1 text-ink">Rotate: generate a new signing key, ship its public key with your app, then activate it.</p>
            <Link to="/p/$pid/keys" params={{ pid }} className="btn btn-sm btn-primary mt-2.5" data-key-lost-rotate>
              {project.publish_via === 'cli' ? 'See how to rotate' : 'Rotate the signing key'}
            </Link>
          </div>
        ) : grants.data && signers.length < 2 ? (
          <Notice tone="warn">Only one signer. If they lose their user key, this project key is lost and must be rotated. Grant a second member.</Notice>
        ) : null}
      </section>
      {project.publish_via !== 'cli' && !lost && grants.data && !iSign ? (
        <section className="card space-y-2 text-sm" data-grant-not-signer>
          <PanelHead title="Grant a member" />
          <p className="leading-relaxed text-ink-2">
            Only a current signer can grant: the key is re-wrapped for the new signer in the granter's browser, and yours cannot unwrap it without a grant. Ask {signers.map((g) => g.email).join(' or ')} to grant
            you from this page.
          </p>
        </section>
      ) : null}
      {project.publish_via !== 'cli' && !lost && iSign ? (
        <form onSubmit={(e) => void doGrant(e)} className="card space-y-2">
          <PanelHead title="Grant a member" />
          <div className="flex gap-2 pt-1 lg:flex-col">
            <Select className="w-full sm:w-80 lg:w-full" value={userId} options={[{ value: '', label: candidates.length ? 'Select a member…' : 'No member left to grant' }, ...candidates.map((m) => ({ value: m.user_id, label: m.email }))]} onChange={setUserId} aria-label="member to grant" data-grant-user />
            <button className="btn btn-primary lg:self-start" disabled={busy || !userId}>
              {busy ? 'Wrapping…' : 'Grant'}
            </button>
          </div>
          <p className="text-xs text-muted">
            Members without a user key cannot be granted. {org.data ? `Manage members in org ${org.data.name}.` : ''}
          </p>
          <ErrorBox error={err ?? grant.error} />
        </form>
      ) : null}
      </div>
    </div>
  )
}

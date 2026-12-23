import { Link, Outlet, useParams, useRouteContext } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'
import { ApiError, api } from '@/api/client'
import { fetchChain, qk, useDraft, useEnvs, useProject, useRelease, useReleases } from '@/api/hooks'
import type { Draft, Env, Envelope, Project, Release } from '@/api/types'
import { ensureUnlocked } from '@/components/unlock'
import { ExpiryBadge } from '@/components/expiry'
import { Badge, EmptyState, ErrorBox, Fact, Facts, Mono, Notice, PanelHead, Spinner, fmtDate, plural, short } from '@/components/ui'
import { expiryState } from '@/lib/expiry'
import { BundleError, KEY_RE, checkNext, keySet, marshalPayload, sign, verify, verifyChain, type Payload } from '@/crypto/bundle'
import { keystore } from '@/crypto/keystore'
import { confirmDialog } from '@/components/confirm'

function useEnvCtx(from: '/_authed/p/$pid/env/$env/' | '/_authed/p/$pid/env/$env/releases') {
  const { pid, env } = useParams({ from })
  const p = useProject(pid)
  const envs = useEnvs(pid)
  const e = envs.data?.find((x) => x.slug === env)
  return { pid, env, project: p.data, envObj: e, loading: p.isLoading || envs.isLoading, error: p.error ?? envs.error }
}

export function EnvLayout() {
  const { pid, env } = useParams({ from: '/_authed/p/$pid/env/$env' })
  const envs = useEnvs(pid)
  const envObj = envs.data?.find((x) => x.slug === env)
  const exp = expiryState(envObj?.latest_expires_at)
  return (
    <div className="space-y-4">
      {exp.kind === 'soon' || exp.kind === 'expired' ? (
        <Notice tone="warn">
          Latest release v{envObj?.latest_version} {exp.label}. Clients apply the SDK <Mono>onStale</Mono> policy (<Mono>'warn'</Mono> keeps using it, <Mono>'reject'</Mono> refuses it). Publish a new release to refresh <Mono>expires_at</Mono>.
        </Notice>
      ) : null}
      <nav className="seg" aria-label={`${env} sections`}>
        <Link to="/p/$pid/env/$env" params={{ pid, env }} className={SEG} activeOptions={{ exact: true }} activeProps={{ className: SEG_ACTIVE }} inactiveProps={{ className: SEG_IDLE }}>
          Draft
        </Link>
        <Link to="/p/$pid/env/$env/releases" params={{ pid, env }} className={SEG} activeProps={{ className: SEG_ACTIVE }} inactiveProps={{ className: SEG_IDLE }}>
          Releases
        </Link>
      </nav>
      <Outlet />
    </div>
  )
}

// Link concatenates className with activeProps/inactiveProps, so the colours live only in the two state classes.
const SEG = 'seg-item'
const SEG_ACTIVE = 'seg-on'
const SEG_IDLE = ''

type Row = { id: number; key: string; value: string }
let rowId = 1
const toRows = (values: Record<string, string>): Row[] => Object.keys(values).sort().map((k) => ({ id: rowId++, key: k, value: values[k] ?? '' }))

export function DraftTab() {
  const { pid, env, project, envObj, loading, error } = useEnvCtx('/_authed/p/$pid/env/$env/')
  const draft = useDraft(pid, env)
  const latest = useRelease(pid, env, envObj?.latest_version ?? 0)
  const qc = useQueryClient()
  const [rows, setRows] = useState<Row[]>([])
  const [base, setBase] = useState<number>(0)
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState<'' | 'save' | 'publish'>('')
  const [err, setErr] = useState<unknown>(null)
  const [ok, setOk] = useState<string | null>(null)

  useEffect(() => {
    if (draft.data && !dirty) {
      setRows(toRows(draft.data.values))
      setBase(draft.data.base_version)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.data])

  const values = useMemo(() => {
    const out: Record<string, string> = {}
    for (const r of rows) if (r.key) out[r.key] = r.value
    return out
  }, [rows])
  const invalid = rows.filter((r) => r.key && !KEY_RE.test(r.key)).map((r) => r.key)
  const dup = rows.map((r) => r.key).filter((k, i, a) => k && a.indexOf(k) !== i)

  const latestValues = useMemo(() => {
    if (!latest.data?.envelope || !project) return null
    try {
      const v = verify(latest.data.envelope, keySet(...project.signing_keys.map((k) => k.pub)))
      return v.parsed.values
    } catch {
      return null
    }
  }, [latest.data, project])

  const diff = useMemo(() => {
    const prev = latestValues ?? {}
    const added = Object.keys(values).filter((k) => !(k in prev))
    const removed = Object.keys(prev).filter((k) => !(k in values))
    const changed = Object.keys(values).filter((k) => k in prev && prev[k] !== values[k])
    return { added, removed, changed, any: added.length + removed.length + changed.length > 0 }
  }, [values, latestValues])

  if (loading) return <Spinner />
  if (error) return <ErrorBox error={error} />
  if (!project || !envObj) return <ErrorBox error={new Error('env not found')} />

  const update = (id: number, patch: Partial<Row>) => {
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)))
    setDirty(true)
  }
  const add = () => {
    setRows((rs) => [...rs, { id: rowId++, key: '', value: '' }])
    setDirty(true)
  }
  const remove = (id: number) => {
    setRows((rs) => rs.filter((r) => r.id !== id))
    setDirty(true)
  }

  const save = async (): Promise<Draft> => {
    const d = await api.put<Draft>(`/projects/${pid}/envs/${env}/draft`, { values, base_version: base })
    setBase(d.base_version)
    setDirty(false)
    await qc.invalidateQueries({ queryKey: qk.draft(pid, env) })
    return d
  }

  const onSave = async () => {
    setErr(null)
    setOk(null)
    setBusy('save')
    try {
      await save()
      setOk('Draft saved.')
    } catch (e) {
      setErr(e)
    } finally {
      setBusy('')
    }
  }

  const onPublish = async () => {
    setErr(null)
    setOk(null)
    if (invalid.length || dup.length) return setErr(new Error('Fix invalid or duplicate keys first'))
    if (envObj.protected && !(await confirmDialog({ title: `Publish to protected environment "${env}"?`, body: 'The release is signed in this tab and reaches every client of this environment within seconds.', confirmLabel: 'Publish' }))) return
    setBusy('publish')
    try {
      if (dirty) await save()
      if (!(await ensureUnlocked())) throw new Error('Unlock required to sign')
      const key = await keystore.signingKey(pid, project.active_kid)
      // Re-read latest env state right before signing to chain correctly.
      const fresh = await api.get<{ items: Env[] }>(`/projects/${pid}/envs`).then((r) => r.items.find((x) => x.slug === env))
      if (!fresh) throw new Error('env disappeared')
      const now = Math.floor(Date.now() / 1000)
      const days = project.settings.default_expires_days
      const payload: Payload = {
        v: 1,
        project: pid,
        env,
        version: fresh.latest_version + 1,
        issued_at: now,
        expires_at: days > 0 ? now + days * 86400 : null,
        prev: fresh.latest_version > 0 ? fresh.latest_hash : null,
        kid: key.kid,
        values,
      }
      checkNext(payload, fresh.latest_version, fresh.latest_hash)
      const bytes = marshalPayload(payload)
      const envelope: Envelope = sign(key.secret, bytes)
      verify(envelope, keySet(key.encoded)) // self-check before sending
      const rel = await api.post<Release>(`/projects/${pid}/envs/${env}/releases`, envelope)
      await Promise.all([qc.invalidateQueries({ queryKey: qk.envs(pid) }), qc.invalidateQueries({ queryKey: qk.releases(pid, env) }), qc.invalidateQueries({ queryKey: qk.draft(pid, env) })])
      setOk(`Published v${rel.version} (${short(rel.hash, 24)}) signed with ${key.kid} in your browser.`)
    } catch (e) {
      if (e instanceof ApiError && e.code === 'cli_only') setErr(new Error('This project is CLI-only: the server refuses releases signed through the dashboard. Run `envfront publish --env ' + env + '`.'))
      else setErr(e instanceof BundleError ? new Error(`pre-flight ${e.message}`) : e)
    } finally {
      setBusy('')
    }
  }

  const savedAt = draft.data?.updated_at && !draft.data.updated_at.startsWith('0001') ? draft.data.updated_at : null

  return (
    <div className="card space-y-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h2 className="panel-title flex flex-wrap items-center gap-x-2 gap-y-1">
            Draft of v{envObj.latest_version + 1}
            {envObj.protected ? <Badge title="Publishing asks for confirmation">Protected</Badge> : null}
            {dirty ? (
              <span className="flex items-center gap-1.5 text-[0.8125rem] font-normal tracking-normal text-warn" data-draft-dirty>
                <span className="h-1.5 w-1.5 rounded-full bg-warn" /> Unsaved changes
              </span>
            ) : null}
          </h2>
          <p className="mt-0.5 flex flex-wrap gap-x-3 text-[0.8125rem] text-muted">
            {diff.any ? (
              <span className="text-ink-2" data-draft-diff>
                {envObj.latest_version > 0 ? `vs v${envObj.latest_version}: ` : 'To publish: '}
                {[diff.added.length ? `${diff.added.length} added` : '', diff.changed.length ? `${diff.changed.length} changed` : '', diff.removed.length ? `${diff.removed.length} removed` : ''].filter(Boolean).join(', ')}
              </span>
            ) : (
              <span>{envObj.latest_version > 0 ? `Same values as v${envObj.latest_version}, the live release` : 'Nothing published yet'}</span>
            )}
            {savedAt ? <span>Saved {fmtDate(savedAt)}</span> : null}
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          <button className="btn" onClick={() => void onSave()} disabled={busy !== '' || !dirty}>
            {busy === 'save' ? 'Saving…' : 'Save draft'}
          </button>
          {project.publish_via === 'dashboard' ? (
            <button className="btn btn-primary" onClick={() => void onPublish()} disabled={busy !== '' || !diff.any}>
              {busy === 'publish' ? 'Signing…' : `Publish v${envObj.latest_version + 1}`}
            </button>
          ) : null}
        </div>
      </div>
      {project.publish_via === 'cli' ? (
        <Notice tone="warn">
          CLI-only mode: save the draft here, then run <code>envfront publish --env {env}</code>. The dashboard never touches the private key for this project.
        </Notice>
      ) : null}
      <ErrorBox error={err ?? draft.error} />
      {ok ? <Notice tone="ok">{ok}</Notice> : null}
      {/* A table on desktop; below sm every row becomes a small block (key + remove, value underneath). */}
      <div>
        <table className="w-full text-sm max-sm:block">
          <thead className="text-left max-sm:hidden">
            <tr>
              <th className="w-1/3">Key</th>
              <th>Value</th>
              <th className="w-28"></th>
            </tr>
          </thead>
          <tbody className="max-sm:block">
            {rows.map((r) => {
              const state = diff.added.includes(r.key) ? 'added' : diff.changed.includes(r.key) ? 'changed' : ''
              const bad = !!r.key && (!KEY_RE.test(r.key) || dup.includes(r.key))
              return (
                <tr key={r.id} className="max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_auto] max-sm:gap-x-2 max-sm:gap-y-1.5 max-sm:border-t max-sm:border-rule-soft max-sm:py-3 max-sm:first:border-t-0">
                  <td className="py-1.5 pr-3 max-sm:p-0">
                    <input className={`input mono ${bad ? 'border-no' : ''}`} value={r.key} placeholder="API_URL" aria-label="key" aria-invalid={bad || undefined} spellCheck={false} autoCapitalize="characters" onChange={(e) => update(r.id, { key: e.target.value.toUpperCase() })} />
                  </td>
                  <td className="py-1.5 pr-3 max-sm:order-3 max-sm:col-span-2 max-sm:p-0">
                    <input className="input mono" value={r.value} placeholder="value" aria-label={r.key ? `value of ${r.key}` : 'value'} spellCheck={false} onChange={(e) => update(r.id, { value: e.target.value })} />
                  </td>
                  <td className="py-1.5 text-right whitespace-nowrap max-sm:order-2 max-sm:p-0">
                    <span className="flex items-center justify-end gap-1.5">
                      {state ? <Badge tone={state === 'added' ? 'green' : 'blue'}>{state}</Badge> : null}
                      <button className="btn-bare hover:text-no!" onClick={() => remove(r.id)} aria-label="remove" title={r.key ? `Remove ${r.key}` : 'Remove'}>
                        <svg className="h-4 w-4" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M4.5 6h11M8 6V4.5h4V6M6 6l.6 9a1 1 0 0 0 1 .9h4.8a1 1 0 0 0 1-.9L14 6M8.5 9v4M11.5 9v4" />
                        </svg>
                      </button>
                    </span>
                  </td>
                </tr>
              )
            })}
            {diff.removed.map((k) => (
              <tr key={'rm-' + k} className="border-t border-rule-soft text-muted max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_auto] max-sm:gap-x-2 max-sm:gap-y-1 max-sm:py-3">
                <td className="py-2 pr-3 max-sm:p-0">
                  <Mono className="break-all line-through">{k}</Mono>
                </td>
                <td className="py-2 pr-3 max-sm:order-3 max-sm:col-span-2 max-sm:p-0">
                  <Mono className="break-all line-through">{latestValues?.[k]}</Mono>
                </td>
                <td className="py-2 text-right max-sm:order-2 max-sm:p-0">
                  <Badge tone="red">removed</Badge>
                </td>
              </tr>
            ))}
            {rows.length === 0 && diff.removed.length === 0 ? (
              <tr className="max-sm:block">
                <td colSpan={3} className="max-sm:block">
                  <EmptyState title="This draft is empty" compact>
                    Add a key, then publish: the release is signed in this tab and reaches running apps within seconds.
                  </EmptyState>
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-rule-soft pt-4">
        <button className="btn btn-sm" onClick={add}>
          + Add key
        </button>
        <span className="text-xs text-muted">
          {invalid.length ? <span className="text-no">invalid: {invalid.join(', ')} · </span> : null}
          {dup.length ? <span className="text-no">duplicate: {dup.join(', ')} · </span> : null}
          keys must match <Mono>^[A-Z][A-Z0-9_]*$</Mono> · {plural(Object.keys(values).length, 'key')}
        </span>
      </div>
    </div>
  )
}

export function ReleasesTab() {
  const { pid, env, project, envObj, loading, error } = useEnvCtx('/_authed/p/$pid/env/$env/releases')
  const list = useReleases(pid, env)
  const [picked, setSel] = useState<number>(0)
  const [chain, setChain] = useState<{ state: 'idle' | 'busy' | 'ok' | 'fail'; msg: string }>({ state: 'idle', msg: '' })
  if (loading) return <Spinner />
  if (error) return <ErrorBox error={error} />
  if (!project || !envObj) return null
  const ks = keySet(...project.signing_keys.map((k) => k.pub))
  // nothing picked yet → show the newest release instead of an empty panel
  const sel = picked || list.data?.[0]?.version || 0

  const runChain = async () => {
    setChain({ state: 'busy', msg: 'Fetching chain from delivery…' })
    try {
      const items = await fetchChain(pid, env)
      verifyChain(items, ks)
      const head = items.reduce((a, b) => (b.version > a.version ? b : a), items[0]!)
      const withPayload = items.filter((i) => i.payload).length
      const headOk = head.hash === envObj.latest_hash && head.version === envObj.latest_version
      setChain({
        state: headOk ? 'ok' : 'fail',
        msg: `${plural(items.length, 'release')}, ${withPayload} with payload: all signatures valid, prev links continuous. Head v${head.version} ${short(head.hash, 24)} ${headOk ? 'matches' : 'DOES NOT MATCH'} the management API (v${envObj.latest_version}).`,
      })
    } catch (e) {
      setChain({ state: 'fail', msg: e instanceof Error ? e.message : String(e) })
    }
  }

  // The chain was read and does not end where the API says it does: refused. A thrown error may be a failed fetch,
  // which decides nothing.
  const headDiffers = chain.state === 'fail' && chain.msg.includes('DOES NOT MATCH')

  return (
    <div className="grid items-start gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1.45fr)]">
      <section className="card min-w-0 space-y-3">
        <PanelHead
          title="Releases"
          aside={
            <button className="btn btn-sm" onClick={() => void runChain()} disabled={chain.state === 'busy' || envObj.latest_version === 0} title="Fetches every release from delivery and checks the signatures and links in this tab">
              Verify chain
            </button>
          }
        />
        {chain.state !== 'idle' ? (
          <Notice tone={chain.state === 'ok' ? 'ok' : headDiffers ? 'no' : chain.state === 'fail' ? 'warn' : 'info'}>
            <span className="break-words">{chain.msg}</span>
          </Notice>
        ) : null}
        <ErrorBox error={list.error} />
        {list.isLoading ? <Spinner /> : null}
        {list.data ? (
          <ul className="chain -mx-2 -mb-1.5 space-y-0.5 text-sm" data-chain={chain.state} data-release-list>
            {list.data.map((r) => (
              <li key={r.id}>
                <button className="chain-row" onClick={() => setSel(r.version)} aria-current={sel === r.version || undefined} data-release={r.version}>
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <b className="tabular-nums">v{r.version}</b>
                    {r.version === envObj.latest_version ? <Badge tone="green">live</Badge> : null}
                    <ExpiryBadge at={r.expires_at} />
                    <span className="ml-auto text-xs text-muted tabular-nums">{fmtDate(r.created_at)}</span>
                  </span>
                  <span className="mono mt-0.5 block truncate text-xs text-muted">
                    {short(r.hash, 20)} · {r.kid}
                  </span>
                </button>
              </li>
            ))}
            {list.data.length === 0 ? (
              <li>
                <EmptyState title="No releases yet" compact>
                  Publish the draft to create v1. Every later release links to the one before it.
                </EmptyState>
              </li>
            ) : null}
          </ul>
        ) : null}
      </section>
      <section className="min-w-0">{sel > 0 ? <ReleaseDetail pid={pid} env={env} version={sel} project={project} /> : null}</section>
    </div>
  )
}

function ReleaseDetail({ pid, env, version, project }: { pid: string; env: string; version: number; project: Project }) {
  const r = useRelease(pid, env, version)
  const qc = useQueryClient()
  const { me } = useRouteContext({ from: '/_authed' })
  const [restored, setRestored] = useState<string | null>(null)
  if (r.isLoading) return <Spinner />
  if (r.error) return <ErrorBox error={r.error} />
  if (!r.data?.envelope) return null
  let verified: { ok: true; values: Record<string, string>; hash: string; issued_at: number; expires_at: number | null; prev: string | null } | { ok: false; reason: string }
  try {
    const v = verify(r.data.envelope, keySet(...project.signing_keys.map((k) => k.pub)))
    verified = { ok: true, values: v.parsed.values, hash: v.hash, issued_at: v.parsed.issued_at, expires_at: v.parsed.expires_at, prev: v.parsed.prev }
  } catch (e) {
    verified = { ok: false, reason: e instanceof Error ? e.message : String(e) }
  }
  const restore = async () => {
    await api.post(`/projects/${pid}/envs/${env}/releases/${version}/restore`)
    await qc.invalidateQueries({ queryKey: qk.draft(pid, env) })
    setRestored(`Values of v${version} copied to draft. Publish to sign them as a new release.`)
  }
  // A valid signature over a hash the server reports differently is not a clearance.
  const mismatch = verified.ok && verified.hash !== r.data.hash
  return (
    <div className="card space-y-4 text-sm sm:p-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h3 className="panel-title">Release v{version}</h3>
        {verified.ok ? <Badge tone={mismatch ? 'zinc' : 'green'}>signature verified in browser</Badge> : null}
        <button className="btn btn-sm ml-auto" onClick={() => void restore()} title="Copy these values into the draft; nothing is published until you publish">
          Restore to draft
        </button>
      </div>
      {!verified.ok ? <Notice tone="no">INVALID: {verified.reason}</Notice> : mismatch ? <Notice tone="no">Hash mismatch: the server reports a different hash for this release than the one computed here.</Notice> : null}
      <Facts>
        <Fact k="Hash">
          <Mono className="text-xs!">{r.data.hash}</Mono>
        </Fact>
        <Fact k="Previous">
          <Mono className="text-xs!">{r.data.prev ?? 'null (genesis)'}</Mono>
        </Fact>
        <Fact k="Key id">
          <Mono className="text-xs!">{r.data.kid}</Mono>
        </Fact>
        <Fact k="Issued">{verified.ok ? fmtDate(verified.issued_at) : '—'}</Fact>
        <Fact k="Expires">{verified.ok ? <ExpiryBadge at={verified.expires_at} withDate /> : '—'}</Fact>
        <Fact k="Published by">
          <span title={r.data.published_by}>{r.data.published_by === me?.user.id ? `you (${me.user.email})` : r.data.published_by}</span> · {fmtDate(r.data.created_at)} · <span className="whitespace-nowrap">{r.data.size} B</span>
        </Fact>
      </Facts>
      {verified.ok ? (
        <table className="w-full" data-release-values>
          <thead className="text-left max-sm:sr-only">
            <tr>
              <th>Key</th>
              <th>Value</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(verified.values).map(([k, v]) => (
              <tr key={k} className="border-b border-rule-soft last:border-b-0 max-sm:block max-sm:py-1.5">
                <td className="pr-6! align-top whitespace-nowrap max-sm:block max-sm:py-0 max-sm:whitespace-normal">
                  <Mono className="break-all text-ink-2">{k}</Mono>
                </td>
                <td className="w-full break-all max-sm:block max-sm:py-0">
                  <Mono>{v}</Mono>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      {restored ? <Notice tone="ok">{restored}</Notice> : null}
    </div>
  )
}

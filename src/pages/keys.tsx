import { Link, useParams, useRouteContext } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { api } from '@/api/client'
import { fetchUserPub, qk, useGrants, useProject } from '@/api/hooks'
import type { Project } from '@/api/types'
import { ensureUnlocked } from '@/components/unlock'
import { Code, ErrorBox, Mono, Notice, Spinner, StepNo, fmtDate, plural, PanelHead, STACK_CAP, STACK_CELL, STACK_ROW, STACK_TABLE } from '@/components/ui'
import { KeyStatusBadge } from './project'
import { generateSigningKey } from '@/crypto/bundle'
import { wrap } from '@/crypto/keys'
import { keystore } from '@/crypto/keystore'
import { b64urlDecode } from '@/crypto/util'
import { rotationState, type RotationPhase } from '@/lib/rotation'
import { publicKeysSnippet } from '@/lib/snippets'
import { CopyText } from '@/components/copy'
import { confirmDialog } from '@/components/confirm'

type Busy = '' | 'generate' | 'regrant' | 'activate' | 'retire'

export function ProjectKeys() {
  const { pid } = useParams({ from: '/_authed/p/$pid/keys' })
  const { me } = useRouteContext({ from: '/_authed' })
  const p = useProject(pid)
  const grants = useGrants(pid)
  const qc = useQueryClient()
  const [deployed, setDeployed] = useState(false)
  const [busy, setBusy] = useState<Busy>('')
  const [err, setErr] = useState<unknown>(null)
  const [log, setLog] = useState<string[]>([])
  if (p.isLoading || grants.isLoading) return <Spinner />
  if (p.error || grants.error) return <ErrorBox error={p.error ?? grants.error} />
  if (!p.data || !grants.data) return null
  const project = p.data
  const all = grants.data
  const st = rotationState(project, all)
  const cli = project.publish_via === 'cli'
  const pending = st.pendingKey
  const meSignsPending = pending ? all.some((g) => g.kid === pending.kid && g.user_id === me.user.id) : false
  const meSignsActive = all.some((g) => g.kid === project.active_kid && g.user_id === me.user.id)
  const grantCount = (kid: string) => all.filter((g) => g.kid === kid).length

  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: qk.project(pid) }), qc.invalidateQueries({ queryKey: qk.grants(pid) }), qc.invalidateQueries({ queryKey: qk.myGrants(pid) })])
  const run = async (name: Busy, fn: () => Promise<void>) => {
    setErr(null)
    setBusy(name)
    try {
      await fn()
      await refresh()
    } catch (e) {
      setErr(e)
    } finally {
      setBusy('')
    }
  }

  const generate = () =>
    run('generate', async () => {
      if (!(await ensureUnlocked())) throw new Error('Unlock required: the new key is wrapped for your user key in the browser.')
      const userPub = keystore.userPub()
      if (!userPub) throw new Error('locked')
      const k = generateSigningKey()
      const self_grant = await wrap(k.secret, userPub)
      await api.post<Project>(`/projects/${pid}/keys`, { kid: k.kid, pub: k.encoded, self_grant })
      keystore.cacheSigningKey(pid, k)
      setLog((l) => [...l, `Generated ${k.kid} in this browser. Public key registered; private key wrapped for you only.`])
    })

  const regrant = () =>
    run('regrant', async () => {
      if (!pending) return
      if (!(await ensureUnlocked())) throw new Error('Unlock required to unwrap the new key.')
      const key = await keystore.signingKey(pid, pending.kid)
      for (const m of st.missing) {
        const { pub } = await fetchUserPub(m.user_id)
        const wrapped = await wrap(key.secret, b64urlDecode(pub))
        await api.post(`/projects/${pid}/grants`, { kid: pending.kid, user_id: m.user_id, wrapped })
        setLog((l) => [...l, `Granted ${pending.kid} to ${m.email} (wrapped in this browser).`])
      }
    })

  const activate = () =>
    run('activate', async () => {
      if (!pending) return
      await api.patch<Project>(`/projects/${pid}`, { active_kid: pending.kid })
      setDeployed(false)
      setLog((l) => [...l, `Activated ${pending.kid}. New releases are signed with it.`])
    })

  const retire = async (kid: string) => {
    const ok = await confirmDialog({
      title: `Retire ${kid}?`,
      body: `Clients that still only trust ${kid} will reject every release signed with the new key. Only continue if every app build in use already ships the new public key. Retired keys still verify old releases in the chain.`,
      confirmLabel: 'Retire key',
      danger: true,
    })
    if (!ok) return
    void run('retire', async () => {
      await api.patch<Project>(`/projects/${pid}/keys/${kid}`, { status: 'retired' })
      setLog((l) => [...l, `Retired ${kid}. Remove it from publicKeys in your app on the next deploy.`])
    })
  }

  const liveKeys = project.signing_keys.filter((k) => k.status === 'active')
  const activePub = st.activeKey?.pub ?? ''
  const bothKeys = pending ? [activePub, pending.pub] : [activePub]
  const stepStatus = (n: number): 'done' | 'current' | 'todo' => {
    const order: Record<RotationPhase, number> = { generate: 1, regrant: 2, activate: 3, retire: 5, done: 6 }
    const cur = st.phase === 'activate' && deployed ? 4 : order[st.phase]
    return n < cur ? 'done' : n === cur ? 'current' : 'todo'
  }

  return (
    <div className="space-y-4">
      <Notice>
        Rotation = new key generated in your browser, re-granted to every signer, shipped to your app as a second trusted public key, then activated. The old key is retired only after every app build trusts
        the new one. The server never sees a private key at any step.
      </Notice>
      {cli ? (
        <Notice tone="warn">
          CLI-only mode: the dashboard does not unwrap keys for this project. Rotate with the CLI:
          <Code text={`envfront key rotate --project ${pid}\n# then, after deploying publicKeys: [old, new]\nenvfront key rotate --project ${pid} --activate\nenvfront key rotate --project ${pid} --retire ${project.active_kid}`} />
        </Notice>
      ) : null}
      {grantCount(project.active_kid) === 0 && !pending ? (
        <Notice tone="warn">
          <span data-key-lost>
            <b>No one holds the signing key <Mono>{project.active_kid}</Mono>.</b> Its last grant is gone, so nothing can be published until you rotate. {cli ? 'Run the rotation with the CLI.' : 'Start with step 1: the new key is generated in this tab and granted to you.'} Step 2 has nobody to re-grant; apps
            keep verifying the releases they already have.
          </span>
        </Notice>
      ) : null}
      <ErrorBox error={err} />

      <section className="card space-y-4 sm:px-6">
        <PanelHead title="Rotation wizard" />
        <ol className="text-sm">
          <Step n={1} status={stepStatus(1)} title="Generate a new signing key">
            {st.phase === 'generate' && !cli ? (
              <button className="btn btn-primary" onClick={() => void generate()} disabled={busy !== ''}>
                {busy === 'generate' ? 'Generating…' : 'Generate new key'}
              </button>
            ) : pending ? (
              <span>
                Pending key <Mono>{pending.kid}</Mono> created {fmtDate(pending.created_at)}.
              </span>
            ) : null}
          </Step>
          <Step n={2} status={stepStatus(2)} title="Re-grant the new key to every current signer">
            {pending ? (
              <>
                <p>
                  {plural(st.signers.length, 'signer')} on <Mono>{project.active_kid}</Mono>; {st.missing.length} still missing a grant on <Mono>{pending.kid}</Mono>
                  {st.missing.length ? `: ${st.missing.map((m) => m.email).join(', ')}` : ''}.
                </p>
                {st.phase === 'regrant' && !cli ? (
                  meSignsPending ? (
                    <button className="btn btn-primary" onClick={() => void regrant()} disabled={busy !== ''}>
                      {busy === 'regrant' ? 'Wrapping…' : `Re-grant ${plural(st.missing.length, 'signer')}`}
                    </button>
                  ) : (
                    <Notice tone="warn">You do not hold the pending key. Ask whoever generated it to run this step, or generate a fresh key yourself.</Notice>
                  )
                ) : null}
              </>
            ) : null}
          </Step>
          <Step n={3} status={stepStatus(3)} title="Deploy your app trusting both public keys">
            {pending ? (
              <>
                <Code text={publicKeysSnippet(bothKeys)} lang="ts" />
                <Code text={JSON.stringify({ publicKeys: bothKeys }, null, 2)} lang="json" />
                {st.phase === 'activate' && !cli ? (
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={deployed} onChange={(e) => setDeployed(e.target.checked)} /> I have deployed the app with both public keys.
                  </label>
                ) : null}
              </>
            ) : (
              <span className="text-muted">The snippet with both keys appears here once a new key is generated.</span>
            )}
          </Step>
          <Step n={4} status={stepStatus(4)} title="Activate the new key">
            {pending && st.phase === 'activate' && !cli ? (
              <button className="btn btn-primary" onClick={() => void activate()} disabled={busy !== '' || !deployed}>
                {busy === 'activate' ? 'Activating…' : `Activate ${pending.kid}`}
              </button>
            ) : (
              <span className="text-muted">New releases will be signed with the new key. Old releases stay valid.</span>
            )}
          </Step>
          <Step n={5} status={stepStatus(5)} title="Retire the old key">
            {st.phase === 'retire' ? (
              <div className="space-y-3">
                <Notice tone="warn">Retire only when no app build in use trusts solely the old key. Retired keys still verify old releases in the chain.</Notice>
                {st.oldKeys.map((k) => (
                  <button key={k.kid} className="btn btn-danger mr-2" onClick={() => void retire(k.kid)} disabled={busy !== '' || cli}>
                    {busy === 'retire' ? 'Retiring…' : `Retire ${k.kid}`}
                  </button>
                ))}
              </div>
            ) : (
              <span className="text-muted">After activation, remove the old public key from your app on the next deploy and retire it here.</span>
            )}
          </Step>
        </ol>
        {log.length ? (
          <ul className="mono space-y-1 border-t border-rule-soft pt-3 text-xs text-muted">
            {log.map((l, i) => (
              <li key={i}>{l}</li>
            ))}
          </ul>
        ) : null}
      </section>

      <section className="card">
        <PanelHead title="All keys" count={project.signing_keys.length} />
        <div className="table-wrap mt-1">
          <table role="table" className={`records text-sm ${STACK_TABLE}`}>
            <thead role="rowgroup" className="text-left text-muted">
              <tr role="row">
                <th role="columnheader">Key id</th>
                <th role="columnheader">Public key</th>
                <th role="columnheader">Status</th>
                <th role="columnheader" className="text-right">Signers</th>
                <th role="columnheader">Created</th>
                <th role="columnheader"></th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              {project.signing_keys.map((k) => (
                <tr role="row" key={k.kid} className={`border-t border-rule-soft ${STACK_ROW}`} data-key={k.kid} data-key-status={k.status}>
                  <td role="cell" data-cap="Key id" className={`whitespace-nowrap ${STACK_CELL} ${STACK_CAP}`}>
                    <CopyText value={k.kid} max={16} />
                  </td>
                  <td role="cell" data-cap="Public key" className={`whitespace-nowrap ${STACK_CELL} ${STACK_CAP}`}>
                    <CopyText value={k.pub} max={30} data-pub={k.kid} />
                  </td>
                  <td role="cell" data-cap="Status" className={`whitespace-nowrap ${STACK_CELL} ${STACK_CAP}`}>
                    <KeyStatusBadge status={k.status} current={k.kid === project.active_kid} />
                  </td>
                  <td role="cell" data-cap="Signers" className={`text-right ${STACK_CELL} ${STACK_CAP}`}>{grantCount(k.kid) || (k.grants ?? 0)}</td>
                  <td role="cell" data-cap="Created" className={`text-xs whitespace-nowrap text-muted ${STACK_CELL} ${STACK_CAP}`}>{fmtDate(k.created_at)}</td>
                  <td role="cell" className={`text-right whitespace-nowrap ${STACK_CELL}`}>
                    {k.status === 'active' && k.kid !== project.active_kid && !cli ? (
                      <button className="btn btn-sm btn-quiet btn-danger" onClick={() => void retire(k.kid)} disabled={busy !== ''}>
                        Retire
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-muted">
          {plural(liveKeys.length, 'live key')}. {meSignsActive ? 'You can sign with the signing key.' : 'You do not hold the signing key.'}{' '}
          <Link to="/p/$pid/grants" params={{ pid }} className="underline">
            Manage signers
          </Link>
        </p>
      </section>
    </div>
  )
}

function Step({ n, status, title, children }: { n: number; status: 'done' | 'current' | 'todo'; title: string; children?: React.ReactNode }) {
  return (
    <li className="group/step flex gap-3 border-b border-rule-soft py-4 first:pt-0 last:border-b-0 last:pb-0" data-step={n} data-status={status} aria-current={status === 'current' ? 'step' : undefined}>
      <StepNo n={n} status={status} />
      <div className="min-w-0 flex-1 space-y-2">
        <div className={`leading-6 font-medium ${status === 'todo' ? 'text-muted' : ''}`}>
          {title}
          {status === 'done' ? <span className="sr-only"> (done)</span> : null}
        </div>
        {children}
      </div>
    </li>
  )
}

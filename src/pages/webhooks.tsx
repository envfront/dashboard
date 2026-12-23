import { useParams } from '@tanstack/react-router'
import { useState, type FormEvent } from 'react'
import { api } from '@/api/client'
import { qk, useApiMutation, useDeliveries, useWebhooks } from '@/api/hooks'
import type { Webhook, WebhookDelivery, WebhookEvent } from '@/api/types'
import { Badge, Code, ErrorBox, Mono, Notice, Spinner, fmtDate, CodeTabs, EmptyState, PanelHead, STACK_CAP, STACK_CELL, STACK_ROW, STACK_TABLE } from '@/components/ui'
import { toast } from '@/components/toast'
import { b64url, randomBytes } from '@/crypto/util'
import { goVerifySnippet, nodeVerifySnippet, pythonVerifySnippet } from '@/lib/snippets'
import { confirmDialog, confirmThen } from '@/components/confirm'
import { CopyText } from '@/components/copy'

const EVENTS: WebhookEvent[] = ['release.published']

export function ProjectWebhooks() {
  const { pid } = useParams({ from: '/_authed/p/$pid/webhooks' })
  const hooks = useWebhooks(pid)
  const [sel, setSel] = useState('')
  const [shown, setShown] = useState<{ id: string; secret: string } | null>(null)
  const [url, setUrl] = useState('')
  const [secret, setSecret] = useState('')
  const [events, setEvents] = useState<WebhookEvent[]>(EVENTS)
  const inv = () => [qk.webhooks(pid)]
  const create = useApiMutation((v: { url: string; events: WebhookEvent[]; secret?: string }) => api.post<Webhook>(`/projects/${pid}/webhooks`, v), inv)
  const patch = useApiMutation((v: { id: string; body: Partial<Pick<Webhook, 'url' | 'events' | 'active'>> & { secret?: string } }) => api.patch<Webhook>(`/projects/${pid}/webhooks/${v.id}`, v.body), inv)
  const del = useApiMutation((id: string) => api.del(`/projects/${pid}/webhooks/${id}`), inv)
  const test = useApiMutation((id: string) => api.post<WebhookDelivery>(`/projects/${pid}/webhooks/${id}/test`), (id) => [qk.deliveries(pid, id)])

  const submit = (e: FormEvent) => {
    e.preventDefault()
    create.mutate(
      { url, events, secret: secret || undefined },
      {
        onSuccess: (w) => {
          setUrl('')
          setSecret('')
          if (w.secret) setShown({ id: w.id, secret: w.secret })
          setSel(w.id)
        },
      },
    )
  }
  const rotateSecret = async (w: Webhook) => {
    if (!(await confirmDialog({ title: 'Rotate the webhook secret?', body: `${w.url}\n\nUpdate your receiver right after: deliveries signed with the old secret will fail its check.`, confirmLabel: 'Rotate secret' }))) return
    const s = 'whsec_' + b64url(randomBytes(32))
    patch.mutate({ id: w.id, body: { secret: s } }, { onSuccess: () => setShown({ id: w.id, secret: s }) })
  }

  if (hooks.isLoading) return <Spinner />
  if (hooks.error) return <ErrorBox error={hooks.error} />
  const list = hooks.data ?? []
  const selected = list.find((w) => w.id === sel) ?? null

  return (
    <div className="space-y-4">
      <Notice>
        Webhooks fire after a release is accepted (<Mono>release.published</Mono>). Generic receivers get a JSON body signed with <Mono>X-Envfront-Signature</Mono> (HMAC-SHA256 over <Mono>t.body</Mono>); Slack
        incoming-webhook URLs get a plain text message. Retries: 1m, 5m, 30m, 2h, 6h.
      </Notice>
      {shown ? (
        <Notice tone="warn">
          <div className="mb-1">
            Secret for <Mono>{list.find((w) => w.id === shown.id)?.url ?? shown.id}</Mono>. Shown once; store it as <Mono>ENVFRONT_WEBHOOK_SECRET</Mono> in your receiver.
          </div>
          <Code text={shown.secret} />
          <button className="btn btn-sm mt-2" onClick={() => setShown(null)}>
            I stored it
          </button>
        </Notice>
      ) : null}
      <div className="grid items-start gap-5 md:grid-cols-10">
        {/* left 4 : right 6 */}
        <section className="min-w-0 space-y-4 md:col-span-4">
          <div className="card">
            <PanelHead title="Endpoints" count={list.length} />
            <ul className="-mx-2 mt-1 space-y-0.5 text-sm">
              {list.map((w) => (
                <li key={w.id} data-webhook={w.id}>
                  <button
                    className={`w-full rounded-md px-2 py-2.5 text-left transition-colors hover:bg-wash ${sel === w.id ? 'bg-wash' : ''}`}
                    onClick={() => setSel(w.id)}
                    title={w.url}
                    aria-current={sel === w.id ? 'true' : undefined}
                  >
                    <span className="mono block truncate text-[0.8125rem] text-ink">{w.url.replace(/^https?:\/\//, '')}</span>
                    <span className="mt-1.5 flex flex-wrap gap-1">
                      <Badge>{w.kind === 'slack' ? 'Slack' : 'Generic'}</Badge>
                      <Badge tone={w.active ? 'green' : 'amber'}>{w.active ? 'Active' : 'Paused'}</Badge>
                      {w.last_status === null ? (
                        <Badge>Never sent</Badge>
                      ) : (
                        <Badge tone={w.last_status >= 200 && w.last_status < 300 ? 'green' : 'red'} title="Status of the last delivery">
                          {w.last_status ? `Last: ${w.last_status}` : 'Last: error'}
                        </Badge>
                      )}
                    </span>
                  </button>
                </li>
              ))}
              {list.length === 0 ? (
                <li>
                  <EmptyState title="No endpoints yet" compact>
                    Add a URL below to be notified each time a release is published.
                  </EmptyState>
                </li>
              ) : null}
            </ul>
          </div>
          <form onSubmit={submit} className="card space-y-2">
            <PanelHead title="Add endpoint" />
            <input className="input mono" type="url" placeholder="https://example.com/hooks/envfront" value={url} onChange={(e) => setUrl(e.target.value)} required aria-label="endpoint URL" />
            <div className="flex flex-wrap items-center gap-3 text-sm">
              {EVENTS.map((ev) => (
                <label key={ev} className="flex items-center gap-1">
                  <input type="checkbox" checked={events.includes(ev)} onChange={(e) => setEvents(e.target.checked ? [...events, ev] : events.filter((x) => x !== ev))} /> <Mono>{ev}</Mono>
                </label>
              ))}
            </div>
            <input className="input mono" placeholder="Signing secret (optional)" value={secret} onChange={(e) => setSecret(e.target.value)} autoComplete="off" aria-label="signing secret" />
            <p className="text-xs leading-relaxed text-muted">Leave the secret empty to let the server generate one. Slack URLs are detected automatically and are not signed.</p>
            <button className="btn btn-primary w-full justify-center" disabled={create.isPending || events.length === 0}>
              {create.isPending ? 'Adding…' : 'Add webhook'}
            </button>
            <ErrorBox error={create.error} />
          </form>
        </section>
        {/* right: the selected endpoint (actions + deliveries) and the receiver snippets */}
        <section className="min-w-0 space-y-3 md:col-span-6">
          <ErrorBox error={patch.error ?? del.error ?? test.error} />
          {selected ? (
            <div className="card space-y-2" data-webhook-detail={selected.id}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <CopyText value={selected.url} max={64} />
                  <div className="mt-1 flex flex-wrap items-center gap-1 text-xs text-muted">
                    <Badge>{selected.kind === 'slack' ? 'Slack' : 'Generic'}</Badge>
                    <Badge tone={selected.active ? 'green' : 'amber'}>{selected.active ? 'Active' : 'Paused'}</Badge>
                    <span>
                      {selected.events.join(', ')} · {selected.secret_set ? 'signed' : 'unsigned'} · {selected.last_delivered_at ? `last ${fmtDate(selected.last_delivered_at)}` : 'no deliveries yet'}
                    </span>
                  </div>
                </div>
                <span className="flex w-full flex-wrap gap-2 border-t border-rule-soft pt-3">
                  <button className="btn btn-sm" onClick={() => test.mutate(selected.id, { onSuccess: () => toast('Test delivery queued') })} disabled={test.isPending}>
                    Send test
                  </button>
                  <button className="btn btn-sm" onClick={() => patch.mutate({ id: selected.id, body: { active: !selected.active } }, { onSuccess: () => toast(selected.active ? 'Endpoint paused' : 'Endpoint resumed') })}>
                    {selected.active ? 'Pause' : 'Resume'}
                  </button>
                  {selected.kind === 'generic' ? (
                    <button className="btn btn-sm" onClick={() => void rotateSecret(selected)}>
                      Rotate secret
                    </button>
                  ) : null}
                  <button className="btn btn-sm btn-danger ml-auto" onClick={() => confirmThen({ title: 'Delete this webhook?', body: selected.url, confirmLabel: 'Delete', danger: true }, () => del.mutate(selected.id, { onSuccess: () => setSel('') }))}>
                    Delete
                  </button>
                </span>
              </div>
            </div>
          ) : (
            list.length ? <p className="rounded-lg border border-dashed border-rule py-6 text-center text-[0.8125rem] text-muted">Select an endpoint to see its actions and deliveries.</p> : null
          )}
          {selected ? <Deliveries pid={pid} hook={selected} /> : null}
          <section className="card text-sm" data-verify-snippets>
            <PanelHead title="Verify signatures in your receiver" />
            <p className="my-2 text-xs text-ink-2">
              Header <Mono>X-Envfront-Signature: t=&lt;unix&gt;,v1=&lt;hex&gt;</Mono>. <Mono>v1 = HMAC-SHA256(secret, t + "." + rawBody)</Mono>. Reject if <Mono>|now − t| &gt; 300s</Mono>.
            </p>
            <CodeTabs
              group="webhook-verify"
              tabs={[
                { id: 'node', label: 'Node', code: nodeVerifySnippet, lang: 'ts' },
                { id: 'go', label: 'Go', code: goVerifySnippet, lang: 'go' },
                { id: 'python', label: 'Python', code: pythonVerifySnippet, lang: 'python' },
              ]}
            />
          </section>
        </section>
      </div>
    </div>
  )
}

function Deliveries({ pid, hook }: { pid: string; hook: Webhook }) {
  const d = useDeliveries(pid, hook.id)
  return (
    <div className="card">
      <PanelHead title="Deliveries" />
      <ErrorBox error={d.error} />
      {d.isLoading ? <Spinner /> : null}
      {d.data?.length === 0 ? (
        <EmptyState title="No deliveries yet" compact>
          Use "Send test" to post a sample event to this endpoint.
        </EmptyState>
      ) : d.data ? (
        <div className="table-wrap mt-1">
          <table role="table" className={`records text-xs ${STACK_TABLE}`}>
            <thead role="rowgroup" className="text-left text-muted">
              <tr role="row">
                <th role="columnheader">Event</th>
                <th role="columnheader">Status</th>
                <th role="columnheader" className="text-right">Attempt</th>
                <th role="columnheader" className="text-right">Time</th>
                <th role="columnheader">Sent</th>
                <th role="columnheader">Next retry</th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              {d.data.map((x) => (
                <tr role="row" key={x.id} className={`border-t border-rule-soft ${STACK_ROW}`} data-delivery={x.id} data-status={x.status}>
                  <td role="cell" data-cap="Event" className={`whitespace-nowrap ${STACK_CELL} ${STACK_CAP}`}>
                    <Mono>{x.event}</Mono>
                  </td>
                  <td role="cell" data-cap="Status" className={`min-w-56 ${STACK_CELL} ${STACK_CAP}`}>
                    <Badge tone={x.status >= 200 && x.status < 300 ? 'green' : x.status === 0 && !x.error ? 'amber' : 'red'}>{x.status === 0 ? (x.error ? 'Failed' : 'Pending') : x.status}</Badge>
                    {x.error ? <span className="mt-1 block leading-relaxed [overflow-wrap:anywhere] text-ink-2">{x.error}</span> : null}
                  </td>
                  <td role="cell" data-cap="Attempt" className={`text-right ${STACK_CELL} ${STACK_CAP}`}>{x.attempt}</td>
                  <td role="cell" data-cap="Time" className={`text-right whitespace-nowrap ${STACK_CELL} ${STACK_CAP}`}>{x.duration_ms} ms</td>
                  <td role="cell" data-cap="Sent" className={`min-w-24 ${STACK_CELL} ${STACK_CAP}`}>{fmtDate(x.created_at)}</td>
                  <td role="cell" data-cap="Next retry" className={`min-w-24 ${STACK_CELL} ${STACK_CAP}`}>{x.next_retry_at ? fmtDate(x.next_retry_at) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  )
}

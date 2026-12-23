import { useNavigate, useParams, useSearch } from '@tanstack/react-router'
import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { CDN_URL } from '@/api/client'
import { useEnvs, useProject } from '@/api/hooks'
import { Code, ErrorBox, Mono, Notice, PanelHead, Spinner } from '@/components/ui'
import { isStack, setupSteps, STACKS, type StackId } from '@/lib/stacks'

const REMEMBER = 'envfront:setup-stack'

function lastStack(): StackId {
  try {
    const saved = localStorage.getItem(REMEMBER)
    if (isStack(saved)) return saved
  } catch {
    /* private mode */
  }
  return STACKS[0].id
}

/** Setup SDK: pick a stack, then its steps. The stack is in the address, so a link opens on the right one. */
export function ProjectSetup() {
  const { pid } = useParams({ from: '/_authed/p/$pid/setup' })
  const search = useSearch({ from: '/_authed/p/$pid/setup' })
  const navigate = useNavigate()
  const p = useProject(pid)
  const envs = useEnvs(pid)
  const stack = search.stack ?? lastStack()
  if (!p.data) return null
  if (envs.isLoading) return <Spinner />
  const environment = envs.data?.[0]?.slug ?? 'production'
  const steps = setupSteps(stack, {
    projectId: pid,
    environment,
    publicKeys: p.data.signing_keys.filter((k) => k.status === 'active').map((k) => k.pub),
    baseUrl: window.location.origin,
    cdnUrl: CDN_URL,
  })
  const pick = (id: StackId) => {
    try {
      localStorage.setItem(REMEMBER, id)
    } catch {
      /* private mode */
    }
    void navigate({ to: '/p/$pid/setup', params: { pid }, search: { stack: id }, replace: true, resetScroll: false })
  }
  const release = `${CDN_URL}/v1/p/${pid}/${environment}`
  return (
    <div className="space-y-6">
      <ErrorBox error={envs.error} />
      <Notice>
        The SDK verifies every release against the public keys in your code and never asks the server which key to trust. Review a change to them like a dependency upgrade.
      </Notice>
      <section className="card sm:px-6" data-setup-stack={stack}>
        <PanelHead title="Setup SDK" />
        <StackTabs value={stack} onPick={pick}>
          <ol className="divide-y divide-rule-soft">
            {steps.map((s, i) => (
              <li key={s.title} className="grid grid-cols-[auto_minmax(0,1fr)] content-start items-center gap-x-3 gap-y-2 py-5 last:pb-2" data-setup-step={i + 1}>
                <span className="step-no sm:row-span-2 sm:self-start" aria-hidden="true">
                  {i + 1}
                </span>
                <h3 className="panel-title min-w-0">
                  <span className="sr-only">{i + 1}. </span>
                  {s.title}
                </h3>
                <div className="col-span-2 min-w-0 space-y-3 sm:col-span-1 sm:col-start-2">
                  <p className="max-w-3xl text-[0.8125rem] leading-relaxed text-muted">{withCode(s.why)}</p>
                  {s.blocks.map((b) => (
                    <div key={b.file ?? b.code} className="space-y-1.5" data-setup-file={b.file}>
                      {b.file ? <Mono className="block text-xs text-ink-2">{b.file}</Mono> : null}
                      <Code text={b.code} lang={b.lang} />
                    </div>
                  ))}
                </div>
              </li>
            ))}
          </ol>
        </StackTabs>
      </section>
      <section className="space-y-2">
        <PanelHead title="Delivery endpoints (public, cacheable)" />
        <Code text={`${release}/latest\n${release}/events   (SSE)\n${release}/chain`} />
      </section>
    </div>
  )
}

const withCode = (text: string) => text.split('`').map((part, i) => (i % 2 ? <code key={i}>{part}</code> : part))

/** One tab per stack; arrow keys, Home and End move between them, as in any tab list. */
function StackTabs({ value, onPick, children }: { value: StackId; onPick: (id: StackId) => void; children: ReactNode }) {
  const id = useId()
  const list = useRef<HTMLDivElement>(null)
  // On a phone the strip is wider than the screen: keep the chosen tab in the middle of it.
  useEffect(() => {
    const strip = list.current
    const tab = strip?.querySelector<HTMLElement>('[aria-selected=true]')
    if (strip && tab) strip.scrollLeft = tab.offsetLeft - strip.offsetLeft - (strip.clientWidth - tab.offsetWidth) / 2
  }, [value])
  const move = (e: KeyboardEvent) => {
    const at = STACKS.findIndex((s) => s.id === value)
    const last = STACKS.length - 1
    const to = { ArrowRight: at === last ? 0 : at + 1, ArrowLeft: at === 0 ? last : at - 1, Home: 0, End: last }[e.key]
    if (to === undefined) return
    e.preventDefault()
    onPick(STACKS[to]!.id)
    list.current?.querySelectorAll<HTMLElement>('[role=tab]')[to]?.focus({ preventScroll: true })
  }
  return (
    <>
      <div ref={list} className="tabs mt-2" role="tablist" aria-label="Your stack" onKeyDown={move}>
        {STACKS.map((s) => {
          const on = s.id === value
          return (
            <button
              key={s.id}
              type="button"
              role="tab"
              id={`${id}-${s.id}`}
              aria-selected={on}
              aria-controls={`${id}-panel`}
              tabIndex={on ? 0 : -1}
              className={`tab ${on ? 'tab-active' : ''}`}
              onClick={() => onPick(s.id)}
              data-stack={s.id}
            >
              {s.label}
            </button>
          )
        })}
      </div>
      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${value}`}>
        {children}
      </div>
    </>
  )
}

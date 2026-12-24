import { Link } from '@tanstack/react-router'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { ApiError } from '@/api/client'
import { planLimitMessage } from '@/lib/plans'
import { SUPPORT_EMAIL } from '@/lib/links'
import { unverifiedHint } from '@/lib/verify'
import { useOrgCtx } from './orgctx'

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {hint ? <span className="mt-1 block text-xs leading-relaxed text-muted">{hint}</span> : null}
    </label>
  )
}

/** The head of a panel: what it is on the left; controls or a count on the right. `lg` is for a panel that is the whole screen. */
export function PanelHead({
  title,
  as: H = 'h2',
  size,
  description,
  aside,
  count,
  className = '',
}: {
  title: ReactNode
  as?: 'h1' | 'h2' | 'h3'
  size?: 'lg'
  description?: ReactNode
  aside?: ReactNode
  count?: ReactNode
  className?: string
}) {
  return (
    <div className={`panel-head ${className}`}>
      <div className={description ? 'min-w-0 flex-1 basis-60' : 'min-w-0'}>
        <H className={`min-w-0 break-words ${size === 'lg' ? 'text-xl tracking-tight' : 'panel-title'}`}>{title}</H>
        {description ? <p className="mt-0.5 text-[0.8125rem] text-muted">{description}</p> : null}
      </div>
      {count !== undefined && count !== null ? <span className={`panel-count ${aside ? '' : 'ml-auto'}`}>{count}</span> : null}
      {aside ? <div className="ml-auto flex min-w-0 flex-wrap items-center gap-2">{aside}</div> : null}
    </div>
  )
}

/** Captions and values in two columns: the caption column is as wide as its longest caption. */
export function Facts({ className = '', children }: { className?: string; children: ReactNode }) {
  return <dl className={`grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-1.5 ${className}`}>{children}</dl>
}

export function Fact({ k, children, ...rest }: { k: string; children: ReactNode } & { [key: `data-${string}`]: string | undefined }) {
  return (
    <>
      <dt className="cap">{k}</dt>
      <dd className="min-w-0 wrap-anywhere" {...rest}>
        {children}
      </dd>
    </>
  )
}

export const PlusIcon = () => (
  <svg className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <path d="M10 4.5v11M4.5 10h11" />
  </svg>
)

const Check = ({ className = 'h-3 w-3' }: { className?: string }) => (
  <svg className={className} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
    <path d="M5 10l3.5 3.5L15 7" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)

/** The number of a step; a check once it is done. */
export function StepNo({ n, status }: { n: number; status: 'done' | 'current' | 'todo' }) {
  const tone = status === 'done' ? 'bg-go/15! text-go!' : status === 'current' ? 'bg-ink-2! text-page!' : ''
  return (
    <span className={`step-no ${tone}`} aria-hidden="true">
      {status === 'done' ? <Check className="h-3.5 w-3.5" /> : n}
    </span>
  )
}

/** Where you are in a form of a few screens. */
export function Steps({ label, steps, current }: { label: string; steps: string[]; current: number }) {
  return (
    <ol className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[0.8125rem]" aria-label={label}>
      {steps.map((s, i) => (
        <li key={s} className={`flex items-center gap-1.5 ${i === current ? 'font-medium text-ink' : 'text-muted'}`} aria-current={i === current ? 'step' : undefined}>
          <span className="sr-only">{i + 1}. </span>
          <StepNo n={i + 1} status={i < current ? 'done' : i === current ? 'current' : 'todo'} />
          {s}
        </li>
      ))}
    </ol>
  )
}

/* A table that reads as stacked entries on a phone: below 640px each row is a block and each cell carries its column's
   caption (data-cap, drawn by CSS so it adds no text to the page). The header row stays for screen readers; write the
   roles out (role="table", "rowgroup", "row", "columnheader", "cell") because some browsers drop table semantics once
   display changes. */
export const STACK_TABLE = 'max-sm:block max-sm:[&>tbody]:block max-sm:[&>thead]:sr-only'
export const STACK_ROW = 'max-sm:block max-sm:py-2 max-sm:first:border-t-0'
export const STACK_CELL = 'max-sm:block max-sm:py-1! max-sm:pr-0! max-sm:pl-0! max-sm:text-left max-sm:empty:hidden'
export const STACK_CAP = 'max-sm:before:mb-0.5 max-sm:before:block max-sm:before:font-sans max-sm:before:text-xs max-sm:before:text-muted max-sm:before:content-[attr(data-cap)]'

export const PLAN_ERROR_CODES = new Set(['plan_limit', 'billing_read_only'])

/** Renders any error; 402 plan_limit / billing_read_only become a friendly notice with a billing link. */
export function ErrorBox({ error }: { error: unknown }) {
  if (!error) return null
  if (error instanceof ApiError && PLAN_ERROR_CODES.has(error.code)) return <PlanLimitNotice error={error} />
  if (error instanceof ApiError && error.code === 'org_2fa_required')
    return (
      <div className="notice notice-warn" role="alert" data-errorbox data-needs-2fa>
        This organization requires two-factor authentication.{' '}
        <Link to="/me/security" className="underline">
          Turn it on for your account
        </Link>
      </div>
    )
  const hint = unverifiedHint(error)
  if (hint) return <Notice tone="warn">{hint}</Notice>
  const msg = error instanceof Error ? error.message : String(error)
  return (
    <div className="notice notice-no flex items-start gap-2" role="alert" data-errorbox>
      <svg className="mt-0.5 h-4 w-4 shrink-0" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <circle cx="10" cy="10" r="7.25" />
        <path d="M10 6.5v4M10 13.4v.1" strokeLinecap="round" />
      </svg>
      <span className="min-w-0 break-words">{msg}</span>
    </div>
  )
}

export function PlanLimitNotice({ error }: { error: ApiError }) {
  const org = useOrgCtx()
  const isOwner = org?.role === 'owner'
  return (
    <div className="notice notice-warn" data-plan-error={error.code} data-errorbox>
      <div className="font-medium">{planLimitMessage(error.code, org?.plan ?? 'free')}</div>
      <div className="mt-0.5 text-ink-2">{error.message}</div>
      <div className="mt-1">
        {org?.plan === 'org' && error.code === 'plan_limit' ? (
          <span>
            Email <a className="underline" href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> with the org name and the limit you need.
          </span>
        ) : org ? (
          isOwner ? (
            <Link to="/o/$org/billing" params={{ org: org.slug }} search={{ checkout: undefined }} className="underline">
              Upgrade or fix billing →
            </Link>
          ) : (
            <span>Ask an owner of {org.name} to upgrade the plan or fix billing.</span>
          )
        ) : (
          <span>Ask your organization owner to upgrade the plan or fix billing.</span>
        )}
      </div>
    </div>
  )
}

export function Notice({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'warn' | 'ok' | 'no' }) {
  const cls = tone === 'warn' ? 'notice-warn' : tone === 'ok' ? 'notice-ok' : tone === 'no' ? 'notice-no' : ''
  return (
    <div className={`notice ${cls}`} role={tone === 'warn' || tone === 'no' ? 'alert' : undefined} data-errorbox>
      {children}
    </div>
  )
}

export function SpinnerIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg className={`spin ${className}`} viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <circle cx="10" cy="10" r="7.5" stroke="currentColor" strokeWidth="2" opacity="0.2" />
      <path d="M17.5 10a7.5 7.5 0 0 0-7.5-7.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  )
}

export function Spinner({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 py-6 text-sm text-muted" role="status" aria-live="polite">
      <SpinnerIcon />
      <span>{label}</span>
    </div>
  )
}

/** Grey placeholder block; size it with utilities (h-4 w-32 …). */
export function Skeleton({ className = 'h-4 w-full' }: { className?: string }) {
  return <span className={`skeleton ${className}`} aria-hidden="true" />
}

/** Placeholder for a bordered list (orgs, projects, releases) while the first page loads. */
export function SkeletonList({ rows = 3 }: { rows?: number }) {
  return (
    <ul className="divide-y divide-rule-soft rounded-lg border border-rule bg-panel" role="status" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <li key={i} className="flex items-center justify-between gap-4 px-4 py-3.5">
          <Skeleton className={`h-4 ${i % 2 ? 'w-40' : 'w-56'} max-w-[60%]`} />
          <Skeleton className="h-4 w-20" />
        </li>
      ))}
    </ul>
  )
}

/** Empty list / nothing-here-yet block: what it is, why it is empty, the one next step. */
export function EmptyState({ title, children, action, compact }: { title: string; children?: ReactNode; action?: ReactNode; compact?: boolean }) {
  return (
    <div className={`flex flex-col items-center text-center ${compact ? 'px-4 py-6' : 'px-6 py-12'}`} data-empty>
      <div className="text-sm font-medium text-ink">{title}</div>
      {children ? <p className="mt-1 max-w-sm text-[0.8125rem] leading-relaxed text-muted">{children}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  )
}

/** "1 signer" / "3 signers". */
export function plural(n: number, one: string, many = one + 's'): string {
  return `${n} ${n === 1 ? one : many}`
}

export function Badge({ children, tone = 'zinc', title }: { children: ReactNode; tone?: 'zinc' | 'green' | 'amber' | 'red' | 'blue'; title?: string }) {
  const m = { zinc: 'text-ink-2', green: 'text-go', amber: 'text-warn', red: 'text-no', blue: 'text-info' }
  return (
    <span className={`badge ${m[tone]}`} title={title}>
      {children}
    </span>
  )
}

export function Code({ text, lang }: { text: string; lang?: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="relative">
      <pre className="code-block overflow-x-auto p-3 pr-20 text-xs leading-relaxed" data-lang={lang}>
        {text}
      </pre>
      <button
        type="button"
        className="code-copy"
        data-copied={copied}
        onClick={() => {
          void navigator.clipboard.writeText(text)
          setCopied(true)
          setTimeout(() => setCopied(false), 1200)
        }}
      >
        {copied ? (
          <Check />
        ) : (
          <svg className="h-3 w-3" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <rect x="7" y="7" width="9" height="9" rx="1.5" />
            <path d="M13 7V5.5A1.5 1.5 0 0 0 11.5 4h-6A1.5 1.5 0 0 0 4 5.5v6A1.5 1.5 0 0 0 5.5 13H7" strokeLinecap="round" />
          </svg>
        )}
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  )
}

export type CodeTab = { id: string; label: string; code: string; lang?: string }

/** One code block with a tab per language. The choice is remembered per `group` (e.g. every "verify" snippet). */
export function CodeTabs({ tabs, group }: { tabs: CodeTab[]; group?: string }) {
  const key = group ? `envfront:codetab:${group}` : ''
  const [active, setActive] = useState(() => {
    try {
      const saved = key ? localStorage.getItem(key) : null
      if (saved && tabs.some((t) => t.id === saved)) return saved
    } catch {
      /* private mode */
    }
    return tabs[0]?.id ?? ''
  })
  const cur = tabs.find((t) => t.id === active) ?? tabs[0]
  if (!cur) return null
  const pick = (id: string) => {
    setActive(id)
    try {
      if (key) localStorage.setItem(key, id)
    } catch {
      /* ignore */
    }
  }
  return (
    <div data-code-tabs={group}>
      <div className="tabs" role="tablist">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={t.id === cur.id}
            className={`tab ${t.id === cur.id ? 'tab-active' : ''}`}
            onClick={() => pick(t.id)}
            data-code-tab={t.id}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="mt-2" role="tabpanel">
        <Code text={cur.code} lang={cur.lang} />
      </div>
    </div>
  )
}

// Open modals, oldest first. Only the top one reacts to Escape; the page scroll is locked while any is open.
const modalStack: symbol[] = []

const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'

/**
 * Dialog: Escape and a click on the backdrop close it, Tab stays inside, focus returns to whatever opened it.
 * A press that starts inside the dialog (selecting text in an input and releasing outside) does not close it.
 */
export function Modal({ title, children, onClose, wide }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean }) {
  const titleId = useId()
  const panel = useRef<HTMLDivElement>(null)
  const downOnBackdrop = useRef(false)
  const close = useRef(onClose)
  close.current = onClose

  useEffect(() => {
    const id = Symbol('modal')
    modalStack.push(id)
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const prevOverflow = document.body.style.overflow
    if (modalStack.length === 1) document.body.style.overflow = 'hidden'
    // autoFocus children already took focus; otherwise focus the panel so Tab starts inside the dialog
    if (!panel.current?.contains(document.activeElement)) panel.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (modalStack[modalStack.length - 1] !== id) return
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault()
        close.current()
        return
      }
      if (e.key !== 'Tab' || !panel.current) return
      const items = Array.from(panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null)
      if (items.length === 0) return e.preventDefault()
      const first = items[0]!
      const last = items[items.length - 1]!
      const active = document.activeElement
      // a popup rendered outside the panel (Select list) keeps its own focus handling
      if (active instanceof HTMLElement && !panel.current.contains(active) && active !== document.body) return
      if (e.shiftKey && (active === first || active === panel.current)) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && active === last) {
        e.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      const i = modalStack.indexOf(id)
      if (i >= 0) modalStack.splice(i, 1)
      if (modalStack.length === 0) document.body.style.overflow = prevOverflow
      if (opener && document.contains(opener)) opener.focus({ preventScroll: true })
    }
  }, [])

  return (
    <div
      className="overlay fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4"
      onMouseDown={(e) => {
        downOnBackdrop.current = e.target === e.currentTarget
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && downOnBackdrop.current) onClose()
        downOnBackdrop.current = false
      }}
      data-modal
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`dialog flex max-h-[calc(100dvh-1rem)] w-full flex-col outline-none sm:max-h-[calc(100dvh-2rem)] ${wide ? 'sm:max-w-xl' : 'sm:max-w-md'}`}
      >
        <div className="flex items-center justify-between gap-3 px-5 pt-4">
          <h2 id={titleId} className="min-w-0 text-base break-words">
            {title}
          </h2>
          <button type="button" className="btn-bare -mr-1.5 shrink-0" onClick={onClose} aria-label="Close">
            <svg className="h-4 w-4" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M5 5l10 10M15 5L5 15" />
            </svg>
          </button>
        </div>
        <div className="min-h-0 overflow-y-auto px-5 pt-3 pb-5">{children}</div>
      </div>
    </div>
  )
}

export function Mono({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <span className={`mono text-[0.8125rem] ${className}`}>{children}</span>
}

export function short(s: string | null | undefined, n = 16): string {
  if (!s) return '—'
  return s.length > n ? s.slice(0, n) + '…' : s
}

export function fmtDate(s: string | number | null | undefined): string {
  if (!s) return '—'
  const d = typeof s === 'number' ? new Date(s * 1000) : new Date(s)
  return Number.isNaN(d.getTime()) ? String(s) : d.toLocaleString()
}

export function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
}

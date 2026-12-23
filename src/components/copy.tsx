// Inline value (id, key, hash) shown truncated in the middle, full value on hover, copy button that appears on hover
// and confirms with "Copied". Keyboard: the copy button is focusable, so it also shows on focus.
import { useState } from 'react'
import { truncateMiddle } from '@/lib/text'

type Props = { value: string; max?: number; className?: string; title?: string; mono?: boolean } & { [key: `data-${string}`]: string | boolean | undefined }

export function CopyText({ value, max = 24, className = '', title, mono = true, ...rest }: Props) {
  const [copied, setCopied] = useState(false)
  const shown = truncateMiddle(value, max)
  const copy = () => {
    void navigator.clipboard?.writeText(value)
    setCopied(true)
    setTimeout(() => setCopied(false), 1200)
  }
  return (
    <span className={`group/copy inline-flex max-w-full items-center gap-1 align-middle ${className}`} data-copy-value={value} {...rest}>
      <span className={`${mono ? 'mono' : ''} truncate text-xs`} title={title ?? value}>
        {shown}
      </span>
      <button
        type="button"
        onClick={copy}
        aria-label={copied ? 'Copied' : 'Copy'}
        title={copied ? 'Copied' : 'Copy'}
        className={`shrink-0 rounded-md p-0.5 text-muted opacity-0 transition-opacity hover:bg-wash hover:text-ink focus:opacity-100 group-hover/copy:opacity-100 ${copied ? 'text-go opacity-100' : ''}`}
        data-copy-button
      >
        {copied ? (
          <svg className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
            <path d="M5 10l3.5 3.5L15 7" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        ) : (
          <svg className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <rect x="7" y="7" width="9" height="9" rx="1.5" />
            <path d="M13 7V5.5A1.5 1.5 0 0 0 11.5 4h-6A1.5 1.5 0 0 0 4 5.5v6A1.5 1.5 0 0 0 5.5 13H7" strokeLinecap="round" />
          </svg>
        )}
      </button>
    </span>
  )
}

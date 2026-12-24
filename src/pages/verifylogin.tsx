import { useQuery } from '@tanstack/react-query'
import { Link, useSearch } from '@tanstack/react-router'
import { useState } from 'react'
import { ApiError, api } from '@/api/client'
import { Prove } from '@/components/prove'
import { ErrorBox, Notice, PanelHead, Spinner } from '@/components/ui'
import type { Pending } from '@/lib/security'
import { useAfterAuth } from './auth'

/** /login/verify: the second step. The first one lives in a cookie of its own for ten minutes and opens nothing else. */
export function VerifyLoginPage() {
  const { next } = useSearch({ from: '/login/verify' })
  const after = useAfterAuth()
  const [expired, setExpired] = useState(false)
  const q = useQuery({ queryKey: ['auth', '2fa'] as const, queryFn: () => api.get<Pending>('/auth/2fa'), staleTime: 0, gcTime: 0, retry: false })
  const gone = (e: unknown) => e instanceof ApiError && e.code === 'login_expired'
  return (
    <div className="mx-auto max-w-sm">
      <div className="card space-y-4 p-6" data-login-verify>
        <PanelHead title="Two-factor authentication" as="h1" size="lg" />
        {expired || gone(q.error) ? (
          <>
            <Notice tone="warn">
              <span data-login-expired>This sign-in has expired, or too many codes were wrong. Start again.</span>
            </Notice>
            <Link to="/login" search={{ next }} className="btn btn-primary w-full justify-center py-2">
              Back to log in
            </Link>
          </>
        ) : (
          <>
            {q.isLoading ? <Spinner /> : null}
            <ErrorBox error={q.error} />
            {q.data ? (
              <Prove
                methods={q.data.methods}
                base="/auth/2fa"
                onDone={() => after(q.data.next || next)}
                onError={(e) => {
                  if (!gone(e)) return false
                  setExpired(true)
                  return true
                }}
              />
            ) : null}
            <p className="border-t border-rule-soft pt-3 text-center text-xs text-muted">
              <Link to="/login" search={{ next }} className="underline">
                Log in as someone else
              </Link>
            </p>
          </>
        )}
      </div>
    </div>
  )
}

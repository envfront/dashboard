import { Link, useNavigate, useParams } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { api } from '@/api/client'
import { fetchMe, qk } from '@/api/hooks'
import { Notice, PanelHead } from '@/components/ui'
import { stashToken, takeToken } from '@/lib/tokenStash'
import { verifyMessage, verifyStateFromError, type VerifyState } from '@/lib/verify'

/** /verify/:token — public; parks the single-use token in memory and replaces the URL with the tokenless /verify. */
export function VerifyTokenPage() {
  const { token } = useParams({ from: '/verify/$token' })
  const navigate = useNavigate()
  useEffect(() => {
    stashToken('verify', token)
    void navigate({ to: '/verify', replace: true })
  }, [token, navigate])
  return null
}

/** /verify — POSTs the stashed token once and shows the outcome (a direct visit without a token is "invalid"). */
export function VerifyPage() {
  const qc = useQueryClient()
  const [state, setState] = useState<VerifyState>('pending')
  const ran = useRef(false)
  useEffect(() => {
    if (ran.current) return
    ran.current = true
    const token = takeToken('verify')
    if (!token) {
      setState('invalid')
      return
    }
    api
      .post('/auth/verify', { token })
      .then(async () => {
        setState('ok')
        await qc.fetchQuery({ queryKey: qk.me, queryFn: fetchMe, staleTime: 0 }).catch(() => null)
      })
      .catch((e) => setState(verifyStateFromError(e)))
  }, [qc])
  const tone = state === 'ok' ? 'ok' : state === 'pending' ? 'info' : 'warn'
  return (
    <div className="mx-auto max-w-md">
      <div className="card space-y-4 p-6">
        <PanelHead title="Email verification" as="h1" size="lg" />
        <Notice tone={tone}>
          <span data-verify-state={state}>{verifyMessage(state)}</span>
        </Notice>
        {state !== 'pending' ? (
          <Link to="/" className="btn btn-primary w-full justify-center py-2">
            Continue
          </Link>
        ) : null}
      </div>
    </div>
  )
}

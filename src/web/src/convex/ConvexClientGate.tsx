import { type ReactNode, useEffect, useState } from 'react'
import { ConvexProvider, type ConvexReactClient, useMutation, useQuery } from 'convex/react'
import { api } from '../../../../convex/_generated/api'
import { BooksPortProvider } from './BooksContext'
import { QueryErrorBoundary } from './QueryErrorBoundary'

function TitleSortPreparation({ children }: { children: ReactNode }) {
  const ready = useQuery(api.runtime.titleSortReady, {})
  const reconcile = useMutation(api.runtime.reconcileTitleSort)
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (ready !== false || error) return
    let active = true
    void (async () => {
      try { while (active && await reconcile({}) > 0) {} }
      catch { if (active) setError(true) }
    })()
    return () => { active = false }
  }, [ready, reconcile, error, attempt])
  if (error) return <div role="alert" className="p-6 text-foreground">Could not prepare library ordering. <button type="button" onClick={() => { setError(false); setAttempt(value => value + 1) }}>Retry</button></div>
  if (!ready) return <div role="status" className="p-6 text-foreground">Preparing library ordering…</div>
  return <>{children}</>
}

export function ConvexClientGate({ client, children }: { client: ConvexReactClient; children: ReactNode }) {
  return <ConvexProvider client={client}><QueryErrorBoundary><TitleSortPreparation><BooksPortProvider>{children}</BooksPortProvider></TitleSortPreparation></QueryErrorBoundary></ConvexProvider>
}

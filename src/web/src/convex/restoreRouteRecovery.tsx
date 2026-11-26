import { useEffect, useRef, type ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import type { RestoreLifecycle } from './restoreLifecycle'

const CATEGORIES = new Set(['anime', 'movies', 'series', 'books', 'games'])


/** Replace a stale detail URL after this mounted library completes a new generation. */
export function RestoreRouteRecovery({ lifecycle, children }: { lifecycle: RestoreLifecycle | undefined; children: ReactNode }) {
  const location = useLocation()
  const observed = useRef<number | undefined>(undefined)
  const recover = lifecycle && !lifecycle.isBusy && observed.current !== undefined && lifecycle.generation !== observed.current
  // Only consume a generation after commit. Render-phase writes would swallow
  // the redirect when StrictMode or concurrent rendering replays this render.
  useEffect(() => {
    if (lifecycle && (observed.current === undefined || !lifecycle.isBusy)) observed.current = lifecycle.generation
  }, [lifecycle?.generation, lifecycle?.isBusy])

  const [, category, id, extra] = location.pathname.split('/')
  if (recover && category && CATEGORIES.has(category) && id && !extra) {
    return <Navigate to={{ pathname: `/${category}`, search: location.search }} replace />
  }
  return children
}

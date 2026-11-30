import { useQuery } from 'convex/react'
import { PageLoading } from '@/components/PageLoading'
import type { ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { api } from '../../../../convex/_generated/api'
import { useLibraryNavigate } from './useLibraryNavigate'

export function SafeSelection({ id, category, children }: { id: string; category: 'anime' | 'books'; children: ReactNode }) {
  const selected = useQuery(api.runtime.resolveSelection, { id, category })
  const navigate = useLibraryNavigate()
  const location = useLocation()
  if (selected === undefined) return <PageLoading label="Loading item…" />
  if (selected === null) return <div className="p-5" role="status">Item not found. <button type="button" className="underline" onClick={() => navigate(`/${category}${location.search}`)}>Return to gallery</button></div>
  return children
}

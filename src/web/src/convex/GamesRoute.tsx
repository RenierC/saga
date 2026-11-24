import { useLibraryNavigate } from './useLibraryNavigate'
import { useEffect, useMemo, useState } from 'react'
import { usePaginatedQuery } from 'convex/react'
import { useLocation, useParams } from 'react-router-dom'
import { api } from '../../../../convex/_generated/api'
import { type ConvexBooksShellData } from '@/components/Layout'
import { ConvexLayout as Layout } from './ConvexLayout'
import { GalleryResultsView, type GalleryCardItem } from '@/components/GalleryPresentation'
import { useHub } from '@/lib/HubContext'
import { useGalleryContinuity } from '@/lib/galleryContinuity'
import { GamesEntryDialog } from './GamesEntryDialog'
import { GameDetailRoute } from './GameDetailRoute'

export function GamesRoute() {
  const page = usePaginatedQuery(api.games.list, {}, { initialNumItems: 50 })
  const location = useLocation(); const navigate = useLibraryNavigate(); const { id } = useParams<{ id: string }>()
  const { selectedItemId, setSelectedItemId, viewMode } = useHub(); const { capture } = useGalleryContinuity()
  const [mode, setMode] = useState<'find' | 'provider' | 'manual' | null>(null); const [errors, setErrors] = useState<Set<string>>(new Set())
  useEffect(() => { setSelectedItemId(id ?? null) }, [id, setSelectedItemId])
  const rows = page.results; const params = useMemo(() => new URLSearchParams(location.search), [location.search]); const status = params.get('status') ?? ''; const sort = params.get('sort') ?? 'createdAt'
  const filtered = rows.filter(row => !['watchlist','in_progress','completed','dropped','paused'].includes(status) || row.status === status)
  const ordered = [...filtered].sort((a,b) => sort === 'title' ? a.title.localeCompare(b.title) : sort === 'rating' ? (b.rating ?? 0)-(a.rating ?? 0) : 0)
  const items: GalleryCardItem[] = ordered.map(row => ({ id: row._id, category: 'games', title: row.title, year: row.year, status: row.status, rating: row.rating, coverImage: row.galleryCoverUrl ?? null }))
  const shell: ConvexBooksShellData = { itemCount: page.status === 'Exhausted' ? rows.length : null, categoryCounts: page.status === 'Exhausted' ? { games: rows.length } : {}, onAdd: () => setMode('provider'), onSearch: () => setMode('find'), findLabel: 'Find in games', addLabel: 'Search Steam Store', manualLabel: 'Add manually', onManualAdd: () => setMode('manual') }
  const clear = () => { const next = new URLSearchParams(location.search); next.delete('status'); navigate({ pathname: '/games', search: next.toString() ? `?${next}` : '' }, { replace: true }) }
  return <>
    <Layout convexBooks={shell} overrideContent={<div className="flex h-full min-h-0 flex-1 flex-col min-w-0">
      <div className="flex flex-wrap items-center gap-2 px-3 pt-2 md:px-5" aria-label="Game actions"><div className="ml-auto flex flex-wrap gap-2"><button type="button" className="cmd-detail-disclosure" onClick={() => setMode('find')}>Find in games</button><button type="button" className="cmd-detail-disclosure" onClick={() => setMode('provider')}>Search Steam Store</button><button type="button" className="cmd-detail-disclosure" onClick={() => setMode('manual')}>Add manually</button></div></div>
      <GalleryResultsView items={items} isLoading={page.status === 'LoadingFirstPage'} isFetching={page.status === 'LoadingMore'} error={null} viewMode={viewMode} selectedItemId={selectedItemId} activeCategory="games" showFilteredEmpty={Boolean(status) && (page.status === 'LoadingFirstPage' || rows.length > 0)} imgErrors={errors}
        onOpen={item => { capture(item.id); setSelectedItemId(item.id); navigate(`/games/${item.id}${location.search}`) }} onImgError={itemId => setErrors(current => new Set(current).add(itemId))} onRetry={() => {}} onAdd={() => setMode('manual')} onClearFilter={clear} />
      {page.status === 'CanLoadMore' && <button type="button" className="cmd-detail-disclosure mx-auto my-3" onClick={() => page.loadMore(50)}>Load more games</button>}
    </div>} detailContent={id ? <GameDetailRoute key={id} id={id} /> : undefined} />
    <GamesEntryDialog open={mode !== null} mode={mode ?? 'find'} onClose={() => setMode(null)} onManualEntry={() => setMode('manual')} onCreated={gameId => { setMode(null); setSelectedItemId(gameId); navigate(`/games/${gameId}${location.search}`) }} />
  </>
}

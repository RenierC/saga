import { useGalleryParams } from './galleryParams'
import { useLibraryNavigate } from './useLibraryNavigate'
import { useEffect, useMemo, useState } from 'react'
import { usePaginatedQuery, useQuery } from 'convex/react'
import { useLocation, useParams } from 'react-router-dom'
import { api } from '../../../../convex/_generated/api'
import { type ConvexBooksShellData } from '@/components/Layout'
import { ConvexLayout as Layout } from './ConvexLayout'
import { GalleryResultsView, type GalleryCardItem } from '@/components/GalleryPresentation'
import { useHub } from '@/lib/HubContext'
import { useCommandPalette } from '@/components/CommandPalette/useCommandPalette'
import { useGalleryContinuity } from '@/lib/galleryContinuity'
import { MovieDetailRoute } from './MovieDetailRoute'

const validStatuses = ['watchlist', 'in_progress', 'completed', 'dropped', 'paused']

export function MoviesRoute() {

  const location = useLocation()
  const gallery = useGalleryParams()
  const page = usePaginatedQuery(api.movies.list, { ...gallery, ...(new URLSearchParams(location.search).get('sort') === 'year' ? { sort: 'year' as const } : {}) }, { initialNumItems: 50 })
  const rows = page.results
  const navigate = useLibraryNavigate()
  const { id } = useParams<{ id: string }>()
  const { selectedItemId, setSelectedItemId, viewMode } = useHub()
  const { capture } = useGalleryContinuity()
  const { openCmdK } = useCommandPalette()
  const [imgErrors, setImgErrors] = useState<Set<string>>(new Set())
  const params = useMemo(() => new URLSearchParams(location.search), [location.search])
  const status = params.get('status') ?? ''
  useEffect(() => { setSelectedItemId(id ?? null) }, [id, setSelectedItemId])

  const matchingStatus = validStatuses.includes(status)
  const items: GalleryCardItem[] = rows.map(movie => ({ id: movie._id, category: 'movies', title: movie.title, year: movie.details?.year ?? null, status: movie.status, rating: movie.rating ?? null, coverImage: movie.galleryCoverUrl ?? null }))
  const shell: ConvexBooksShellData = {
    itemCount: page.status === 'Exhausted' ? rows.length : null,
    // Other categories are deliberately absent; movie totals stay unknown until pagination is exhausted.
    categoryCounts: page.status === 'Exhausted' ? { movies: rows.length } : {},
  }
  const clearFilters = () => {
    const next = new URLSearchParams(location.search)
    next.delete('status')
    navigate({ pathname: '/movies', search: next.toString() ? `?${next}` : '' }, { replace: true })
  }
  const hasFilter = matchingStatus
  const hasItems = useQuery(api.runtime.categoryHasItems, hasFilter ? {category:'movies'} : 'skip')
  const loading = (hasFilter && hasItems === undefined) || page.status === 'LoadingFirstPage'
  return <>
    <Layout convexBooks={shell}
      overrideContent={<div className="flex h-full min-h-0 flex-1 flex-col min-w-0">
        <GalleryResultsView items={items} isLoading={loading} isFetching={page.status === 'LoadingMore'} error={null} viewMode={viewMode}
          selectedItemId={selectedItemId} activeCategory="movies" showFilteredEmpty={hasFilter && hasItems === true} imgErrors={imgErrors}
          onOpen={item => { capture(item.id); setSelectedItemId(item.id); navigate(`/movies/${item.id}${location.search}`) }}
          onImgError={itemId => setImgErrors(current => new Set(current).add(itemId))} onRetry={() => {}}
          onAdd={() => openCmdK({ mode: 'add' })} onClearFilter={clearFilters} />
        {page.status === 'CanLoadMore' && <button type="button" className="cmd-detail-disclosure mx-auto my-3" onClick={() => page.loadMore(50)}>Load more movies</button>}
      </div>}
      detailContent={id ? <MovieDetailRoute key={id} id={id} /> : undefined} />
  </>
}

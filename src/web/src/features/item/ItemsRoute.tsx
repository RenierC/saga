import { useEffect, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { usePaginatedQuery, useQuery } from 'convex/react'
import { api } from '../../../../../convex/_generated/api'
import { ConvexLayout as Layout } from '@/convex/ConvexLayout'
import { useGalleryParams } from '@/convex/galleryParams'
import { GalleryResultsView, type GalleryCardItem } from '@/components/GalleryPresentation'
import { useCommandPalette } from '@/components/CommandPalette/useCommandPalette'
import { useGalleryContinuity } from '@/lib/galleryContinuity'
import { getCategoryLabel, type CategoryKey } from '@/lib/categories'
import { useHub } from '@/lib/HubContext'
import { ItemDetail } from './ItemDetail'

/** The gallery and (when an id is in the URL) the detail pane, for any category. */
export function ItemsRoute({ category }: { category: CategoryKey }) {
  const location = useLocation()
  const navigate = useNavigate()
  const gallery = useGalleryParams()
  const page = usePaginatedQuery(api.items.gallery, { category, status: gallery.status, sort: gallery.sort === 'createdAt' ? 'added' : gallery.sort }, { initialNumItems: 50 })
  const { id } = useParams<{ id: string }>()
  const { selectedItemId, setSelectedItemId, viewMode } = useHub()
  const { capture } = useGalleryContinuity()
  const { openCmdK } = useCommandPalette()
  const [imgErrors, setImgErrors] = useState<Set<string>>(new Set())
  useEffect(() => { setSelectedItemId(id ?? null) }, [id, setSelectedItemId])

  const cards: GalleryCardItem[] = page.results.map(row => ({ id: row._id, category: row.category, title: row.title, year: row.year, status: row.status, rating: row.rating, coverImage: row.coverUrl, progress: row.position }))
  const hasFilter = gallery.status !== undefined
  const hasItems = useQuery(api.runtime.categoryHasItems, hasFilter ? { category } : 'skip')
  const clearFilters = () => {
    const next = new URLSearchParams(location.search)
    next.delete('status')
    navigate({ pathname: `/${category}`, search: next.toString() ? `?${next}` : '' }, { replace: true })
  }
  return <Layout convexBooks={{ itemCount: null, categoryCounts: {} }}
    overrideContent={<div className="flex h-full min-h-0 flex-1 flex-col min-w-0">
      <GalleryResultsView items={cards} isLoading={(hasFilter && hasItems === undefined) || page.status === 'LoadingFirstPage'} isFetching={page.status === 'LoadingMore'} error={null} viewMode={viewMode}
        selectedItemId={selectedItemId} activeCategory={category} showFilteredEmpty={hasFilter && hasItems === true} imgErrors={imgErrors}
        onOpen={item => { capture(item.id); setSelectedItemId(item.id); navigate(`/${category}/${item.id}${location.search}`) }}
        onImgError={itemId => setImgErrors(current => new Set(current).add(itemId))} onRetry={() => {}}
        onAdd={() => openCmdK({ mode: 'add' })} onClearFilter={clearFilters} />
      {page.status === 'CanLoadMore' && <button type="button" className="cmd-detail-disclosure mx-auto my-3" onClick={() => page.loadMore(50)}>Load more {getCategoryLabel(category).toLowerCase()}</button>}
    </div>}
    detailContent={id ? <ItemDetail key={id} id={id} /> : undefined} />
}

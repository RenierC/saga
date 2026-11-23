import { useParams, useSearchParams, useLocation, useNavigate } from 'react-router-dom'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { CATEGORIES, type CategoryKey } from '@/lib/categories'
import { useCommandPalette } from '@/components/CommandPalette/useCommandPalette'
import { useItems } from '@/lib/queryhooks'
import { useHub } from '@/lib/HubContext'
import type { ItemListQuery } from '@/lib/sagaApi'
import { detailPath } from '@/lib/utils'
import { useGalleryContinuity } from '@/lib/galleryContinuity'
import { GalleryResultsView } from '@/components/GalleryPresentation'
import type { GalleryCardItem } from '@/components/GalleryPresentation'

type ItemListStatus = NonNullable<ItemListQuery['status']>

function isCategoryKey(value: string | undefined): value is CategoryKey {
  return CATEGORIES.some(({ key }) => key === value)
}

function isItemListStatus(value: string): value is ItemListStatus {
  return value === 'watchlist'
    || value === 'in_progress'
    || value === 'completed'
    || value === 'dropped'
    || value === 'paused'
}

// ── HubPage ──────────────────────────────────────────────────────────────────

export function HubPage() {
  const { category } = useParams<{ category: string }>()
  const [searchParams] = useSearchParams()
  const location = useLocation()
  // Derive activeCategory from URL path so /movies/123 → activeCategory='movies'
  // (not '123'). This prevents the category-change effect from spuriously clearing
  // selectedItemId when navigating to a detail route within the same category.
  const pathCategory = location.pathname.split('/').filter(Boolean)[0]
  const requestedCategory = pathCategory || category
  const activeCategory: CategoryKey = isCategoryKey(requestedCategory)
    ? requestedCategory
    : 'movies'
  const statusFilter = searchParams.get('status') || ''
  const sortBy = (searchParams.get('sort') as 'createdAt' | 'rating' | 'title') || 'createdAt'
  const { setItemCount, setSelectedItemId, selectedItemId, viewMode } = useHub()
  const [imgErrors, setImgErrors] = useState<Set<string>>(new Set())
  const { openCmdK } = useCommandPalette()
  const { capture } = useGalleryContinuity()

  const { data: items = [], isLoading, isFetching, error, refetch } = useItems(
    activeCategory,
    isItemListStatus(statusFilter) ? statusFilter : undefined,
  )
  const { data: categoryItems, isLoading: categoryItemsLoading, isFetching: categoryItemsFetching, error: categoryItemsError } = useItems(activeCategory)
  const showFilteredEmpty = isItemListStatus(statusFilter)
    && (categoryItemsLoading || categoryItemsFetching || Boolean(categoryItemsError) || !categoryItems || categoryItems.length > 0)
  const navigate = useNavigate()

  useEffect(() => { setItemCount(items.length) }, [items.length, setItemCount])

  // Clear selected item when category changes — but only if the URL has
  // no :id. RouteBridge owns the URL→selection sync: when navigating to
  // /category/<id>, RouteBridge will set selectedItemId. HubPage must NOT
  // fight it. Previously this also compared selectedItemId vs urlId to
  // avoid clobbering, but effect ordering (HubPage may fire after
  // RouteBridge) meant selectedItemId was already set when HubPage ran —
  // the comparison didn't help.
  const { id: urlId } = useParams<{ category: string; id: string }>()
  useEffect(() => {
    if (!urlId) {
      setSelectedItemId(null)
    }
  }, [activeCategory, urlId, setSelectedItemId])

  const onImgError = useCallback((id: string) => {
    setImgErrors(prev => new Set(prev).add(id))
  }, [])

  const sortedItems = useMemo(() => {
    const list = [...items]
    if (sortBy === 'title') list.sort((a, b) => a.title.localeCompare(b.title))
    else if (sortBy === 'rating') list.sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0))
    else list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    return list
  }, [items, sortBy])

  const openItem = (item: GalleryCardItem) => {
    capture(item.id)
    setSelectedItemId(item.id)
    navigate(detailPath(item.category, item.id, location.search))
  }
  return <div className="flex h-full min-h-0 flex-1 flex-col min-w-0">
    <GalleryResultsView items={sortedItems} isLoading={isLoading} isFetching={isFetching} error={error}
      viewMode={viewMode} selectedItemId={selectedItemId} activeCategory={activeCategory}
      showFilteredEmpty={showFilteredEmpty} imgErrors={imgErrors} onOpen={openItem} onImgError={onImgError}
      onRetry={() => { void refetch() }} onAdd={() => openCmdK({ mode: 'add' })} onClearFilter={() => {
        const params = new URLSearchParams(location.search)
        params.delete('status')
        navigate({ pathname: location.pathname, search: params.toString() ? `?${params}` : '' })
      }} />
  </div>
}

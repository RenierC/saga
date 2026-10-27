import { useParams, useSearchParams, useLocation, useNavigate } from 'react-router-dom'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Star, Film } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import {
  formatTenPointRating,
  formatStatusLabel,
} from '@/lib/itemPresentation'
import { CATEGORIES, getCategoryMeta, type CategoryKey } from '@/lib/categories'
import { useCommandPalette } from '@/components/CommandPalette/useCommandPalette'
import { type Item as ShelfItem, useItems } from '@/lib/queryhooks'
import { useHub } from '@/lib/HubContext'
import type { ItemListQuery } from '@/lib/sagaApi'
import { detailPath } from '@/lib/utils'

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

function PosterFallback({ title, category }: { title: string; category: string }) {
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center bg-background px-4 text-center">
      <div className="flex h-14 w-14 items-center justify-center rounded-lg border border-input bg-secondary">
        <Film className="h-6 w-6 text-muted-foreground" />
      </div>
      <div className="mt-3 max-w-full space-y-1">
        <p className="text-[10px] uppercase tracking-[0.28em] text-muted-foreground">No cover art</p>
        <p className="text-[10px] uppercase tracking-[0.28em] text-muted-foreground/70">{getCategoryMeta(category)?.label ?? category}</p>
        <p className="line-clamp-3 text-sm font-medium leading-snug text-foreground">{title}</p>
      </div>
    </div>
  )
}

// ── Grid card (default gallery view) ───────────────────────────────────────

function GridCard({
  item,
  imgErrors,
  onImgError,
}: {
  item: ShelfItem
  imgErrors: Set<string>
  onImgError: (id: string) => void
}) {
  const year = item.year ?? null
  const { selectedItemId, setSelectedItemId } = useHub()
  const location = useLocation()
  const isSelected = item.id === selectedItemId
  const navigate = useNavigate()

  return (
    <div
      className={`cmd-card no-underline text-inherit group cursor-pointer ${isSelected ? 'cmd-card-selected' : ''}`}
      onClick={() => { setSelectedItemId(item.id); navigate(detailPath(item.category, item.id, location.search)) }}
      role="button"
      tabIndex={0}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { setSelectedItemId(item.id); navigate(detailPath(item.category, item.id, location.search)) } }}
    >
      <div className="w-full aspect-[2/3] relative bg-secondary overflow-hidden">
        {item.coverImage && !imgErrors.has(item.id) ? (
          <img
            src={item.coverImage}
            alt={item.title}
            className="cmd-card-img transition-transform duration-300 group-hover:scale-[1.02]"
            style={{ objectFit: item.category === 'games' ? 'contain' : 'cover' }}
            loading="lazy"
            decoding="async"
            onError={() => onImgError(item.id)}
          />
        ) : (
          <PosterFallback title={item.title} category={item.category} />
        )}
        <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-background/90 via-background/25 to-transparent pointer-events-none" />
        {/* Status badge — only when image loaded (not on fallback) */}
        {!imgErrors.has(item.id) && (
          <div className="absolute top-2 left-2">
            <Badge status={item.status} variant="outline" className="cmd-gallery-status rounded-md px-2 py-0.5 text-[10px] font-medium capitalize backdrop-blur-md shadow-sm">
              {formatStatusLabel(item.status)}
            </Badge>
          </div>
        )}
        {/* Rating — only when image loaded (not on fallback) */}
        {!imgErrors.has(item.id) && item.rating != null && item.rating > 0 && (
          <div className="cmd-gallery-rating absolute bottom-2 right-2">
            <Star size={12} />
            <span>{formatTenPointRating(item.rating)}</span>
          </div>
        )}
      </div>
      <div className="cmd-card-body">
        <p className="cmd-card-title group-hover:text-foreground/95">{item.title}</p>
        {year && <p className="text-xs text-muted-foreground mt-0.5">{year}</p>}
      </div>
    </div>
  )
}

// ── Row card (list view for quick succession edits) ──────────────────────────

function RowCard({
  item,
}: {
  item: ShelfItem
}) {
  const year = item.createdAt ? item.createdAt.slice(0, 4) : null
  const { selectedItemId, setSelectedItemId } = useHub()
  const isSelected = item.id === selectedItemId
  const navigate = useNavigate()
  const location = useLocation()

  return (
    <div
      className={`cmd-row-card ${isSelected ? 'cmd-row-card-selected' : ''}`}
      onClick={() => { setSelectedItemId(item.id); navigate(detailPath(item.category, item.id, location.search)) }}
      role="button"
      tabIndex={0}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { setSelectedItemId(item.id); navigate(detailPath(item.category, item.id, location.search)) } }}
    >
      {/* Cover thumbnail — 20% bigger */}
      <div className="h-[52px] w-[41px] shrink-0 overflow-hidden rounded-md border border-border bg-secondary">
        {item.coverImage ? (
          <img src={item.coverImage} alt={item.title} className="h-full w-full object-cover" style={{ objectFit: item.category === 'games' ? 'contain' : 'cover' }} loading="lazy" />
        ) : (
          <div className="flex h-full w-full items-center justify-center">
            <Film size={14} className="text-muted-foreground" />
          </div>
        )}
      </div>

      {/* Title + year */}
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-foreground">{item.title}</p>
        {year && <p className="text-xs text-muted-foreground">{year}</p>}
      </div>

      {/* Status badge — variant="outline" so bg-primary doesn't conflict with CSS var theming */}
      <Badge status={item.status} variant="outline" className="cmd-gallery-status shrink-0 text-[10px]">
        {formatStatusLabel(item.status)}
      </Badge>

      {/* Rating */}
      {item.rating != null && item.rating > 0 && (
        <div className="cmd-gallery-rating shrink-0">
          <Star size={11} />
          <span>{formatTenPointRating(item.rating)}</span>
        </div>
      )}
    </div>
  )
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
  const { setItemCount, setSelectedItemId, viewMode } = useHub()
  const [imgErrors, setImgErrors] = useState<Set<string>>(new Set())
  const { openCmdK } = useCommandPalette()

  const { data: items = [], isLoading, error, refetch } = useItems(
    activeCategory,
    isItemListStatus(statusFilter) ? statusFilter : undefined,
  )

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

  return (
    <div className="flex flex-1 flex-col overflow-visible min-w-0">
      {/* Grid gallery */}
      <div className="flex-1 overflow-y-auto px-3 md:px-5 pb-5 pt-4">
        {isLoading ? (
          <div className="cmd-grid">
            {Array.from({ length: 12 }).map((_, i) => (
              <div key={i} className="space-y-2">
                <Skeleton className="aspect-[2/3] rounded-lg" />
                <Skeleton className="h-3 w-3/4 rounded" />
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <p className="text-lg">Failed to load items</p>
            <p className="mt-1 text-sm text-muted-foreground">Check the console for details.</p>
            <Button variant="outline" className="mt-4 text-sm" onClick={() => refetch()}>Retry</Button>
          </div>
        ) : sortedItems.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <p className="text-lg">No items yet</p>
            <p className="mt-1 text-sm text-muted-foreground">Add your first {activeCategory} item.</p>
            <Button className="mt-4 gap-1.5 text-sm" size="sm" onClick={() => openCmdK({ mode: 'add' })}>
              <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M5 12h14" /><path d="M12 5v14" />
              </svg>
              Add item
            </Button>
          </div>
        ) : viewMode === 'list' ? (
          <div className="flex flex-col gap-2">
            {sortedItems.map(item => (
              <RowCard key={item.id} item={item} />
            ))}
          </div>
        ) : (
          <div className="cmd-grid">
            {sortedItems.map(item => (
              <GridCard key={item.id} item={item} imgErrors={imgErrors} onImgError={onImgError} />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

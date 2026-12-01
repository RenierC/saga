import { Film, BookOpen, Gamepad2, Clapperboard, Popcorn, Star } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { formatTenPointRating, formatStatusLabel } from '@/lib/itemPresentation'
import { getCategoryMeta, type CategoryKey } from '@/lib/categories'
import { formatGalleryProgress } from '@/lib/galleryProgress'
import { BookCoverArtwork } from '@/components/BookCoverArtwork'
import { useGalleryContinuity } from '@/lib/galleryContinuity'
import type { GalleryProgress } from '@/lib/domain'

export type GalleryCardItem = {
  id: string; category: CategoryKey; title: string; year: number | null; status: 'watchlist' | 'in_progress' | 'completed' | 'dropped' | 'paused'
  rating: number | null; coverImage: string | null; galleryProgress?: GalleryProgress
} & { coverState?: 'none' | 'loading' | 'failed' | 'absent' | 'ready' | 'custom_loading' | 'custom_failed' }

function PosterFallback({ category }: { category: string }) {
  const Icon = category === 'books' ? BookOpen : category === 'games' ? Gamepad2 : category === 'series' ? Clapperboard : category === 'anime' ? Clapperboard : Popcorn
  return <div aria-label={`${getCategoryMeta(category)?.label ?? category} cover unavailable`} className="cmd-card-fallback absolute inset-0 flex items-center justify-center"><Icon aria-hidden="true" size={28} /></div>
}

function GridCard({ item, imgErrors, onImgError, onOpen, selected }: {
  item: GalleryCardItem
  imgErrors: Set<string>
  onImgError: (id: string) => void
  onOpen: (item: GalleryCardItem) => void
  selected: boolean
}) {
  const progress = formatGalleryProgress(item.galleryProgress)
  const coverKey = item.category === 'books' ? `${item.id}\u0000${item.coverImage ?? ''}` : item.id
  const failed = imgErrors.has(coverKey)
  return <button type="button" data-item-id={item.id}
    aria-label={`${item.title}, ${formatStatusLabel(item.status)}${item.year ? `, ${item.year}` : ''}${progress ? `, ${progress}` : ''}`}
    className={`cmd-card no-underline text-inherit group cursor-pointer ${selected ? 'cmd-card-selected' : ''}`}
    onClick={() => onOpen(item)}>
    <div className="w-full aspect-[2/3] relative bg-secondary overflow-hidden">
      {item.category === 'books' ? <BookCoverArtwork itemId={item.id} src={item.coverImage} alt={item.title}
        processing={item.coverState === 'loading' || item.coverState === 'custom_loading'} fallback={<PosterFallback category={item.category} />}
        imageClassName="cmd-card-img transition-transform duration-300 group-hover:scale-[1.02]"
        onError={() => onImgError(coverKey)} />
        : item.coverImage && !failed ? <img src={item.coverImage} alt={item.title}
        className="cmd-card-img transition-transform duration-300 group-hover:scale-[1.02]"
        style={{ objectFit: item.category === 'games' ? 'contain' : 'cover' }} loading="lazy" decoding="async" onError={() => onImgError(item.id)} />
        : <PosterFallback category={item.category} />}
      <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-background/90 via-background/25 to-transparent pointer-events-none" />
      <div className="absolute top-2 left-2"><Badge status={item.status} variant="outline" className="cmd-gallery-status rounded-md px-2 py-0.5 text-[10px] font-medium capitalize backdrop-blur-md shadow-sm">{formatStatusLabel(item.status)}</Badge></div>
      {item.rating != null && item.rating > 0 && <div className="cmd-gallery-rating absolute bottom-2 right-2"><Star size={12} /><span>{formatTenPointRating(item.rating)}</span></div>}
    </div>
    <div className="cmd-card-body"><p className="cmd-card-title group-hover:text-foreground/95">{item.title}</p><div className="cmd-card-meta"><span>{item.year ?? ''}</span><span>{progress ?? ''}</span></div></div>
  </button>
}

function RowCard({ item, onOpen, selected }: { item: GalleryCardItem; onOpen: (item: GalleryCardItem) => void; selected: boolean }) {
  const processing = item.coverState === 'loading' || item.coverState === 'custom_loading'
  return <button type="button" data-item-id={item.id}
    aria-label={`${item.title}, ${formatStatusLabel(item.status)}${item.year ? `, ${item.year}` : ''}`}
    className={`cmd-row-card text-left ${selected ? 'cmd-row-card-selected' : ''}`} onClick={() => onOpen(item)}>
    <div className="relative h-[52px] w-[41px] shrink-0 overflow-hidden rounded-md border border-border bg-secondary">
      {item.category === 'books' ? <BookCoverArtwork itemId={item.id} src={item.coverImage} alt={item.title}
        processing={processing} compactStatus fallback={<div className="flex h-full w-full items-center justify-center"><Film size={14} className="text-muted-foreground" /></div>}
        />
        : item.coverImage ? <img src={item.coverImage} alt={item.title} className="h-full w-full" style={{ objectFit: item.category === 'games' ? 'contain' : 'cover' }} loading="lazy" />
        : <div className="flex h-full w-full items-center justify-center"><Film size={14} className="text-muted-foreground" /></div>}
    </div>
    <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium text-foreground">{item.title}</p>{item.year && <p className="text-xs text-muted-foreground">{item.year}</p>}</div>
    <Badge status={item.status} variant="outline" className="cmd-gallery-status shrink-0 text-[10px]">{formatStatusLabel(item.status)}</Badge>
    {item.rating != null && item.rating > 0 && <div className="cmd-gallery-rating shrink-0"><Star size={11} /><span>{formatTenPointRating(item.rating)}</span></div>}
  </button>
}

export function GalleryResultsView({ items, isLoading, isFetching, error, viewMode, selectedItemId, activeCategory, showFilteredEmpty, imgErrors, onOpen, onImgError, onRetry, onAdd, onClearFilter }: {
  items: GalleryCardItem[]
  isLoading: boolean
  isFetching: boolean
  error: unknown
  viewMode: 'grid' | 'list'
  selectedItemId: string | null
  activeCategory: CategoryKey
  showFilteredEmpty: boolean
  imgErrors: Set<string>
  onOpen: (item: GalleryCardItem) => void
  onImgError: (id: string) => void
  onRetry: () => void
  onAdd: () => void
  onClearFilter: () => void
}) {
  const { capture } = useGalleryContinuity()
  const open = (item: GalleryCardItem) => { capture(item.id); onOpen(item) }
  return <div className="min-h-0 flex-1 overflow-y-auto px-3 md:px-5 pb-5 pt-4" data-gallery-scrollport data-gallery-ready={!isLoading && !isFetching ? 'true' : 'false'} tabIndex={-1} role="region" aria-label="Gallery results">
    {isLoading ? <div className="cmd-grid">{Array.from({ length: 12 }).map((_, i) => <div key={i} className="space-y-2"><Skeleton className="aspect-[2/3] rounded-lg" /><Skeleton className="h-3 w-3/4 rounded" /></div>)}</div>
      : error ? <div className="flex flex-col items-center justify-center py-16 text-center"><p className="text-lg">Failed to load items</p><p className="mt-1 text-sm text-muted-foreground">Your items could not be loaded. Try again.</p><Button variant="outline" className="mt-4 text-sm" onClick={onRetry}>Retry</Button></div>
      : items.length === 0 ? <div className="flex flex-col items-center justify-center py-16 text-center"><p className="text-lg">{showFilteredEmpty ? 'No matching items' : 'No items yet'}</p><p className="mt-1 text-sm text-muted-foreground">{showFilteredEmpty ? 'Change or clear the current filter to see more.' : `Add your first ${getCategoryMeta(activeCategory)?.label ?? activeCategory} item.`}</p>{showFilteredEmpty ? <Button variant="outline" className="mt-4 text-sm" onClick={onClearFilter}>Clear filter</Button> : <Button className="mt-4 gap-1.5 text-sm" size="sm" onClick={onAdd}><svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14" /><path d="M12 5v14" /></svg>Add item</Button>}</div>
      : viewMode === 'list' ? <div className="flex flex-col gap-2">{items.map(item => <RowCard key={item.id} item={item} onOpen={open} selected={item.id === selectedItemId} />)}</div>
      : <div className="cmd-grid">{items.map(item => <GridCard key={item.id} item={item} imgErrors={imgErrors} onImgError={onImgError} onOpen={open} selected={item.id === selectedItemId} />)}</div>}
  </div>
}

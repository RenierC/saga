import { useEffect, useRef, useState, type ReactNode } from 'react'
import { LoaderCircle, Plus } from 'lucide-react'
import { EmptyState } from '@/components/saga/EmptyState'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { getShelfLabel, type Shelf } from '@/lib/categories'
import { queueName, type Status } from '@/lib/status'
import { GalleryCard, type GalleryCardData } from './GalleryCard'
import { useGalleryContinuity } from './galleryContinuity'

/** The calm line for an empty status tab: the category's own word for the queue, plain words for the rest. */
function emptyStatus(shelf: Shelf, status: Status) {
  if (status === 'queued')
    return shelf === 'all' ? 'Nothing queued.' : `Nothing on your ${queueName(shelf).toLowerCase()}.`
  return {
    active: 'Nothing in progress.',
    paused: 'Nothing paused.',
    completed: 'Nothing completed yet.',
    dropped: 'Nothing dropped.',
  }[status]
}

/** The shelf's cover grid with its loading and empty states. The next page loads as the end comes into view. */
export function GalleryGrid({
  header,
  items,
  shelf,
  search,
  loading,
  canLoadMore,
  loadingMore,
  onLoadMore,
  status,
  refined,
  count,
  onAdd,
  onClearFilter,
}: {
  /** Scrolls with the grid (the phone header, whose chip row pins). */
  header?: ReactNode
  items: GalleryCardData[]
  shelf: Shelf
  /** The shelf's query string, kept on item links so Back returns to the same view. */
  search: string
  loading: boolean
  canLoadMore: boolean
  loadingMore: boolean
  onLoadMore: () => void
  /** The selected status tab, if any: the cards leave their status tag out. */
  status: Status | undefined
  /** A genre or rewatch filter is on, on top of any status. */
  refined: boolean
  /** The shelf's total under the filters, shown at the end. */
  count: number | undefined
  onAdd: () => void
  onClearFilter: () => void
}) {
  const { capture } = useGalleryContinuity()
  const end = useRef<HTMLDivElement>(null)
  const [atEnd, setAtEnd] = useState(false)
  const more = canLoadMore || loadingMore
  useEffect(() => {
    const node = end.current
    if (!node) return
    const observer = new IntersectionObserver((entries) => setAtEnd(entries.some((entry) => entry.isIntersecting)))
    observer.observe(node)
    return () => observer.disconnect()
  }, [more])
  // Short pages are normal when a filter thins them, so ask again for as long as the end stays in view.
  useEffect(() => {
    if (atEnd && canLoadMore) onLoadMore()
  })
  return (
    <div
      className="min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]"
      data-gallery-scrollport
      data-gallery-ready={!loading ? 'true' : 'false'}
      tabIndex={-1}
      role="region"
      aria-label="Gallery results"
    >
      {header}
      <div className="px-3 py-3 max-md:pb-18 md:px-5 md:py-4">
        {loading ? (
          <Grid>
            {Array.from({ length: 12 }, (_, i) => (
              <div key={i} className="space-y-2">
                <Skeleton className="aspect-[2/3] rounded-md" />
                <Skeleton className="h-3 w-3/4 rounded" />
              </div>
            ))}
          </Grid>
        ) : items.length === 0 && !more ? (
          refined ? (
            <EmptyState
              title="Nothing matches these filters."
              action={
                <Button variant="secondary" onClick={onClearFilter}>
                  Clear filters
                </Button>
              }
            />
          ) : status ? (
            <EmptyState title={emptyStatus(shelf, status)} />
          ) : (
            <EmptyState
              title={shelf === 'all' ? 'Nothing in your library yet.' : `No ${getShelfLabel(shelf).toLowerCase()} yet.`}
              action={
                <Button size="sm" onClick={onAdd}>
                  <Plus size={13} strokeWidth={2.5} aria-hidden="true" />
                  Add
                </Button>
              }
            />
          )
        ) : (
          <Grid>
            {items.map((item) => (
              <GalleryCard
                key={item.id}
                item={item}
                filtered={status !== undefined}
                showCategory={shelf === 'all'}
                to={`/${shelf}/${item.id}${search}`}
                onOpen={() => capture(item.id)}
              />
            ))}
          </Grid>
        )}
        {more ? (
          <div ref={end} className="flex justify-center py-5 text-muted-foreground">
            <LoaderCircle size={16} aria-label="Loading more" className="animate-spin motion-reduce:animate-none" />
          </div>
        ) : (
          !loading &&
          items.length > 0 &&
          count !== undefined && (
            <p className="t-label py-5 text-center">
              {count} {count === 1 ? 'title' : 'titles'}
            </p>
          )
        )}
      </div>
    </div>
  )
}

/** Phones: three across, covers first. Desktop: as many as fit at 160 px or wider, so titles clip less. */
function Grid({ children }: { children: ReactNode }) {
  return (
    <div className="grid grid-cols-3 gap-x-2.5 gap-y-3 md:grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] md:gap-x-3.5 md:gap-y-5">
      {children}
    </div>
  )
}

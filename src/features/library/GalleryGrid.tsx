import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Plus } from 'lucide-react'
import { EmptyState } from '@/components/saga/EmptyState'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { getShelfLabel, type Shelf } from '@/lib/categories'
import { GalleryCard, type GalleryCardData } from './GalleryCard'
import { useGalleryContinuity } from './galleryContinuity'

/** The shelf's cover grid with its loading and empty states. The next page loads as the end comes into view. */
export function GalleryGrid({
  items,
  shelf,
  search,
  loading,
  canLoadMore,
  loadingMore,
  onLoadMore,
  hideStatus,
  filtered,
  count,
  onAdd,
  onClearFilter,
}: {
  items: GalleryCardData[]
  shelf: Shelf
  /** The shelf's query string, kept on item links so Back returns to the same view. */
  search: string
  loading: boolean
  canLoadMore: boolean
  loadingMore: boolean
  onLoadMore: () => void
  /** A status tab is selected, so the cards leave their status tag out. */
  hideStatus: boolean
  /** Some filter is on, so an empty shelf means "nothing matches", not "nothing yet". */
  filtered: boolean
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
      className="min-h-0 flex-1 overflow-y-auto px-3 py-4 [scrollbar-gutter:stable] md:px-5"
      data-gallery-scrollport
      data-gallery-ready={!loading ? 'true' : 'false'}
      tabIndex={-1}
      role="region"
      aria-label="Gallery results"
    >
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
        filtered ? (
          <EmptyState
            title="Nothing matches"
            hint="Change or clear the filters to see more."
            action={
              <Button variant="secondary" onClick={onClearFilter}>
                Clear filters
              </Button>
            }
          />
        ) : (
          <EmptyState
            title="No items yet"
            hint={shelf === 'all' ? 'Add your first item.' : `Add your first ${getShelfLabel(shelf)} item.`}
            action={
              <Button size="sm" className="gap-1.5" onClick={onAdd}>
                <Plus size={13} strokeWidth={2.5} />
                Add item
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
              filtered={hideStatus}
              showCategory={shelf === 'all'}
              to={`/${shelf}/${item.id}${search}`}
              onOpen={() => capture(item.id)}
            />
          ))}
        </Grid>
      )}
      {more ? (
        <div ref={end} className="t-label py-5 text-center">
          Loading more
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
  )
}

function Grid({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-[repeat(auto-fill,minmax(8.75rem,1fr))] gap-x-3.5 gap-y-5">{children}</div>
}

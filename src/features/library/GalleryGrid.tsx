import { Plus, Star } from 'lucide-react'
import { CoverImage } from '@/components/saga/CoverImage'
import { EmptyState } from '@/components/saga/EmptyState'
import { StatusBadge } from '@/components/saga/StatusBadge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { getCategoryLabel, type CategoryKey } from '@/lib/categories'
import { statusWord, type Status } from '@/lib/status'
import { useGalleryContinuity } from './galleryContinuity'
import './gallery.css'

export type GalleryCard = {
  id: string
  category: CategoryKey
  title: string
  year: number | null
  status: Status
  rating: number | null
  coverUrl: string | null
  position: string | null
}

function Card({ item, onOpen }: { item: GalleryCard; onOpen: (item: GalleryCard) => void }) {
  return (
    <button
      type="button"
      data-item-id={item.id}
      className="gallery-card group cursor-pointer text-inherit no-underline"
      onClick={() => onOpen(item)}
      aria-label={[item.title, statusWord(item.status, item.category), item.year, item.position]
        .filter(Boolean)
        .join(', ')}
    >
      <div className="relative aspect-[2/3] w-full overflow-hidden bg-secondary">
        <CoverImage
          src={item.coverUrl}
          alt={item.title}
          category={item.category}
          className="gallery-card-img transition-transform duration-slow group-hover:scale-[1.02]"
        />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-background/90 via-background/25 to-transparent" />
        <StatusBadge
          status={item.status}
          category={item.category}
          className="absolute top-2 left-2 shadow-sm backdrop-blur-md"
        />
        {item.rating !== null && item.rating > 0 && (
          <div className="gallery-rating absolute right-2 bottom-2">
            <Star size={12} />
            <span>{item.rating}/10</span>
          </div>
        )}
      </div>
      <div className="gallery-card-body">
        <p className="gallery-card-title group-hover:text-foreground/95">{item.title}</p>
        <div className="gallery-card-meta">
          <span>{item.year ?? ''}</span>
          <span>{item.position ?? ''}</span>
        </div>
      </div>
    </button>
  )
}

/** The cover grid for one category, with its loading and empty states. */
export function GalleryGrid({
  items,
  category,
  loading,
  fetchingMore,
  filtered,
  onOpen,
  onAdd,
  onClearFilter,
}: {
  items: GalleryCard[]
  category: CategoryKey
  loading: boolean
  fetchingMore: boolean
  filtered: boolean
  onOpen: (item: GalleryCard) => void
  onAdd: () => void
  onClearFilter: () => void
}) {
  const { capture } = useGalleryContinuity()
  const open = (item: GalleryCard) => {
    capture(item.id)
    onOpen(item)
  }
  return (
    <div
      className="min-h-0 flex-1 overflow-y-auto px-3 pt-4 pb-5 md:px-5"
      data-gallery-scrollport
      data-gallery-ready={!loading && !fetchingMore ? 'true' : 'false'}
      tabIndex={-1}
      role="region"
      aria-label="Gallery results"
    >
      {loading ? (
        <div className="gallery-grid">
          {Array.from({ length: 12 }, (_, i) => (
            <div key={i} className="space-y-2">
              <Skeleton className="aspect-[2/3] rounded-lg" />
              <Skeleton className="h-3 w-3/4 rounded" />
            </div>
          ))}
        </div>
      ) : items.length === 0 ? (
        filtered ? (
          <EmptyState
            title="No matching items"
            hint="Change or clear the current filter to see more."
            action={
              <Button variant="secondary" className="text-sm" onClick={onClearFilter}>
                Clear filter
              </Button>
            }
          />
        ) : (
          <EmptyState
            title="No items yet"
            hint={`Add your first ${getCategoryLabel(category)} item.`}
            action={
              <Button size="sm" className="gap-1.5 text-sm" onClick={onAdd}>
                <Plus size={13} strokeWidth={2.5} />
                Add item
              </Button>
            }
          />
        )
      ) : (
        <div className="gallery-grid">
          {items.map((item) => (
            <Card key={item.id} item={item} onOpen={open} />
          ))}
        </div>
      )}
    </div>
  )
}

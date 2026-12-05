import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Star } from 'lucide-react'
import { CoverImage } from '@/components/saga/CoverImage'
import { categoryOf, type CategoryKey } from '@/lib/categories'
import { STATUS_UI, statusWord, type Status } from '@/lib/status'
import { cn } from '@/lib/utils'
import './gallery.css'

export type GalleryCardData = {
  id: string
  category: CategoryKey
  title: string
  year: number | null
  status: Status
  rating: number | null
  coverUrl: string | null
  position: string | null
}

/** The rating on the cover: a solid chip with a star, legible on any art. */
function RatingChip({ rating }: { rating: number }) {
  return (
    <span className="absolute right-1.5 bottom-1.5 inline-flex items-center gap-1 rounded-md border border-border bg-background px-1.5 py-0.5 shadow-sm">
      <Star size={11} aria-hidden="true" className="fill-rating text-rating" />
      <span className="t-value text-foreground">{rating}</span>
    </span>
  )
}

/** Status on the cover: a chip on the canvas color with a colored dot and the word. */
function StatusTag({ status, category }: { status: Status; category: CategoryKey }) {
  return (
    <span className="absolute top-1.5 left-1.5 inline-flex items-center gap-1.5 rounded-md border border-border bg-background/90 px-1.5 py-0.5 t-micro text-foreground shadow-sm">
      <span aria-hidden="true" className={cn('size-2 rounded-full bg-current', STATUS_UI[status].text)} />
      {statusWord(status, category)}
    </span>
  )
}

/** The gallery card: cover and caption in one bordered box, a real link; lift and zoom on hover; a sans title with
 * two lines always reserved, so the year / position row lines up across a row. Games use the same portrait card,
 * their art shown whole. `filtered` hides the status tag (the tab already says it); `showCategory` (the All shelf)
 * puts the category's icon before the year. `to` is the item under the shelf you are on. */
export function GalleryCard({
  item,
  filtered,
  showCategory = false,
  to,
  onOpen,
}: {
  item: GalleryCardData
  filtered: boolean
  showCategory?: boolean
  to: string
  onOpen?: () => void
}) {
  const { icon: Icon, label } = categoryOf(item.category)
  const year: ReactNode = (
    <span className="flex items-center gap-1.5">
      {showCategory && <Icon size={12} role="img" aria-label={label} />}
      {item.year ?? ''}
    </span>
  )
  return (
    <Link
      to={to}
      data-item-id={item.id}
      onClick={onOpen}
      aria-label={[item.title, statusWord(item.status, item.category), item.year, item.position]
        .filter(Boolean)
        .join(', ')}
      className="gallery-card group block min-w-0 overflow-hidden rounded-md border border-border bg-background text-inherit no-underline"
    >
      <div className="gallery-card-cover relative aspect-[2/3] overflow-hidden bg-surface">
        <CoverImage
          src={item.coverUrl}
          alt={item.title}
          category={item.category}
          className="gallery-card-zoom transition-[transform,filter] duration-slow ease-out group-hover:brightness-110"
        />
        {!filtered && <StatusTag status={item.status} category={item.category} />}
        {item.rating !== null && item.rating > 0 && <RatingChip rating={item.rating} />}
      </div>
      <div className="px-2.5 pt-2 pb-2.5">
        <p className="t-body line-clamp-2 min-h-[2lh]">{item.title}</p>
        <p className="t-value mt-1 flex justify-between gap-2 text-muted-foreground">
          {year}
          <span className="truncate">{item.position ?? ''}</span>
        </p>
      </div>
    </Link>
  )
}

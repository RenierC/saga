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

/** The rating on the cover: a solid chip with a star, legible on any art. Smaller on a phone's narrow cover. */
function RatingChip({ rating }: { rating: number }) {
  return (
    <span className="absolute right-1 bottom-1 inline-flex items-center gap-0.5 rounded-sm border border-border bg-background px-1 py-px shadow-sm md:right-1.5 md:bottom-1.5 md:gap-1 md:rounded-md md:px-1.5 md:py-0.5">
      <Star size={11} aria-hidden="true" className="fill-rating text-rating max-md:size-[9px]" />
      <span className="t-value text-foreground">{rating}</span>
    </span>
  )
}

/** Status on the cover: a chip on the canvas color with a colored dot and the word, for every status. */
function StatusTag({ status, category }: { status: Status; category: CategoryKey }) {
  return (
    <span className="t-micro absolute top-1 left-1 inline-flex max-w-[calc(100%-0.5rem)] items-center gap-1 rounded-sm border border-border bg-background/90 px-1 py-px text-foreground shadow-sm md:top-1.5 md:left-1.5 md:gap-1.5 md:rounded-md md:px-1.5 md:py-0.5">
      <span
        aria-hidden="true"
        className={cn('size-1.5 shrink-0 rounded-full bg-current md:size-2', STATUS_UI[status].text)}
      />
      <span className="truncate">{statusWord(status, category)}</span>
    </span>
  )
}

/** The gallery card, a real link. Desktop: cover and caption in one bordered box; lift and zoom on hover; a sans title
 * with two lines always reserved, so the year / position row lines up across a row. Phones (three across): the cover
 * in its own frame and one title line under it, no year row. Games use the same portrait card,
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
      className="gallery-card group block min-w-0 text-inherit no-underline md:overflow-hidden md:rounded-md md:border md:border-border md:bg-background"
    >
      <div className="gallery-card-cover relative aspect-[2/3] overflow-hidden bg-surface max-md:rounded-md max-md:border max-md:border-border">
        <CoverImage
          src={item.coverUrl}
          alt={item.title}
          category={item.category}
          className="gallery-card-zoom transition-[transform,filter] duration-slow ease-out group-hover:brightness-110"
        />
        {!filtered && <StatusTag status={item.status} category={item.category} />}
        {item.rating !== null && item.rating > 0 && <RatingChip rating={item.rating} />}
      </div>
      <div className="pt-1 md:px-2.5 md:pt-2 md:pb-2.5">
        <p className="t-body truncate md:line-clamp-2 md:min-h-[2lh] md:whitespace-normal">{item.title}</p>
        <p className="t-value mt-1 flex justify-between gap-2 text-muted-foreground max-md:hidden">
          {year}
          <span className="truncate">{item.position ?? ''}</span>
        </p>
      </div>
    </Link>
  )
}

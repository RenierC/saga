import { useState } from 'react'
import { ImageIcon } from 'lucide-react'
import { categoryOf, type Category } from '@/lib/categories'
import { cn } from '@/lib/utils'

/** A cover from a URL. With none, or when it fails to load, the one placeholder: the title in the serif on a raised
 * tile, like a book spine. `compact` (small thumbnails) keeps only the icon. Fills its (positioned) parent. */
export function CoverImage({
  src,
  alt,
  title = alt,
  category,
  className,
  compact = false,
}: {
  src: string | null
  alt: string
  title?: string
  category: Category
  className?: string
  compact?: boolean
}) {
  const [failed, setFailed] = useState<string | null>(null)
  if (!src || failed === src) return <CoverPlaceholder title={title} compact={compact} />
  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(src)}
      className={cn(
        'absolute inset-0 size-full',
        categoryOf(category).coverFit === 'contain' ? 'object-contain' : 'object-cover',
        className,
      )}
    />
  )
}

function CoverPlaceholder({ title, compact = false }: { title: string; compact?: boolean }) {
  return (
    <div
      role="img"
      aria-label={title ? `${title}, no cover` : 'No cover'}
      className="absolute inset-0 flex flex-col justify-between overflow-hidden bg-surface-raised p-[8%] text-muted-foreground"
    >
      {compact ? (
        <ImageIcon aria-hidden="true" size={16} className="m-auto" />
      ) : (
        <>
          <p className="t-caption line-clamp-5 break-words text-foreground">{title}</p>
          <span className="t-micro flex items-center gap-1">
            <ImageIcon aria-hidden="true" size={12} />
            No cover
          </span>
        </>
      )}
    </div>
  )
}

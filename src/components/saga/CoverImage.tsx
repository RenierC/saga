import { useState } from 'react'
import { categoryOf, type CategoryKey } from '@/lib/categories'
import { cn } from '@/lib/utils'

/** A cover from a URL, or the category's icon when there is none or it fails to load. Fills its (positioned) parent. */
export function CoverImage({
  src,
  alt,
  category,
  className,
  iconSize = 28,
}: {
  src: string | null
  alt: string
  category: CategoryKey
  className?: string
  iconSize?: number
}) {
  const [failed, setFailed] = useState<string | null>(null)
  const { icon: Icon, label } = categoryOf(category)
  if (!src || failed === src) {
    return (
      <div
        role="img"
        aria-label={`${label} cover unavailable`}
        className="absolute inset-0 flex items-center justify-center text-muted-foreground"
      >
        <Icon aria-hidden="true" size={iconSize} />
      </div>
    )
  }
  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(src)}
      className={cn('absolute inset-0 size-full', category === 'games' ? 'object-contain' : 'object-cover', className)}
    />
  )
}

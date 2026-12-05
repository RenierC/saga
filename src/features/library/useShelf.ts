import { useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery } from 'convex/react'
import { api } from '@convex/_generated/api'
import { CATEGORIES, type Shelf } from '@/lib/categories'
import { useCategoryPreferences } from '@/lib/categoryPreferences'
import { parseGalleryParams } from '@/lib/galleryParams'

/** What the shelf is showing, read from the URL, as the arguments the browse queries take. The header and the grid
 * both call it; Convex shares the identical subscriptions. */
export function useShelf(shelf: Shelf) {
  const [search] = useSearchParams()
  const { isVisible } = useCategoryPreferences()
  const params = parseGalleryParams(search, shelf)
  const hidden = CATEGORIES.map((c) => c.key).filter((key) => !isVisible(key))
  const key = hidden.join()
  const { status, genre, again } = params
  const args = useMemo(
    () => ({
      category: shelf === 'all' ? undefined : shelf,
      exclude: shelf === 'all' && key ? hidden : undefined,
      status,
      genre,
      again: again || undefined,
    }),
    // `hidden` is derived from `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [shelf, key, status, genre, again],
  )
  return { params, args }
}

/** Counts per status, the genres on offer and the number of titles under the current filters. */
export function useFacets(shelf: Shelf) {
  const { args } = useShelf(shelf)
  return useQuery(api.items.browseFacets, args)
}

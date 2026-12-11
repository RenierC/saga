import { categoryFacts } from '@convex/shared/categories'
import type { Shelf } from './categories'
import { isStatus, type Status } from './status'

export const SORT_LABEL = { added: 'Recently added', rating: 'Rating', title: 'Title', year: 'Year' } as const
export type Sort = keyof typeof SORT_LABEL

/** The revisit filter's words, per shelf. */
export const revisitLabel = (shelf: Shelf) =>
  shelf === 'all' ? 'Would revisit' : `Would ${categoryFacts(shelf).words.verb} again`

/** Only the sorts that mean something: nothing queued is rated, a finished shelf is browsed by rating, and the
 * All shelf has one index (when things were added). */
export function sortsFor(shelf: Shelf, status: Status | undefined): [Sort, ...Sort[]] {
  if (shelf === 'all') return ['added']
  if (status === 'queued') return ['added', 'title', 'year']
  if (status === 'completed') return ['rating', 'added', 'title', 'year']
  return ['added', 'rating', 'title', 'year']
}

export type ShelfParams = {
  status: Status | undefined
  sort: Sort
  genre: string | undefined
  /** Only items to revisit (Completed only). */
  revisit: boolean
}

/** The shelf's view lives in the URL: `?status=`, `?sort=`, `?genre=`, `?revisit=1` (links from
 * before the rename say `?again=1`, still read). Anything absent or not offered
 * on this shelf and status falls back to its default. */
export function parseShelfParams(search: string | URLSearchParams, shelf: Shelf): ShelfParams {
  const params = typeof search === 'string' ? new URLSearchParams(search) : search
  const rawStatus = params.get('status')
  const status = isStatus(rawStatus) ? rawStatus : undefined
  const offered = sortsFor(shelf, status)
  const rawSort = params.get('sort') as Sort | null
  return {
    status,
    sort: rawSort && offered.includes(rawSort) ? rawSort : offered[0],
    genre: params.get('genre') || undefined,
    revisit: status === 'completed' && (params.get('revisit') === '1' || params.get('again') === '1'),
  }
}

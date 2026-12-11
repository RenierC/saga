// The one way to search providers, for the palette's Add and the item page's "Find on a provider".
import { useEffect, useState } from 'react'
import { useAction } from 'convex/react'
import { ConvexError } from 'convex/values'
import { api } from '@convex/_generated/api'
import type { Id } from '@convex/_generated/dataModel'
import { sourceKey } from '@convex/shared/sources'
import type { ResultItem } from '@/components/saga/ResultRow'
import { PROVIDER_LABELS, type Category } from './categories'
import type { Status } from './status'

/** A provider search result, kept whole so adding or linking sends exactly what was picked. */
export type ProviderHit = {
  category: Category
  provider: string
  id: string
  title: string
  year: number | null
  coverUrl: string | null
  url: string | null
  author?: string
  totalEpisodes?: number
  totalPages?: number
}

export const hitKey = (hit: Pick<ProviderHit, 'category' | 'provider' | 'id'>) => sourceKey(hit.category, hit)

/** Where each category's provider search looks, as the UI says it. */
export const SOURCE_NAMES: Record<Category, string> = {
  movies: 'IMDb',
  series: 'TVmaze',
  anime: 'Kitsu',
  books: 'Open Library',
  games: 'Wikidata or Steam',
}

/** What a failed provider call says: rate limits read as busy, anything else as plain "couldn't search". */
export function searchFailure(category: Category, error: string | undefined) {
  const source = SOURCE_NAMES[category]
  return /429|rate.?limit|busy|too many/i.test(error ?? '')
    ? `${source} is busy. Try again in a few seconds.`
    : `Couldn’t search ${source}. Try again.`
}

/** Convex wraps a ConvexError's message in server details; the provider's own sentence is in `data`. */
export function providerError(cause: unknown) {
  return cause instanceof ConvexError && typeof cause.data === 'string' ? new Error(cause.data) : cause
}

export function useProviderSearch() {
  const search = useAction(api.providers.index.search)
  return async (category: Category, text: string): Promise<ProviderHit[]> => {
    try {
      return (await search({ category, text })).map((hit) => ({ ...hit, category }))
    } catch (cause) {
      throw providerError(cause)
    }
  }
}

export type ProviderResults = {
  status: 'idle' | 'searching' | 'done' | 'failed'
  hits: ProviderHit[]
  error?: string
}

/** Searches as you type: two characters or more, debounced; a newer text or category discards older results.
 * `search` comes from `useProviderSearch` (passed in so tests can replace it). Bump `retry` to search again. */
export function useProviderResults(
  search: ReturnType<typeof useProviderSearch>,
  category: Category,
  text: string,
  { enabled = true, retry = 0 }: { enabled?: boolean; retry?: number } = {},
): ProviderResults {
  const [results, setResults] = useState<ProviderResults>({ status: 'idle', hits: [] })
  useEffect(() => {
    if (!enabled || text.length < 2) {
      setResults({ status: 'idle', hits: [] })
      return
    }
    let current = true
    setResults({ status: 'searching', hits: [] })
    const timer = setTimeout(() => {
      search(category, text)
        .then((hits) => {
          if (current) setResults({ status: 'done', hits })
        })
        .catch((cause: unknown) => {
          if (current)
            setResults({ status: 'failed', hits: [], error: cause instanceof Error ? cause.message : undefined })
        })
    }, 200)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [enabled, text, category, retry]) // eslint-disable-line react-hooks/exhaustive-deps
  return results
}

/** A provider hit as a result row; `match` is the library item it already is. */
export function providerRow(
  hit: ProviderHit,
  match?: { itemId: Id<'items'>; status: Status; rating: number | null },
): ResultItem {
  return {
    key: hitKey(hit),
    category: hit.category,
    title: hit.title,
    year: hit.year,
    coverUrl: hit.coverUrl,
    // The author tells real books from study guides and summaries with the same title.
    subtitle: [hit.author, PROVIDER_LABELS[hit.provider] ?? hit.provider].filter(Boolean).join(' · '),
    ...match,
  }
}

/** A title as comparable text: case, accents, punctuation and a leading "The" don't count. */
const plain = (title: string) =>
  title
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/^the /, '')

/** The one result that is plainly this item: same title, and the same year when the item has one. Two such
 * results (remakes, ports) or none is `null`: the person chooses. */
export function exactMatch(hits: ProviderHit[], item: { title: string; year: number | null }): ProviderHit | null {
  const title = plain(item.title)
  const same = hits.filter((hit) => plain(hit.title) === title && (item.year === null || hit.year === item.year))
  const [only, ...others] = same
  return only && !others.length ? only : null
}

import { useAction, useMutation, useQuery } from 'convex/react'
import { ConvexError } from 'convex/values'
import { api } from '@convex/_generated/api'
import { CATEGORIES, PROVIDER_LABELS, type CategoryKey } from '@/lib/categories'
import type { Status } from '@/lib/status'

/** One line in the palette: a library item (Search) or a provider result (Add). */
export type PaletteRow = {
  key: string
  category: CategoryKey
  title: string
  year: number | null
  coverUrl: string | null
  subtitle?: string
  status?: Status
  rating?: number | null
  itemId?: string
}
/** A provider search result, kept whole so adding sends exactly what was picked. */
export type ProviderHit = {
  category: CategoryKey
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
export type ManualDraft = {
  category: CategoryKey
  title: string
  year: number | null
  status: Status
  note: string
  coverUrl: string | null
}

export const hitKey = (hit: Pick<ProviderHit, 'category' | 'provider' | 'id'>) =>
  `${hit.category}:${hit.provider}:${hit.id}`

/** Library items matching `text` in `categories`; a blank search gives the ten most recently added. */
export function useLibrarySearch(text: string, categories: CategoryKey[], enabled = true): PaletteRow[] | undefined {
  const rows = useQuery(api.runtime.paletteLibrary, enabled ? { text, categories } : 'skip')
  return rows?.map((row) => ({
    key: row.id,
    itemId: row.id,
    category: row.category,
    title: row.title,
    year: row.year,
    coverUrl: row.coverImage,
    status: row.status,
    rating: row.rating,
  }))
}

/** The library item each provider hit was already added as, keyed by `hitKey`. */
export function useLibraryMatches(
  hits: ProviderHit[],
): Map<string, { itemId: string; status: Status; rating: number | null }> {
  // One lookup per category: a fixed list, so the hook order never changes.
  const perCategory = CATEGORIES.map(
    ({ key }) =>
      [
        key,
        // eslint-disable-next-line react-hooks/rules-of-hooks
        useQuery(api.items.bySource, {
          category: key,
          sources: hits.filter((hit) => hit.category === key).map(({ provider, id }) => ({ provider, id })),
        }),
      ] as const,
  )
  const matches = new Map<string, { itemId: string; status: Status; rating: number | null }>()
  for (const [category, rows] of perCategory)
    for (const row of rows ?? [])
      matches.set(hitKey({ category, provider: row.provider, id: row.id }), {
        itemId: row.itemId,
        status: row.status,
        rating: row.rating,
      })
  return matches
}

export function useProviderSearch() {
  const search = useAction(api.providers.index.search)
  return async (category: CategoryKey, text: string): Promise<ProviderHit[]> => {
    try {
      return (await search({ category, text })).map((hit) => ({ ...hit, category }))
    } catch (cause) {
      // Convex wraps a ConvexError's message in server details; the provider's own sentence is in `data`.
      throw cause instanceof ConvexError && typeof cause.data === 'string' ? new Error(cause.data) : cause
    }
  }
}

/** Adds a provider hit (an existing item with the same source is returned instead) or a manual entry; resolves to the item id.
 * A provider hit goes to the queue unless another status is given. */
export function useAddItem() {
  const create = useMutation(api.items.create)
  return {
    fromProvider: async (hit: ProviderHit, status?: Status) => {
      const { category, provider, id, title, year, coverUrl, url } = hit
      const details =
        category === 'books' && (hit.author || hit.totalPages)
          ? ({
              category,
              ...(hit.author ? { author: hit.author } : {}),
              ...(hit.totalPages ? { totalPages: hit.totalPages } : {}),
            } as const)
          : category === 'anime' && hit.totalEpisodes
            ? ({ category, totalEpisodes: hit.totalEpisodes } as const)
            : undefined
      return String(
        (
          await create({
            category,
            title,
            year,
            ...(status ? { status } : {}),
            source: { provider, id, ...(url ? { url } : {}) },
            ...(coverUrl ? { coverUrl } : {}),
            ...(details ? { details } : {}),
          })
        ).id,
      )
    },
    manual: async (draft: ManualDraft) =>
      String(
        (
          await create({
            category: draft.category,
            title: draft.title,
            year: draft.year,
            status: draft.status,
            note: draft.note,
            ...(draft.coverUrl ? { coverUrl: draft.coverUrl } : {}),
          })
        ).id,
      ),
  }
}

export function providerRow(
  hit: ProviderHit,
  match?: { itemId: string; status: Status; rating: number | null },
): PaletteRow {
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

/** Where each category's Add search looks, as the palette says it. */
export const SOURCE_NAMES: Record<CategoryKey, string> = {
  movies: 'IMDb',
  series: 'TVmaze',
  anime: 'Kitsu',
  books: 'Open Library',
  games: 'Wikidata or Steam',
}

/** What a failed provider search says: rate limits read as busy, anything else as plain "couldn't search". */
export function searchFailure(category: CategoryKey, error: string | undefined) {
  const source = SOURCE_NAMES[category]
  return /429|rate.?limit|busy|too many/i.test(error ?? '')
    ? `${source} is busy. Try again in a few seconds.`
    : `Couldn’t search ${source}. Try again.`
}

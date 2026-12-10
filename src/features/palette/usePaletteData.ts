import { useMutation, useQuery } from 'convex/react'
import { api } from '@convex/_generated/api'
import type { Id } from '@convex/_generated/dataModel'
import type { ResultItem } from '@/components/saga/ResultRow'
import { CATEGORIES, type Category } from '@/lib/categories'
import { hitKey, type ProviderHit } from '@/lib/providerSearch'
import type { Status } from '@/lib/status'

export type ManualDraft = {
  category: Category
  title: string
  year: number | null
  status: Status
  note: string
  coverUrl: string | null
}

/** Library items matching `text` in `categories`; a blank search gives the ten most recently added. */
export function useLibrarySearch(text: string, categories: Category[], enabled = true): ResultItem[] | undefined {
  const rows = useQuery(api.library.search, enabled ? { text, categories } : 'skip')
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
): Map<string, { itemId: Id<'items'>; status: Status; rating: number | null }> {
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
  const matches = new Map<string, { itemId: Id<'items'>; status: Status; rating: number | null }>()
  for (const [category, rows] of perCategory)
    for (const row of rows ?? [])
      matches.set(hitKey({ category, provider: row.provider, id: row.id }), {
        itemId: row.itemId,
        status: row.status,
        rating: row.rating,
      })
  return matches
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

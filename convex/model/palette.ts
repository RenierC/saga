// The palette's library side: finding an item by title (ranked across categories) and which provider results are
// already in the library. Reads only.
import type { QueryCtx } from '../_generated/server'
import { CATEGORIES } from '../shared/categories'
import { sourceKey } from '../shared/sources'
import { coverUrl } from './covers'
import type { Item } from './items'

/** Which of these provider results are already items, with their status and rating. */
export async function bySource(
  ctx: QueryCtx,
  { category, sources }: { category: Item['category']; sources: { provider: string; id: string }[] },
) {
  if (sources.length > 50) throw new Error('Too many sources')
  const found = await Promise.all(
    sources.map(async (source) => {
      const key = sourceKey(category, source)
      const item = await ctx.db
        .query('items')
        .withIndex('by_source', (q) => q.eq('sourceKey', key))
        .first()
      return item ? { ...source, itemId: item._id, status: item.status, rating: item.rating } : null
    }),
  )
  return found.filter((match) => match !== null)
}

// Words that never make a match on their own ("call of duty" must not find every title with "of").
const STOP_WORDS = new Set(['a', 'an', 'and', 'at', 'for', 'in', 'is', 'of', 'on', 'or', 'the', 'to'])
const words = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []

/** Lower is better: 0 exact title, 1 title starts with the search, 2 every word is in the title, 3+ some are; null is no match. */
function matchRank(title: string, term: string): number | null {
  const wanted = words(term)
  if (wanted.length === 0) return null
  const own = words(title)
  const [ownText, wantedText] = [own.join(' '), wanted.join(' ')]
  if (ownText === wantedText) return 0
  if (ownText.startsWith(wantedText)) return 1
  const keys = wanted.filter((word) => !STOP_WORDS.has(word))
  if (keys.length === 0) return null
  // The last word is still being typed, so it may be a prefix.
  const last = wanted[wanted.length - 1]
  const hit = (word: string) =>
    own.some((candidate) => (word === last ? candidate.startsWith(word) : candidate === word))
  const found = keys.filter(hit).length
  if (found === 0) return null
  return found === keys.length ? 2 : 3 + (keys.length - found)
}

/** Library items for the palette. A search ranks across the categories (best match first, then the search
 * index's own relevance); a blank one gives the ten most recently added. */
export async function searchLibrary(ctx: QueryCtx, text: string, categories: Item['category'][]) {
  const term = text.trim()
  if (term.length > 120 || new Set(categories).size !== categories.length) throw new Error('Invalid palette search')
  const selected: Item['category'][] = categories.length ? categories : [...CATEGORIES]
  const found = (
    await Promise.all(
      selected.map((name) =>
        term
          ? ctx.db
              .query('items')
              .withSearchIndex('search', (q) => q.search('searchText', term).eq('category', name))
              .take(50)
          : ctx.db
              .query('items')
              .withIndex('by_category_added', (q) => q.eq('category', name))
              .order('desc')
              .take(10),
      ),
    )
  ).flat()
  const ranked = term
    ? found
        .map((item, order) => ({ item, order, rank: matchRank(item.searchText, term) }))
        .flatMap((entry) => (entry.rank === null ? [] : [{ ...entry, rank: entry.rank }]))
        .sort((a, b) => a.rank - b.rank || a.order - b.order)
        .map((entry) => entry.item)
    : found.sort((a, b) => b.addedAt - a.addedAt || String(a._id).localeCompare(String(b._id))).slice(0, 10)
  return Promise.all(
    ranked.map(async (item) => ({
      id: item._id,
      category: item.category,
      title: item.title,
      created: item.addedAt,
      year: item.year,
      status: item.status,
      rating: item.rating,
      coverImage: await coverUrl(ctx, item.cover),
    })),
  )
}

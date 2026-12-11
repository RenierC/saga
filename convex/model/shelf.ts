// The shelf: one category's items, or all of them, filtered by status, genre and revisit and read in index order,
// with the counts its controls show, the cards it renders, the sidebar's per-category count and the platforms
// played on. Reads only.
import { v, type Infer, type ObjectType } from 'convex/values'
import type { PaginationOptions } from 'convex/server'
import type { QueryCtx } from '../_generated/server'
import { CATEGORIES, category, categoryFacts } from '../shared/categories'
import { status, type Status } from '../shared/status'
import * as valid from '../shared/validators'
import { coverUrl } from './covers'
import { positionLabel } from './episodes'
import type { Item } from './items'

export const browseSort = v.union(v.literal('added'), v.literal('title'), v.literal('rating'), v.literal('year'))
/** Which shelf: one category (absent = the All shelf) in one status, read by an index. */
export const shelfArgs = {
  category: v.optional(category),
  /** Categories left out of All (the ones hidden in Settings). */
  exclude: v.optional(v.array(category)),
  status: v.optional(status),
}
/** The filters read after the index: one genre, and only items marked as ones to revisit. */
export const filterArgs = { genre: v.optional(v.string()), revisit: v.optional(v.boolean()) }
type Shelf = ObjectType<typeof shelfArgs>
type Filters = ObjectType<typeof filterArgs>
type BrowseArgs = Shelf & Filters & { sort?: Infer<typeof browseSort>; paginationOpts: PaginationOptions }

/** What stays on the shelf once it is read: not in a hidden category, and matching the genre and revisit filters. */
function onShelf(item: Item, { exclude = [], genre, revisit }: Pick<Shelf, 'exclude'> & Filters) {
  return (
    !exclude.includes(item.category) && (!genre || item.genres.includes(genre)) && (!revisit || item.revisit === true)
  )
}

/** The shelf's rows in one index order. A category shelf uses the per-category indexes; All has only `addedAt`. */
function shelfRows(
  ctx: QueryCtx,
  { category, status, sort = 'added' }: Pick<Shelf, 'category' | 'status'> & { sort?: string },
) {
  const table = ctx.db.query('items')
  if (!category) {
    const rows = status
      ? table.withIndex('by_status_added', (q) => q.eq('status', status))
      : table.withIndex('by_added')
    return rows.order('desc')
  }
  const order = sort === 'title' ? 'asc' : 'desc'
  switch (sort) {
    case 'title':
      return status
        ? table
            .withIndex('by_category_status_title', (q) => q.eq('category', category).eq('status', status))
            .order(order)
        : table.withIndex('by_category_title', (q) => q.eq('category', category)).order(order)
    case 'rating':
      return status
        ? table
            .withIndex('by_category_status_rating', (q) => q.eq('category', category).eq('status', status))
            .order(order)
        : table.withIndex('by_category_rating', (q) => q.eq('category', category)).order(order)
    case 'year':
      return status
        ? table
            .withIndex('by_category_status_year', (q) => q.eq('category', category).eq('status', status))
            .order(order)
        : table.withIndex('by_category_year', (q) => q.eq('category', category)).order(order)
    default:
      return status
        ? table
            .withIndex('by_category_status_added', (q) => q.eq('category', category).eq('status', status))
            .order(order)
        : table.withIndex('by_category_added', (q) => q.eq('category', category)).order(order)
  }
}

/** One shelf of cards, a bounded page at a time. Hidden categories, genre and revisit are filtered after the page is
 * read, so a page can come back short; the client keeps loading until the shelf is exhausted. */
export async function browse(ctx: QueryCtx, { genre, revisit, paginationOpts, ...shelf }: BrowseArgs) {
  valid.pageSize(paginationOpts.numItems)
  const page = await shelfRows(ctx, shelf).paginate(paginationOpts)
  const kept = page.page.filter((item) => onShelf(item, { exclude: shelf.exclude, genre, revisit }))
  return { ...page, page: await Promise.all(kept.map((item) => toCard(ctx, item))) }
}

const FACET_ROWS = 1000

/** What the browse controls need to know about a shelf: item counts per status, and for the chosen status the
 * genres with their counts and how many items have a genre at all. Reads at most FACET_ROWS items. */
export async function browseFacets(ctx: QueryCtx, { genre, revisit, ...shelf }: Shelf & Filters) {
  const everything = (await shelfRows(ctx, { ...shelf, status: undefined }).take(FACET_ROWS)).filter((item) =>
    onShelf(item, { exclude: shelf.exclude }),
  )
  const byStatus: Partial<Record<Status, number>> = {}
  for (const item of everything) byStatus[item.status] = (byStatus[item.status] ?? 0) + 1
  const inStatus = shelf.status ? everything.filter((item) => item.status === shelf.status) : everything
  const genres = new Map<string, number>()
  for (const item of inStatus) for (const name of item.genres) genres.set(name, (genres.get(name) ?? 0) + 1)
  const matching = inStatus.filter((item) => onShelf(item, { genre, revisit }))
  return {
    total: everything.length,
    byStatus,
    count: matching.length,
    genres: [...genres].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
    withGenres: inStatus.filter((item) => item.genres.length > 0).length,
    inStatus: inStatus.length,
  }
}

/** One bounded page of a category's items, reduced to its size so a count never ships documents. */
export async function countPage(ctx: QueryCtx, category: Item['category'], paginationOpts: PaginationOptions) {
  valid.pageSize(paginationOpts.numItems, 200)
  const page = await ctx.db
    .query('items')
    .withIndex('by_category_added', (q) => q.eq('category', category))
    .paginate(paginationOpts)
  return { ...page, page: [page.page.length] }
}

/** The platforms played on, across the categories whose progress is a play log (games), most-used first, with how
 * many items each. */
export async function platforms(ctx: QueryCtx) {
  const played = CATEGORIES.filter((c) => categoryFacts(c).progress === 'play')
  const rows = await Promise.all(
    played.map((c) =>
      ctx.db
        .query('items')
        .withIndex('by_category_added', (q) => q.eq('category', c))
        .take(2000),
    ),
  )
  const counts = new Map<string, number>()
  for (const item of rows.flat())
    if (item.progress.kind === 'play' && item.progress.playedOn)
      counts.set(item.progress.playedOn, (counts.get(item.progress.playedOn) ?? 0) + 1)
  return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count)
}

/** What a shelf card needs. */
export async function toCard(ctx: QueryCtx, item: Item) {
  return {
    _id: item._id,
    category: item.category,
    title: item.title,
    year: item.year,
    status: item.status,
    rating: item.rating,
    completions: item.completions,
    coverUrl: await coverUrl(ctx, item.cover),
    position: await positionLabel(ctx, item),
  }
}

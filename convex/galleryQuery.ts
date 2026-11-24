import { v } from 'convex/values'
import type { PaginationOptions } from 'convex/server'
import type { QueryCtx } from './_generated/server'

export const galleryStatus = v.optional(v.union(v.literal('watchlist'), v.literal('in_progress'), v.literal('completed'), v.literal('dropped'), v.literal('paused')))
export const gallerySort = v.optional(v.union(v.literal('createdAt'), v.literal('title'), v.literal('rating'), v.literal('year')))
type Status = 'watchlist' | 'in_progress' | 'completed' | 'dropped' | 'paused'
type Category = 'books' | 'anime' | 'movies' | 'series' | 'games'
type Sort = 'createdAt' | 'title' | 'rating' | 'year'

/** Indexed ordering and status membership are applied before cursor pagination. */
export async function galleryPage(ctx: QueryCtx, category: Category, paginationOpts: PaginationOptions, status?: Status, sort: Sort = 'createdAt', year?: number) {
  if (!Number.isSafeInteger(paginationOpts.numItems) || paginationOpts.numItems < 1 || paginationOpts.numItems > 100) throw new Error('Gallery page size must be 1–100')
  if ((sort === 'title' || sort === 'rating') && await ctx.db.query('items').withIndex('by_title_sort_v1', q => q.eq('titleSortV1', undefined)).first()) throw new Error('Title ordering is being prepared. Please retry.')
  if (sort === 'rating' && await ctx.db.query('items').withIndex('by_rating_sort_v1', q => q.eq('ratingSortV1', undefined)).first()) throw new Error('Rating ordering is being prepared. Please retry.')
  const items = ctx.db.query('items')
  if (year !== undefined) {
    const query = status
      ? sort === 'title' ? items.withIndex('by_category_status_year_title', q => q.eq('category', category).eq('status', status).eq('details.year', year)).order('asc')
        : sort === 'rating' ? items.withIndex('by_category_status_year_rating_v1', q => q.eq('category', category).eq('status', status).eq('details.year', year)).order('desc')
          : items.withIndex('by_category_status_year', q => q.eq('category', category).eq('status', status).eq('details.year', year)).order('desc')
      : sort === 'title' ? items.withIndex('by_category_year_title', q => q.eq('category', category).eq('details.year', year)).order('asc')
        : sort === 'rating' ? items.withIndex('by_category_year_rating_v1', q => q.eq('category', category).eq('details.year', year)).order('desc')
          : items.withIndex('by_category_year', q => q.eq('category', category).eq('details.year', year)).order('desc')
    return query.paginate(paginationOpts)
  }
  const query = status
    ? sort === 'title' ? items.withIndex('by_category_status_title_sort_v1', q => q.eq('category', category).eq('status', status)).order('asc')
      : sort === 'rating' ? items.withIndex('by_category_status_rating_v1', q => q.eq('category', category).eq('status', status)).order('desc')
        : sort === 'year' ? items.withIndex('by_category_status_year', q => q.eq('category', category).eq('status', status)).order('desc')
          : items.withIndex('by_category_status', q => q.eq('category', category).eq('status', status)).order('desc')
    : sort === 'title' ? items.withIndex('by_category_title_sort_v1', q => q.eq('category', category)).order('asc')
      : sort === 'rating' ? items.withIndex('by_category_rating_v1', q => q.eq('category', category)).order('desc')
        : sort === 'year' ? items.withIndex('by_category_year', q => q.eq('category', category)).order('desc')
          : items.withIndex('by_category', q => q.eq('category', category)).order('desc')
  return query.paginate(paginationOpts)
}

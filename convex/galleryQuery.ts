import { v } from 'convex/values'
import type { PaginationOptions } from 'convex/server'
import type { QueryCtx } from './_generated/server'
import { status, type Status } from './shared/status'
import { pageSize } from './model/validators'

// Old-shape galleries (books, games, series, anime) until session 3 moves them to items.gallery.
export const galleryStatus = v.optional(status)
export const gallerySort = v.optional(v.union(v.literal('createdAt'), v.literal('title'), v.literal('rating'), v.literal('year')))
type Category = 'books' | 'anime' | 'series' | 'games'
type Sort = 'createdAt' | 'title' | 'rating' | 'year'

/** Indexed ordering and status membership are applied before cursor pagination. */
export async function galleryPage(ctx: QueryCtx, category: Category, paginationOpts: PaginationOptions, status?: Status, sort: Sort = 'createdAt') {
  pageSize(paginationOpts.numItems)
  const items = ctx.db.query('items')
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

import { v } from 'convex/values'
import { query } from './_generated/server'
import { paginationOptsValidator } from 'convex/server'
import { category, CATEGORIES } from './shared/categories'
import { coverUrl } from './model/covers'

// Each subscription reads one bounded index page and returns only its size.
export const categoryCountPage = query({
  args: { category, paginationOpts: paginationOptsValidator },
  handler: async (ctx, { category, paginationOpts }) => {
    if (paginationOpts.numItems < 1 || paginationOpts.numItems > 200) throw new Error('Page size must be 1–200')
    const page = await ctx.db
      .query('items')
      .withIndex('by_category_added', (q) => q.eq('category', category))
      .paginate(paginationOpts)
    return { ...page, page: [page.page.length] }
  },
})

export const categoryHasItems = query({
  args: { category },
  handler: async (ctx, { category }) =>
    Boolean(
      await ctx.db
        .query('items')
        .withIndex('by_category_added', (q) => q.eq('category', category))
        .first(),
    ),
})

// Each category is searched before the merged result is limited, so the empty-search
// "recent" view does not depend on any one category's page.
export const paletteLibrary = query({
  args: { text: v.string(), categories: v.array(category) },
  handler: async (ctx, { text, categories }) => {
    const term = text.trim()
    if (term.length > 120 || new Set(categories).size !== categories.length) throw new Error('Invalid palette search')
    const selected = categories.length ? categories : CATEGORIES
    const groups = await Promise.all(
      selected.map(async (name) => {
        const rows = term
          ? await ctx.db
              .query('items')
              .withSearchIndex('search', (q) => q.search('searchText', term).eq('category', name))
              .take(50)
          : await ctx.db
              .query('items')
              .withIndex('by_category_added', (q) => q.eq('category', name))
              .order('desc')
              .take(10)
        return Promise.all(
          rows.map(async (item) => ({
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
      }),
    )
    const results = groups.flat()
    return term
      ? results
      : results.sort((a, b) => b.created - a.created || String(a.id).localeCompare(String(b.id))).slice(0, 10)
  },
})

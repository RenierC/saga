// Whole-library reads for the shell and the palette.
import { query } from './_generated/server'
import { paginationOptsValidator } from 'convex/server'
import { v } from 'convex/values'
import { category } from './shared/categories'
import * as items from './model/items'

/** The sidebar counts each category by paging through it, one bounded page per subscription. */
export const categoryCountPage = query({
  args: { category, paginationOpts: paginationOptsValidator },
  handler: async (ctx, { category, paginationOpts }) => {
    if (paginationOpts.numItems < 1 || paginationOpts.numItems > 200) throw new Error('Page size must be 1–200')
    return items.countPage(ctx, category, paginationOpts)
  },
})

/** What the palette's Search lists, best match first. */
export const search = query({
  args: { text: v.string(), categories: v.array(category) },
  handler: (ctx, { text, categories }) => items.searchLibrary(ctx, text, categories),
})

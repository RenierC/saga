// Whole-library reads for the shell and the palette.
import { query } from './_generated/server'
import { paginationOptsValidator } from 'convex/server'
import { v } from 'convex/values'
import { category } from './shared/categories'
import * as palette from './model/palette'
import * as shelf from './model/shelf'

/** The sidebar counts each category by paging through it, one bounded page per subscription. */
export const categoryCountPage = query({
  args: { category, paginationOpts: paginationOptsValidator },
  handler: async (ctx, { category, paginationOpts }) => {
    return shelf.countPage(ctx, category, paginationOpts)
  },
})

/** What the palette's Search lists, best match first. */
export const search = query({
  args: { text: v.string(), categories: v.array(category) },
  handler: (ctx, { text, categories }) => palette.searchLibrary(ctx, text, categories),
})

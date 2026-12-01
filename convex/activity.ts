import { paginationOptsValidator } from 'convex/server'
import { v } from 'convex/values'
import { query } from './_generated/server'
import { category } from './shared/categories'
import * as activity from './model/activity'
import * as events from './model/events'

/** One item's events, newest first. */
export const history = query({
  args: { itemId: v.id('items'), paginationOpts: paginationOptsValidator },
  handler: (ctx, args) => events.history(ctx, args),
})

// A period is [from, to) in epoch milliseconds, chosen by the client; leave both out for all time.
const period = { from: v.optional(v.number()), to: v.optional(v.number()) }

/** Totals and per-title records for a period, optionally for one category. */
export const overview = query({
  args: { ...period, category: v.optional(category) },
  handler: (ctx, args) => activity.overview(ctx, args),
})

/** Genre breakdown of the titles with progress or completions in a period. */
export const genres = query({
  args: { ...period, category: v.optional(category) },
  handler: (ctx, args) => activity.genres(ctx, args),
})

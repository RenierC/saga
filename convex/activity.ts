import { paginationOptsValidator } from 'convex/server'
import { v } from 'convex/values'
import { internalMutation, query } from './_generated/server'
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

/** Titles with their events, for one bounded period (a week, a month or a day), optionally for one category.
 * `yearOnly` keeps just the events known only to the year (a year's "month unknown" group). */
export const titles = query({
  args: { ...period, category: v.optional(category), yearOnly: v.optional(v.boolean()) },
  handler: (ctx, args) => activity.titles(ctx, args),
})

/** The rollup for a period: per day, who was touched, episodes watched and finishes. One row a day, so a year is cheap. */
export const days = query({
  args: { ...period, category: v.optional(category) },
  handler: (ctx, args) => activity.daily(ctx, args),
})

/** Genre breakdown of the titles with progress or completions in a period. */
export const genres = query({
  args: { ...period, category: v.optional(category) },
  handler: (ctx, args) => activity.genres(ctx, args),
})

// The one-time fill of the rollup (scripts/backfill-activity-days.ts): a page of events, each item-day recounted.
export const backfillDays = internalMutation({
  args: { cursor: v.union(v.string(), v.null()), numItems: v.number() },
  handler: (ctx, args) => activity.backfill(ctx, args),
})

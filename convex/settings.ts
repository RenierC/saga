import { v } from 'convex/values'
import { mutation, query } from './_generated/server'
import * as valid from './shared/validators'

/** The library's settings. `timeZone` is null until the app has opened once. */
export const get = query({
  args: {},
  handler: async (ctx) => ({ timeZone: (await ctx.db.query('settings').first())?.timeZone ?? null }),
})

/** Stores the time zone that decides which day an event belongs to. Only the first call counts. */
export const captureTimeZone = mutation({
  args: { timeZone: v.string() },
  handler: async (ctx, { timeZone }) => {
    if (await ctx.db.query('settings').first()) return
    if (timeZone.length > 100) valid.fail('Not a time zone')
    // Throws a RangeError for a name that is not a time zone.
    new Intl.DateTimeFormat('en-CA', { timeZone })
    await ctx.db.insert('settings', { timeZone })
  },
})

import { paginationOptsValidator } from 'convex/server'
import { v } from 'convex/values'
import { query } from './_generated/server'
import * as events from './model/events'

/** One item's events, newest first. */
export const history = query({
  args: { itemId: v.id('items'), paginationOpts: paginationOptsValidator },
  handler: (ctx, args) => events.history(ctx, args),
})

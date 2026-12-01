import { v } from 'convex/values'
import { mutation } from './_generated/server'
import * as items from './model/items'

/** One more time through the item ("Log watch"); marks it completed. */
export const logCompletion = mutation({
  args: { id: v.id('items') },
  handler: async (ctx, { id }) => items.finish(ctx, await items.requireItem(ctx, id)),
})

/** Corrects how many times the item was finished. */
export const setCompletions = mutation({
  args: { id: v.id('items'), count: v.number() },
  handler: async (ctx, { id, count }) => items.setCompletions(ctx, await items.requireItem(ctx, id), count),
})

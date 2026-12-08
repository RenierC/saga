import type { Infer } from 'convex/values'
import type { PaginationOptions } from 'convex/server'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import type { Doc, Id } from '../_generated/dataModel'
import type { change } from '../schema'
import * as days from './days'
import * as valid from './validators'

export type Change = Infer<typeof change>

/** The only writer of `events`: the Activity log behind history and the overview. */
export async function record(
  ctx: MutationCtx,
  item: Pick<Doc<'items'>, '_id' | 'category'>,
  change: Change,
  at = Date.now(),
) {
  await ctx.db.insert('events', { itemId: item._id, category: item.category, at, change })
  await days.refresh(ctx, item, at)
}

/** Removes one event (undo, or its item going away) and recounts its day. */
export async function remove(ctx: MutationCtx, event: Doc<'events'>) {
  await ctx.db.delete('events', event._id)
  await days.refresh(ctx, { _id: event.itemId, category: event.category }, event.at)
}

/** The item's newest event, or null. */
export async function latest(ctx: QueryCtx, itemId: Id<'items'>) {
  return ctx.db
    .query('events')
    .withIndex('by_item_at', (q) => q.eq('itemId', itemId))
    .order('desc')
    .first()
}

export async function history(
  ctx: QueryCtx,
  { itemId, paginationOpts }: { itemId: Id<'items'>; paginationOpts: PaginationOptions },
) {
  valid.pageSize(paginationOpts.numItems)
  return ctx.db
    .query('events')
    .withIndex('by_item_at', (q) => q.eq('itemId', itemId))
    .order('desc')
    .paginate(paginationOpts)
}

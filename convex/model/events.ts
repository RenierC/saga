import type { Infer } from 'convex/values'
import type { PaginationOptions } from 'convex/server'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import type { Doc, Id } from '../_generated/dataModel'
import type { change } from '../schema'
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

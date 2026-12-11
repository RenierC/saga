import type { Infer } from 'convex/values'
import type { PaginationOptions } from 'convex/server'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import type { Doc, Id } from '../_generated/dataModel'
import type { change } from '../schema'
import type { When } from '../shared/finishes'
import * as days from './days'
import * as valid from '../shared/validators'

export type Change = Infer<typeof change>

/** The only writer of `events`: the Activity log behind History and Activity. An event happens now, or on a
 * past date (`model/dates.ts`) known to the day, the month or the year. */
export async function record(
  ctx: MutationCtx,
  item: Pick<Doc<'items'>, '_id' | 'category'>,
  change: Change,
  when: number | When = Date.now(),
) {
  const { at, precision } = typeof when === 'number' ? { at: when, precision: undefined } : when
  const event = {
    itemId: item._id,
    category: item.category,
    at,
    ...(precision ? { precision } : {}),
    enteredAt: Date.now(),
    change,
  }
  await ctx.db.insert('events', event)
  await days.refresh(ctx, event)
}

/** Renumbers a change's `count` without moving it (a finish's ordinal). */
export async function recount(ctx: MutationCtx, event: Doc<'events'>, count: number) {
  if (event.change.type === 'completed' && event.change.count !== count)
    await ctx.db.patch('events', event._id, { change: { type: 'completed', count } })
}

/** Removes one event (undo, or its item going away) and recounts its day. */
export async function remove(ctx: MutationCtx, event: Doc<'events'>) {
  await ctx.db.delete('events', event._id)
  await days.refresh(ctx, event)
}

/** The item's newest event, or null. */
export async function latest(ctx: QueryCtx, itemId: Id<'items'>) {
  return ctx.db
    .query('events')
    .withIndex('by_item_at', (q) => q.eq('itemId', itemId))
    .order('desc')
    .first()
}

/** The item's events, oldest first: what its started and finished dates are read from. */
export async function all(ctx: QueryCtx, itemId: Id<'items'>) {
  return ctx.db
    .query('events')
    .withIndex('by_item_at', (q) => q.eq('itemId', itemId))
    .take(ITEM_EVENT_LIMIT)
}

/** One item's events; a long anime runs to a few hundred. */
const ITEM_EVENT_LIMIT = 4000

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

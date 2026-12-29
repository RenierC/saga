// The reads of a viewing (one time through a series or anime). The range math is in shared/episodes.ts.
import type { QueryCtx } from '../_generated/server'
import type { Doc, Id } from '../_generated/dataModel'
import { categoryFacts, isEpisodic } from '../shared/categories'
import { frontier, rangesOf } from '../shared/episodes'

/** The item's latest events, newest first: what Undo looks through. */
export function recentEvents(ctx: QueryCtx, itemId: Id<'items'>) {
  return ctx.db
    .query('events')
    .withIndex('by_item_at', (q) => q.eq('itemId', itemId))
    .order('desc')
    .take(10)
}

/** Whether Undo can reverse this event. */
export const isUndoable = (event: Doc<'events'>) =>
  event.change.type === 'episodes' || event.change.type === 'viewing_started'

/** The newest viewing of an item. */
export async function latest(ctx: QueryCtx, itemId: Id<'items'>) {
  return ctx.db
    .query('viewings')
    .withIndex('by_item_number', (q) => q.eq('itemId', itemId))
    .order('desc')
    .first()
}

/** The position shown on a shelf card, e.g. "S1 · E3", "Ep 3/12" or "p. 40/300". */
export async function positionLabel(ctx: QueryCtx, item: Doc<'items'>) {
  if (item.progress.kind === 'page' && item.progress.page > 0) {
    const total = item.details.category === 'books' ? item.details.totalPages : undefined
    return total ? `p. ${item.progress.page}/${total}` : `p. ${item.progress.page}`
  }
  if (!isEpisodic(item.category)) return null
  const viewing = await latest(ctx, item._id)
  const watched = viewing ? frontier(rangesOf(viewing.marks, viewing.season)) : 0
  if (!viewing || watched === 0) return null
  if (categoryFacts(item.category).seasons) return `S${viewing.season} · E${watched}`
  const total = item.details.category === 'anime' ? item.details.totalEpisodes : undefined
  return total ? `Ep ${watched}/${total}` : `Ep ${watched}`
}

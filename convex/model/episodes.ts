// Episode range math, and the reads of a viewing (one time through a series or anime).
import type { QueryCtx } from '../_generated/server'
import type { Doc, Id } from '../_generated/dataModel'

export type Range = { from: number; to: number }
export type Marks = Doc<'viewings'>['marks']

export const MAX_EPISODE = 10_000
export const MAX_SEASON = 1_000

function toSet(ranges: Range[]) {
  const set = new Set<number>()
  for (const { from, to } of ranges) for (let episode = from; episode <= to; episode++) set.add(episode)
  return set
}

function fromSet(set: Set<number>): Range[] {
  const ranges: Range[] = []
  for (const episode of [...set].sort((a, b) => a - b)) {
    const last = ranges[ranges.length - 1]
    if (last && episode === last.to + 1) last.to = episode
    else ranges.push({ from: episode, to: episode })
  }
  return ranges
}

/** `ranges` with episodes `from..to` marked. */
export function mark(ranges: Range[], from: number, to: number) {
  const set = toSet(ranges)
  for (let episode = from; episode <= to; episode++) set.add(episode)
  return fromSet(set)
}

/** `ranges` with episodes `from..to` unmarked. */
export function unmark(ranges: Range[], from: number, to: number) {
  const set = toSet(ranges)
  for (let episode = from; episode <= to; episode++) set.delete(episode)
  return fromSet(set)
}

/** What changed from `before` to `after`. */
export function diff(before: Range[], after: Range[]) {
  const was = toSet(before)
  const now = toSet(after)
  return {
    added: fromSet(new Set([...now].filter((episode) => !was.has(episode)))),
    removed: fromSet(new Set([...was].filter((episode) => !now.has(episode)))),
  }
}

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

/** The first episode not yet marked. */
export function nextUnmarked(ranges: Range[]) {
  const set = toSet(ranges)
  let episode = 1
  while (set.has(episode)) episode++
  return episode
}

/** The last episode of the unbroken run that starts at episode 1. */
export function frontier(ranges: Range[]) {
  return ranges[0]?.from === 1 ? ranges[0].to : 0
}

export function rangesOf(marks: Marks, season: number): Range[] {
  return marks.find((entry) => entry.season === season)?.ranges ?? []
}

export function withRanges(marks: Marks, season: number, ranges: Range[]): Marks {
  const others = marks.filter((entry) => entry.season !== season)
  return (ranges.length ? [...others, { season, ranges }] : others).sort((a, b) => a.season - b.season)
}

export function isEpisodic(category: Doc<'items'>['category']) {
  return category === 'series' || category === 'anime'
}

/** The newest viewing of an item. */
export async function latest(ctx: QueryCtx, itemId: Id<'items'>) {
  return ctx.db
    .query('viewings')
    .withIndex('by_item_number', (q) => q.eq('itemId', itemId))
    .order('desc')
    .first()
}

/** The position shown on a gallery card, e.g. "S1 · E3", "Ep 3/12" or "p. 40/300". */
export async function positionLabel(ctx: QueryCtx, item: Doc<'items'>) {
  if (item.progress.kind === 'page' && item.progress.page > 0) {
    const total = item.details.category === 'books' ? item.details.totalPages : undefined
    return total ? `p. ${item.progress.page}/${total}` : `p. ${item.progress.page}`
  }
  if (!isEpisodic(item.category)) return null
  const viewing = await latest(ctx, item._id)
  const watched = viewing ? frontier(rangesOf(viewing.marks, viewing.season)) : 0
  if (!viewing || watched === 0) return null
  if (item.details.category === 'anime')
    return item.details.totalEpisodes ? `Ep ${watched}/${item.details.totalEpisodes}` : `Ep ${watched}`
  return `S${viewing.season} · E${watched}`
}

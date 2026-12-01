// The Activity overview: plain reads over `events` for one period. The client passes the
// period (no `Date.now()` in queries), so each result is a live subscription on those rows.
import type { Doc, Id } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'
import type { Category } from '../shared/categories'
import { coverUrl } from './covers'
import type { Change } from './events'

export type Period = { from?: number; to?: number; category?: Category }

/** Most events one overview reads. A period with more is cut at its newest events (`truncated`). */
const EVENT_LIMIT = 3000
const RECORDS_PER_TITLE = 50

type Row = Doc<'events'>

async function load(ctx: QueryCtx, { from = 0, to = Number.MAX_SAFE_INTEGER, category }: Period) {
  const events = category
    ? ctx.db.query('events').withIndex('by_category_at', (q) => q.eq('category', category).gte('at', from).lt('at', to))
    : ctx.db.query('events').withIndex('by_at', (q) => q.gte('at', from).lt('at', to))
  const rows = await events.order('desc').take(EVENT_LIMIT)
  const byItem = new Map<Id<'items'>, Row[]>()
  for (const row of rows) byItem.set(row.itemId, [...(byItem.get(row.itemId) ?? []), row])
  const items = (await Promise.all([...byItem.keys()].map((id) => ctx.db.get('items', id)))).filter(
    (item) => item !== null,
  )
  return { rows, byItem, items, truncated: rows.length === EVENT_LIMIT }
}

async function identity(ctx: QueryCtx, item: Doc<'items'>) {
  return {
    itemId: item._id,
    title: item.title,
    category: item.category,
    coverUrl: await coverUrl(ctx, item.cover),
    rating: item.rating,
  }
}

const rangeSize = (ranges: { from: number; to: number }[]) =>
  ranges.reduce((sum, range) => sum + range.to - range.from + 1, 0)

/** What the user did in the period: counts, then one entry per title with its events newest first. */
export async function overview(ctx: QueryCtx, period: Period) {
  const { rows, byItem, items, truncated } = await load(ctx, period)
  const totals = { episodes: 0, completions: 0, additions: 0, progress: 0 }
  for (const { change } of rows) {
    if (change.type === 'episodes') totals.episodes += rangeSize(change.added)
    else if (change.type === 'completed') totals.completions += 1
    else if (change.type === 'added') totals.additions += 1
    else if (change.type === 'progress') totals.progress += 1
  }
  const titles = await Promise.all(
    items.map(async (item) => {
      const events = byItem.get(item._id)!
      return {
        ...(await identity(ctx, item)),
        recordCount: events.length,
        latestAt: events[0]!.at,
        onlyAdded: events.every((event) => event.change.type === 'added'),
        records: events
          .slice(0, RECORDS_PER_TITLE)
          .map((event) => ({ id: event._id, at: event.at, change: event.change as Change })),
      }
    }),
  )
  titles.sort((a, b) => b.latestAt - a.latestAt)
  return {
    totals,
    truncated,
    journal: titles.filter((title) => !title.onlyAdded),
    additions: titles.filter((title) => title.onlyAdded),
  }
}

/** Genres of the titles the user made progress in or finished during the period. */
export async function genres(ctx: QueryCtx, period: Period) {
  const { items, byItem } = await load(ctx, period)
  const eligible = items.filter((item) =>
    byItem
      .get(item._id)!
      .some(
        ({ change }) =>
          (change.type === 'episodes' && change.added.length > 0) ||
          change.type === 'progress' ||
          change.type === 'completed',
      ),
  )
  const groups = new Map<string, Doc<'items'>[]>()
  for (const item of eligible) for (const genre of item.genres) groups.set(genre, [...(groups.get(genre) ?? []), item])
  const result = await Promise.all(
    [...groups].map(async ([genre, members]) => {
      const rated = members.flatMap((item) => (item.rating === null ? [] : [item.rating]))
      return {
        genre,
        titleCount: members.length,
        ratedCount: rated.length,
        unratedCount: members.length - rated.length,
        meanRating: rated.length ? rated.reduce((sum, rating) => sum + rating, 0) / rated.length : null,
        titles: await Promise.all(members.map((item) => identity(ctx, item))),
      }
    }),
  )
  result.sort((a, b) => b.titleCount - a.titleCount || a.genre.localeCompare(b.genre))
  return {
    eligibleTitleCount: eligible.length,
    missingGenreTitleCount: eligible.filter((item) => item.genres.length === 0).length,
    genres: result,
  }
}

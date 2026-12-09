// Activity reads. `days` and `genres` read the per-day rollup (model/days.ts), at most a year's rows per year shown;
// `titles` reads the events of one bounded period, so the client asks it for a week, a month or one day only.
// The client passes the period (no `Date.now()` in queries), so each result is a live subscription on those rows.
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import type { Category } from '../shared/categories'
import { coverUrl } from './covers'
import * as days from './days'
import type { Change } from './events'

export type Period = { from?: number; to?: number; category?: Category }
/** `titles` of a year's events known only to the year (the "2019, month unknown" group). */
type TitlesPeriod = Period & { yearOnly?: boolean }

/** Most events one `titles` read takes; a month is far under it. */
const EVENT_LIMIT = 3000
const RECORDS_PER_TITLE = 50

type Row = Doc<'events'>

/** The events of a period: those known to the day that fall in it, and those known to the month or year whose whole
 * month or year is in it (a week holds none of them). */
async function load(ctx: QueryCtx, period: TitlesPeriod) {
  const { from = 0, to = Number.MAX_SAFE_INTEGER, category, yearOnly } = period
  const events = category
    ? ctx.db.query('events').withIndex('by_category_at', (q) => q.eq('category', category).gte('at', from).lt('at', to))
    : ctx.db.query('events').withIndex('by_at', (q) => q.gte('at', from).lt('at', to))
  const zone = (await days.timeZone(ctx)) ?? 'UTC'
  const fromDay = period.from === undefined ? '0000-01-01' : days.localDay(period.from, zone)
  const toDay = period.to === undefined ? '9999-12-31' : days.localDay(period.to, zone)
  const rows = (await events.order('desc').take(EVENT_LIMIT)).filter((event) =>
    yearOnly
      ? event.precision === 'year'
      : !event.precision || days.within(days.periodKey(event, zone), fromDay, toDay),
  )
  const byItem = new Map<Id<'items'>, Row[]>()
  for (const row of rows) byItem.set(row.itemId, [...(byItem.get(row.itemId) ?? []), row])
  const items = (await Promise.all([...byItem.keys()].map((id) => ctx.db.get('items', id)))).filter(
    (item) => item !== null,
  )
  return { rows, byItem, items }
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

/** One entry per title with its events newest first, for a week, a month or a day. */
export async function titles(ctx: QueryCtx, period: TitlesPeriod) {
  const { byItem, items } = await load(ctx, period)
  const result = await Promise.all(
    items.map(async (item) => {
      const events = byItem.get(item._id)!
      return {
        ...(await identity(ctx, item)),
        recordCount: events.length,
        onlyAdded: events.every((event) => event.change.type === 'added'),
        records: events.slice(0, RECORDS_PER_TITLE).map((event) => ({
          id: event._id,
          at: event.at,
          precision: event.precision,
          change: event.change as Change,
        })),
      }
    }),
  )
  result.sort((a, b) => b.records[0]!.at - a.records[0]!.at)
  return {
    journal: result.filter((title) => !title.onlyAdded),
    additions: result.filter((title) => title.onlyAdded),
  }
}

/** Per day: the titles touched (anything but being added), titles added, episodes watched, and finishes. */
export async function daily(ctx: QueryCtx, { from, to, category }: Period) {
  const rows = await days.between(ctx, from, to)
  return rows.map(({ day, entries }) => {
    const mine = category ? entries.filter((entry) => entry.category === category) : entries
    return {
      day,
      touched: mine.filter((entry) => entry.events > entry.added).map((entry) => entry.itemId),
      added: mine.reduce((sum, entry) => sum + entry.added, 0),
      episodes: mine.reduce((sum, entry) => sum + entry.episodes, 0),
      finished: mine.filter((entry) => entry.finished).length,
    }
  })
}

/** Genres of the titles the user made progress in or finished during the period. */
export async function genres(ctx: QueryCtx, { from, to, category }: Period) {
  const rows = await days.between(ctx, from, to)
  const ids = new Set<Id<'items'>>()
  for (const { entries } of rows)
    for (const entry of entries) if (entry.progress && (!category || entry.category === category)) ids.add(entry.itemId)
  const eligible = (await Promise.all([...ids].map((id) => ctx.db.get('items', id)))).filter((item) => item !== null)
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

/** Most day rows one backfill start clears (about eleven years of days). */
const CLEAR_LIMIT = 4000

/** One page of events: recounts each item-day they fall on. Safe to repeat; needs the stored time zone. */
export async function backfill(ctx: MutationCtx, { cursor, numItems }: { cursor: string | null; numItems: number }) {
  if (!(await days.timeZone(ctx))) throw new Error('Open the app once so it stores this library’s time zone first.')
  // Rows written before the time zone was stored used UTC days; the first page clears them so none are left stale.
  if (cursor === null)
    for (const row of await ctx.db.query('days').take(CLEAR_LIMIT)) await ctx.db.delete('days', row._id)
  const page = await ctx.db.query('events').withIndex('by_at').paginate({ cursor, numItems })
  for (const event of page.page) await days.refresh(ctx, event)
  return { cursor: page.continueCursor, done: page.isDone, events: page.page.length }
}

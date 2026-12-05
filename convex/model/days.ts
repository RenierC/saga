// The Activity rollup (`days`): per local day, what each title did. Recounted from the title's events for that
// day, so recording, undo and delete all call the same `refresh` and nothing has to be incremented or reversed.
import type { Doc } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'

const DAY_MS = 86_400_000
const formats = new Map<string, Intl.DateTimeFormat>()

/** 'YYYY-MM-DD' for a moment in an IANA time zone. */
export function localDay(at: number, timeZone: string) {
  let format = formats.get(timeZone)
  if (!format) {
    format = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
    formats.set(timeZone, format)
  }
  return format.format(at)
}

export async function timeZone(ctx: QueryCtx) {
  return (await ctx.db.query('settings').first())?.timeZone ?? null
}

type Entry = Doc<'days'>['entries'][number]

function tally(item: Pick<Entry, 'itemId' | 'category'>, events: Doc<'events'>[]): Entry | null {
  if (!events.length) return null
  const entry = { ...item, events: events.length, added: 0, episodes: 0, finished: false, progress: false }
  for (const { change } of events) {
    if (change.type === 'added') entry.added += 1
    else if (change.type === 'episodes') {
      const watched = change.added.reduce((sum, range) => sum + range.to - range.from + 1, 0)
      entry.episodes += watched
      if (watched) entry.progress = true
    } else if (change.type === 'progress') entry.progress = true
    else if (change.type === 'completed' || (change.type === 'status' && change.to === 'completed'))
      entry.finished = entry.progress = true
  }
  return entry
}

/** Recounts one title's day (the day of `at`) from its events and writes the day's row. Without a stored time
 * zone it uses UTC, which the backfill corrects once the app has stored one. */
export async function refresh(ctx: MutationCtx, item: Pick<Doc<'items'>, '_id' | 'category'>, at: number) {
  const zone = (await timeZone(ctx)) ?? 'UTC'
  const day = localDay(at, zone)
  // A local day is at most 25 hours long, so a day-and-a-half either side of `at` holds all of it.
  const nearby = await ctx.db
    .query('events')
    .withIndex('by_item_at', (q) =>
      q
        .eq('itemId', item._id)
        .gte('at', at - 1.5 * DAY_MS)
        .lte('at', at + 1.5 * DAY_MS),
    )
    .take(500) // one title's events in three days; far more than anyone logs
  const entry = tally(
    { itemId: item._id, category: item.category },
    nearby.filter((e) => localDay(e.at, zone) === day),
  )
  const row = await ctx.db
    .query('days')
    .withIndex('by_day', (q) => q.eq('day', day))
    .unique()
  const others = (row?.entries ?? []).filter((e) => e.itemId !== item._id)
  const entries = entry ? [...others, entry] : others
  if (row) {
    if (entries.length) await ctx.db.patch('days', row._id, { entries })
    else await ctx.db.delete('days', row._id)
  } else if (entries.length) await ctx.db.insert('days', { day, entries })
}

/** Rollup rows for [from, to) in epoch milliseconds (both optional), oldest day first. */
export async function between(ctx: QueryCtx, from?: number, to?: number) {
  const zone = (await timeZone(ctx)) ?? 'UTC'
  return ctx.db
    .query('days')
    .withIndex('by_day', (q) =>
      from === undefined
        ? to === undefined
          ? q
          : q.lt('day', localDay(to, zone))
        : to === undefined
          ? q.gte('day', localDay(from, zone))
          : q.gte('day', localDay(from, zone)).lt('day', localDay(to, zone)),
    )
    .take(MAX_DAYS)
}

/** One calendar year; All time is a few years of these. */
const MAX_DAYS = 366 * 20

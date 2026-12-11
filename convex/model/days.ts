// The Activity rollup (`days`): per local day, what each title did. Recounted from the title's events for that
// day, so recording, undo and delete all call the same `refresh` and nothing has to be incremented or reversed.
// An event known only to the month or the year counts in a row of its own, keyed '2019-05' or '2019': it adds to
// that period's totals but lands on no day.
import type { Doc } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { milestoneOf } from '../shared/finishes'
import { zoneOr } from '../shared/timeZone'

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

export type Precision = NonNullable<Doc<'events'>['precision']> | 'day'
type Dated = Pick<Doc<'events'>, 'at' | 'precision'>

const LENGTH = { day: 10, month: 7, year: 4 } as const

/** The row an event counts in: its local day, or its month or year when that is all that is known. */
export function periodKey({ at, precision }: Dated, timeZone: string) {
  return localDay(at, timeZone).slice(0, LENGTH[precision ?? 'day'])
}

/** The first day after a period key ('2019' → '2020-01-01', '2019-05' → '2019-06-01', a day → the next day). */
function nextDay(key: string) {
  const [year, month = 1, day] = key.split('-').map(Number) as [number, number?, number?]
  const next = new Date(
    Date.UTC(year + (key.length === 4 ? 1 : 0), month - 1 + (key.length === 7 ? 1 : 0), (day ?? 1) + (day ? 1 : 0)),
  )
  return next.toISOString().slice(0, 10)
}

/** Whether all of a period key's days fall in [fromDay, toDay). */
export function within(key: string, fromDay: string, toDay: string) {
  const first = key.length === 10 ? key : key.length === 7 ? `${key}-01` : `${key}-01-01`
  return first >= fromDay && nextDay(key) <= toDay
}

/** The stored time zone, null until the app has opened once. */
export async function timeZone(ctx: QueryCtx) {
  return (await ctx.db.query('settings').first())?.timeZone ?? null
}

/** The zone the library's days are read in (`shared/timeZone.ts`). */
export async function libraryZone(ctx: QueryCtx) {
  return zoneOr(await timeZone(ctx))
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
    else if (milestoneOf(change) === 'finished') entry.finished = entry.progress = true
  }
  return entry
}

/** Recounts one title's row for the period an event counts in, and writes it. Without a stored time zone it uses
 * UTC, which the backfill corrects once the app has stored one. */
export async function refresh(
  ctx: MutationCtx,
  event: Pick<Doc<'events'>, 'itemId' | 'category' | 'at' | 'precision'>,
) {
  const zone = await libraryZone(ctx)
  const key = periodKey(event, zone)
  // A local day is at most 25 hours long, so a day-and-a-half either side of `at` holds all of it. A month or year
  // event sits at noon on the period's first day (`model/dates.ts`), so its whole period's events are there too.
  const nearby = await ctx.db
    .query('events')
    .withIndex('by_item_at', (q) =>
      q
        .eq('itemId', event.itemId)
        .gte('at', event.at - 1.5 * DAY_MS)
        .lte('at', event.at + 1.5 * DAY_MS),
    )
    .take(500) // one title's events in three days; far more than anyone logs
  const entry = tally(
    { itemId: event.itemId, category: event.category },
    nearby.filter((e) => periodKey(e, zone) === key),
  )
  const row = await ctx.db
    .query('days')
    .withIndex('by_day', (q) => q.eq('day', key))
    .unique()
  const others = (row?.entries ?? []).filter((e) => e.itemId !== event.itemId)
  const entries = entry ? [...others, entry] : others
  if (row) {
    if (entries.length) await ctx.db.patch('days', row._id, { entries })
    else await ctx.db.delete('days', row._id)
  } else if (entries.length) await ctx.db.insert('days', { day: key, entries })
}

/** The month and year keys whose whole period falls in [fromDay, toDay). */
function coveredPeriods(fromDay: string, toDay: string) {
  const keys: string[] = []
  for (let year = Number(fromDay.slice(0, 4)); year <= Number(toDay.slice(0, 4)); year++) {
    for (let month = 1; month <= 12; month++) {
      const key = `${year}-${String(month).padStart(2, '0')}`
      if (within(key, fromDay, toDay)) keys.push(key)
    }
    if (within(String(year), fromDay, toDay)) keys.push(String(year))
  }
  return keys
}

/** Rollup rows for [from, to) in epoch milliseconds (both optional): the days in it, plus the months and years it
 * covers whole. Day rows come oldest first. */
export async function between(ctx: QueryCtx, from?: number, to?: number) {
  const zone = await libraryZone(ctx)
  if (from === undefined && to === undefined) return ctx.db.query('days').withIndex('by_day').take(MAX_ROWS)
  const fromDay = from === undefined ? '0000-01-01' : localDay(from, zone)
  const toDay = to === undefined ? '9999-12-31' : localDay(to, zone)
  const dayRows = (
    await ctx.db
      .query('days')
      .withIndex('by_day', (q) => q.gte('day', fromDay).lt('day', toDay))
      .take(MAX_ROWS)
  ).filter((row) => row.day.length === 10)
  if (from === undefined || to === undefined) return dayRows
  const periodRows = await Promise.all(
    coveredPeriods(fromDay, toDay).map((key) =>
      ctx.db
        .query('days')
        .withIndex('by_day', (q) => q.eq('day', key))
        .unique(),
    ),
  )
  return [...dayRows, ...periodRows.filter((row) => row !== null)]
}

/** Twenty calendar years of days; All time is a few years of these. */
const MAX_ROWS = 366 * 20

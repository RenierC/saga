// Demo mode: the public demo deployment runs with the Convex environment variable SAGA_DEMO=1. There, uploads are
// refused and a nightly cron (`crons.ts`) puts the library back to the seed in `demoSeed.ts`, with every date moved
// so the seed's newest activity lands on the day of the reset. Everywhere else none of this runs.
//
// The reset is the one place that writes every table directly: it wipes the library and loads a stored one.
import type { WithoutSystemFields } from 'convex/server'
import type { Doc, Id, TableNames } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import * as valid from '../shared/validators'
import { pastDate } from './dates'
import * as days from './days'

export function isDemo() {
  // The typed `env` from convex.config.ts is a beta components API; one optional flag doesn't need it.
  // eslint-disable-next-line @convex-dev/no-process-env
  return process.env.SAGA_DEMO === '1'
}

/** Rejects in demo mode: for what the demo turns off (cover uploads). */
export function refuseInDemo(what: string) {
  if (isDemo()) valid.fail(`${what} is turned off in the demo`)
}

type Stored<T extends TableNames> = Omit<WithoutSystemFields<Doc<T>>, 'itemId'>
/** A library as plain data. Rows point at their item by its index in `items`; covers are URLs or nothing. */
export type Seed = {
  items: (Omit<Stored<'items'>, 'cover'> & { cover: { kind: 'url'; url: string } | null })[]
  viewings: (Stored<'viewings'> & { item: number })[]
  events: (Stored<'events'> & { item: number })[]
}

const DAY_MS = 86_400_000
const ROWS = 1000

/** The current library as a seed: what `scripts/demo-seed.ts` writes to `demoSeed.ts`. Uploaded covers fall back to
 * the provider's artwork. Bounded to a demo-sized library. */
export async function snapshot(ctx: QueryCtx): Promise<Seed> {
  const items = await ctx.db.query('items').withIndex('by_added').take(ROWS)
  const index = new Map(items.map((item, i) => [item._id, i]))
  const item = (id: Id<'items'>) => {
    const i = index.get(id)
    if (i === undefined) throw new Error('A row points at a missing item')
    return i
  }
  const strip = <T extends { _id: unknown; _creationTime: number }>({ _id, _creationTime, ...rest }: T) => rest
  return {
    items: items.map((row) => {
      const cover = row.cover?.kind === 'upload' ? null : row.cover
      return {
        ...strip(row),
        cover: cover ?? (row.cover && row.providerCoverUrl ? { kind: 'url', url: row.providerCoverUrl } : null),
      }
    }),
    viewings: (await ctx.db.query('viewings').take(ROWS)).map(({ itemId, ...row }) => ({
      ...strip(row),
      item: item(itemId),
    })),
    events: (
      await ctx.db
        .query('events')
        .withIndex('by_at')
        .take(ROWS * 10)
    ).map(({ itemId, ...row }) => ({
      ...strip(row),
      item: item(itemId),
    })),
  }
}

/** How far a time zone is ahead of UTC at a moment, in ms. */
function offset(at: number, zone: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    })
      .formatToParts(at)
      .map((part) => [part.type, Number(part.value)]),
  ) as Record<'year' | 'month' | 'day' | 'hour' | 'minute' | 'second', number>
  const wall = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second)
  return wall - Math.floor(at / 1000) * 1000
}

/** Moves a moment by whole local days, keeping its wall-clock time across daylight saving changes. */
function shiftDays(at: number, by: number, zone: string) {
  const moved = at + by * DAY_MS
  return moved + offset(at, zone) - offset(moved, zone)
}

/** Whole days from one 'YYYY-MM-DD' to another. */
function daysBetween(from: string, to: string) {
  return Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS)
}

/** The shift that puts the seed's newest event on today's local date, or yesterday's if today's would still be in
 * the future at `now`. */
function shiftFor(seed: Seed, zone: string, now: number) {
  const newest = Math.max(...seed.events.map((event) => event.at))
  if (!Number.isFinite(newest)) return 0
  const by = daysBetween(days.localDay(newest, zone), days.localDay(now, zone))
  return shiftDays(newest, by, zone) > now ? by - 1 : by
}

/** Wipe in passes of this many deletions, so a demo filled up by visitors still resets. */
const WIPE_BUDGET = 4000
const TABLES = ['items', 'viewings', 'events', 'days', 'settings'] as const

/** Deletes up to WIPE_BUDGET documents and stored files. True once nothing is left. */
async function wipe(ctx: MutationCtx) {
  let budget = WIPE_BUDGET
  for (const table of TABLES) {
    for (const doc of await ctx.db.query(table).take(budget)) {
      await ctx.db.delete(table, doc._id)
      budget -= 1
    }
    if (budget <= 0) return false
  }
  for (const file of await ctx.db.system.query('_storage').take(budget)) {
    await ctx.storage.delete(file._id)
    budget -= 1
  }
  return budget > 0
}

/** The reset's second lock, besides SAGA_DEMO=1: it only wipes a library it seeded itself, or an empty one. A real
 * library never has `demo` in its settings, so setting SAGA_DEMO on it by mistake can't wipe it. */
async function seededByTheDemo(ctx: MutationCtx) {
  if ((await ctx.db.query('settings').first())?.demo) return true
  return (await ctx.db.query('items').first()) === null
}

/** Replaces the library with the seed, dates moved to end at `now`. Keeps the library's time zone (UTC if it has
 * none), and rebuilds the `days` rollup in it. Returns false when the wipe needs another pass (call it again). */
export async function reset(ctx: MutationCtx, seed: Seed, now = Date.now()) {
  if (!(await seededByTheDemo(ctx)))
    throw new Error('Refusing to reset: SAGA_DEMO is 1, but the demo did not seed this library. Unset SAGA_DEMO here.')
  const zone = await days.libraryZone(ctx)
  if (!(await wipe(ctx))) return false
  await ctx.db.insert('settings', { timeZone: zone, demo: true })

  const by = shiftFor(seed, zone, now)
  const move = (at: number) => Math.min(shiftDays(at, by, zone), now)
  const ids: Id<'items'>[] = []
  for (const { cover, addedAt, updatedAt, enrichedAt, ...item } of seed.items) {
    ids.push(
      await ctx.db.insert('items', {
        ...item,
        cover,
        addedAt: move(addedAt),
        updatedAt: move(updatedAt),
        enrichedAt: enrichedAt === null ? null : move(enrichedAt),
      }),
    )
  }
  const idOf = (i: number) => {
    const id = ids[i]
    if (!id) throw new Error(`The seed has no item ${i}`)
    return id
  }
  for (const { item, startedAt, endedAt, ...viewing } of seed.viewings) {
    await ctx.db.insert('viewings', {
      ...viewing,
      itemId: idOf(item),
      startedAt: move(startedAt),
      endedAt: endedAt === null ? null : move(endedAt),
    })
  }
  const periods = new Map<string, Pick<Doc<'events'>, 'itemId' | 'category' | 'at' | 'precision'>>()
  for (const { item, at, enteredAt, ...event } of seed.events) {
    // A date known only to the month or the year sits at noon on its period's first day (model/dates.ts).
    const key = days.periodKey({ at: move(at), precision: event.precision }, zone)
    const placed = event.precision ? pastDate(key, zone, now).at : move(at)
    const row = {
      ...event,
      itemId: idOf(item),
      at: placed,
      ...(enteredAt === undefined ? {} : { enteredAt: move(enteredAt) }),
    }
    await ctx.db.insert('events', row)
    // The rollup recounts one title's period from its events, so once per title and period is enough.
    periods.set(`${row.itemId}:${days.periodKey(row, zone)}`, row)
  }
  for (const event of periods.values()) await days.refresh(ctx, event)
  return true
}

// Past dates: "I played this on 2019-05-04", "in May 2019", "in 2019". The one parser for the date a person (or
// the agent CLI's `--on`) gives, and where on the timeline such a date sits.
import { ConvexError } from 'convex/values'
import type { QueryCtx } from '../_generated/server'
import type { When } from '../shared/finishes'
import { libraryZone, localDay, type Precision } from './days'

export type PastDate = When

const PATTERN = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/
const EARLIEST_YEAR = 1900

/** A ConvexError, so the sentence reaches the person through the Convex client. */
function fail(message: string): never {
  throw new ConvexError(message)
}

/** Epoch ms of local noon on a calendar day in a time zone. Noon keeps the day the same if the library's time zone
 * later moves by up to eleven hours. */
function noon(year: number, month: number, day: number, zone: string) {
  const guess = Date.UTC(year, month - 1, day, 12)
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
    })
      .formatToParts(guess)
      .map((part) => [part.type, Number(part.value)]),
  ) as Record<'year' | 'month' | 'day' | 'hour' | 'minute', number>
  const offset = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute) - guess
  return guess - offset
}

/** Checks a past date given as 'YYYY-MM-DD', 'YYYY-MM' or 'YYYY': a real date, from 1900 up to `today` (a local
 * 'YYYY-MM-DD'). Throws a message a person can act on. Pure, so the agent CLI's dry run checks dates the same way. */
export function check(on: string, today: string) {
  const key = on.trim()
  const match = PATTERN.exec(key)
  if (!match) fail('A date is YYYY-MM-DD, YYYY-MM or YYYY, like 2019-05-04, 2019-05 or 2019')
  const [, y, m, d] = match
  const year = Number(y)
  const month = m === undefined ? 1 : Number(m)
  const day = d === undefined ? 1 : Number(d)
  if (month < 1 || month > 12) fail('Month must be 01–12')
  if (day < 1 || day > new Date(Date.UTC(year, month, 0)).getUTCDate()) fail(`${key} is not a real date`)
  if (year < EARLIEST_YEAR) fail(`Dates start in ${EARLIEST_YEAR}`)
  if (key > today.slice(0, key.length)) fail('That date is in the future')
  const precision: Precision = d !== undefined ? 'day' : m !== undefined ? 'month' : 'year'
  return { key, year, month, day, precision }
}

/** Today's local date ('YYYY-MM-DD') in a time zone: the latest a past date may be. */
export function localToday(zone: string, now = Date.now()) {
  return localDay(now, zone)
}

/** Reads 'YYYY-MM-DD', 'YYYY-MM' or 'YYYY' as a date in a time zone (`check` says what is accepted). A day sits at
 * local noon (today's at `now`), a month or a year at noon on its first day. Pure, so the agent CLI's dry run places
 * a date exactly where `parse` does. */
export function pastDate(on: string, zone: string, now = Date.now()): PastDate {
  const today = localToday(zone, now)
  const { key, year, month, day, precision } = check(on, today)
  const at = key === today ? now : noon(year, month, day, zone)
  return precision === 'day' ? { at } : { at: Math.min(at, now), precision }
}

/** `pastDate` in the library's time zone. */
export async function parse(ctx: QueryCtx, on: string, now = Date.now()): Promise<PastDate> {
  return pastDate(on, await libraryZone(ctx), now)
}

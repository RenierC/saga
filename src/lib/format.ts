import { categoryFacts } from '@convex/shared/categories'
import { isCategory, PROVIDER_LABELS } from './categories'
import { isStatus, statusWord, type Status } from './status'

type Range = { from: number; to: number }

type Event = {
  type: string
  from?: string
  to?: string | number | null
  action?: string
  page?: number
  playtimeMinutes?: number
  season?: number
  added?: Range[]
  removed?: Range[]
  viewing?: number
  count?: number
  provider?: string
}

const label = (value: unknown, category: string) =>
  isStatus(value) ? statusWord(value, isCategory(category) ? category : 'all') : String(value)

const providerName = (provider = '') => PROVIDER_LABELS[provider] ?? provider

function episodeRanges(ranges: Range[]) {
  return ranges.map(({ from, to }) => (from === to ? `E${from}` : `E${from}–${to}`)).join(', ')
}

/** "8h 34m", "8h", "34m": whole hours and minutes, never a decimal. */
export function playtimeText(minutes: number) {
  const whole = Math.round(minutes)
  const [h, m] = [Math.floor(whole / 60), whole % 60]
  return h && m ? `${h}h ${m}m` : m ? `${m}m` : `${h}h`
}

/** What a finish with no recorded date reads as (imported completions). */
export const DATES_UNKNOWN = 'dates unknown'

/** "4 Dec 2026". */
export const shortDate = (at: number) =>
  new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

/** "4 Dec". */
export const dayDate = (at: number) => new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })

/** How far a date is known: to the day (the default), or only to the month or the year. */
export type Precision = 'month' | 'year' | undefined

/** A date as far as it is known: "4 Dec 2026" (or "4 Dec" with `short` and this year), "May 2019", "2019". */
export function eventDate(at: number, precision: Precision, { short = false } = {}) {
  const date = new Date(at)
  if (precision === 'year') return String(date.getFullYear())
  if (precision === 'month') return date.toLocaleDateString(undefined, { month: 'short', year: 'numeric' })
  return short && date.getFullYear() === new Date().getFullYear() ? dayDate(at) : shortDate(at)
}

export function plural(count: number, one: string, many = `${one}s`) {
  return `${count} ${count === 1 ? one : many}`
}

const ordinal = (n: number) => {
  const suffix =
    n % 10 === 1 && n % 100 !== 11
      ? 'st'
      : n % 10 === 2 && n % 100 !== 12
        ? 'nd'
        : n % 10 === 3 && n % 100 !== 13
          ? 'rd'
          : 'th'
  return `${n}${suffix}`
}

/** What colors a piece of an event: a status's own color, the rating's, or quiet. */
export type EventTone = Status | 'rating' | 'muted'
export type EventPart = { text: string; tone?: EventTone }

/** An event in as few words as possible, for the item page's History: a kind (colored by meaning) and what changed. */
export function eventParts(change: Event, category: string): { kind: string; tone: EventTone; detail: EventPart[] } {
  const status = (value: unknown): EventPart =>
    isStatus(value)
      ? { text: statusWord(value, isCategory(category) ? category : 'all'), tone: value }
      : { text: String(value), tone: 'muted' }
  switch (change.type) {
    case 'added':
      return { kind: 'Added', tone: 'muted', detail: [{ text: 'to the library', tone: 'muted' }] }
    case 'status':
      return {
        kind: 'Status',
        tone: isStatus(change.to) ? change.to : 'muted',
        detail: [status(change.from), { text: ' → ', tone: 'muted' }, status(change.to)],
      }
    case 'rating':
      return {
        kind: 'Rating',
        tone: 'rating',
        detail: [change.to === null ? { text: 'cleared', tone: 'muted' } : { text: `${change.to}/10`, tone: 'rating' }],
      }
    case 'note':
      return {
        kind: 'Note',
        tone: 'muted',
        detail: [{ text: change.action === 'added' ? 'added' : change.action === 'removed' ? 'removed' : 'edited' }],
      }
    case 'details':
      return { kind: 'Details', tone: 'muted', detail: [{ text: 'edited' }] }
    case 'source':
      return { kind: 'Source', tone: 'muted', detail: [{ text: `linked to ${providerName(change.provider)}` }] }
    case 'progress':
      return {
        kind: 'Progress',
        tone: 'active',
        detail: [{ text: change.page !== undefined ? `p. ${change.page}` : playtimeText(change.playtimeMinutes ?? 0) }],
      }
    case 'episodes': {
      const where = isCategory(category) && categoryFacts(category).seasons ? `S${change.season} ` : ''
      return {
        kind: 'Episodes',
        tone: 'active',
        detail: change.added?.length
          ? [{ text: `${where}${episodeRanges(change.added)}` }]
          : [{ text: `unmarked ${where}${episodeRanges(change.removed ?? [])}`, tone: 'muted' }],
      }
    }
    case 'viewing_started':
      return { kind: 'Viewing', tone: 'active', detail: [{ text: `${ordinal(change.viewing ?? 1)} started` }] }
    case 'completed':
      return { kind: 'Finished', tone: 'completed', detail: [{ text: `${ordinal(change.count ?? 1)} time` }] }
    case 'started':
      return { kind: 'Started', tone: 'active', detail: [] }
    default:
      return { kind: change.type, tone: 'muted', detail: [] }
  }
}

/** One plain sentence for an Activity event on the item's history. */
export function describeEvent(change: Event, category: string) {
  switch (change.type) {
    case 'added':
      return 'Added to the library'
    case 'status':
      return `Status: ${label(change.from, category)} → ${label(change.to, category)}`
    case 'rating':
      return change.to === null ? 'Rating cleared' : `Rated ${change.to}/10`
    case 'note':
      return change.action === 'added'
        ? 'Added a note'
        : change.action === 'removed'
          ? 'Removed the note'
          : 'Edited the note'
    case 'details':
      return 'Edited details'
    case 'source':
      return `Linked to ${providerName(change.provider)}`
    case 'progress':
      if (change.page !== undefined) return `Reached page ${change.page}`
      return change.playtimeMinutes !== undefined
        ? `Logged ${playtimeText(change.playtimeMinutes)} played`
        : 'Updated the play log'
    case 'episodes': {
      const where = isCategory(category) && categoryFacts(category).seasons ? `S${change.season} ` : ''
      return [
        change.added?.length ? `Watched ${where}${episodeRanges(change.added)}` : '',
        change.removed?.length ? `Unmarked ${where}${episodeRanges(change.removed)}` : '',
      ]
        .filter(Boolean)
        .join('; ')
    }
    case 'viewing_started':
      return `Started viewing ${change.viewing}`
    case 'completed':
      return `Finished (${change.count} in total)`
    case 'started':
      return 'Started'
    default:
      return change.type
  }
}

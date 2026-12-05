import { isCategory } from './categories'
import { isStatus, statusWord } from './status'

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
}

const label = (value: unknown, category: string) =>
  isStatus(value) ? statusWord(value, isCategory(category) ? category : 'all') : String(value)

function episodeRanges(ranges: Range[]) {
  return ranges.map(({ from, to }) => (from === to ? `E${from}` : `E${from}–${to}`)).join(', ')
}

/** "8h 34m", "8h", "34m": whole hours and minutes, never a decimal. */
export function playtimeText(minutes: number) {
  const [h, m] = [Math.floor(minutes / 60), minutes % 60]
  return h && m ? `${h}h ${m}m` : m ? `${m}m` : `${h}h`
}

/** "4 Dec 2026". */
export const shortDate = (at: number) =>
  new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

/** "4 Dec". */
export const dayDate = (at: number) => new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })

export function plural(count: number, one: string, many = `${one}s`) {
  return `${count} ${count === 1 ? one : many}`
}

/** "Watched once", "Read twice", "Finished 3 times". */
export function timesLabel(done: string, count: number) {
  return `${done} ${count === 1 ? 'once' : count === 2 ? 'twice' : `${count} times`}`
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
    case 'progress':
      if (change.page !== undefined) return `Reached page ${change.page}`
      return change.playtimeMinutes !== undefined
        ? `Logged ${playtimeText(change.playtimeMinutes)} played`
        : 'Updated the play log'
    case 'episodes': {
      const where = category === 'series' ? `S${change.season} ` : ''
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
      return `Completion logged (${change.count} in total)`
    default:
      return change.type
  }
}

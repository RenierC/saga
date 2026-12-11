// How an event reads: the compact History row (a kind in its color and what changed) and a plain sentence, one
// wording per event type. Typed by the schema's own Change union, so a new event type fails to compile here.
import type { Doc } from '@convex/_generated/dataModel'
import { categoryFacts } from '@convex/shared/categories'
import { PROVIDER_LABELS, type Category } from './categories'
import { playtimeText } from './format'
import { statusWord, type Status } from './status'

export type Change = Doc<'events'>['change']
type Range = { from: number; to: number }

/** What colors a piece of an event: a status's own color, the rating's, or quiet. */
export type EventTone = Status | 'rating' | 'muted'
type EventPart = { text: string; tone?: EventTone }
export type EventWording = { kind: string; tone: EventTone; detail: EventPart[]; sentence: string }

const providerName = (provider: string) => PROVIDER_LABELS[provider] ?? provider

const episodeRanges = (ranges: Range[]) =>
  ranges.map(({ from, to }) => (from === to ? `E${from}` : `E${from}–${to}`)).join(', ')

/** English ordinal suffixes by plural category: 1st, 2nd, 3rd, 4th; 11th–13th and 111th come out as "other". */
const ORDINAL_SUFFIX: Partial<Record<Intl.LDMLPluralRule, string>> = { one: 'st', two: 'nd', few: 'rd' }
const ordinalRules = new Intl.PluralRules('en', { type: 'ordinal' })

/** "1st", "2nd", "12th", "23rd". */
const ordinal = (n: number) => `${n}${ORDINAL_SUFFIX[ordinalRules.select(n)] ?? 'th'}`

const NOTE = {
  added: ['added', 'Added a note'],
  edited: ['edited', 'Edited the note'],
  removed: ['removed', 'Removed the note'],
} as const

/** An event in the category's words: `kind`, `tone` and `detail` for History's compact rows, `sentence` where one
 * line has to say it alone (an Activity title with nothing else to sum up). */
export function eventWording(change: Change, category: Category): EventWording {
  switch (change.type) {
    case 'added':
      return {
        kind: 'Added',
        tone: 'muted',
        detail: [{ text: 'to the library', tone: 'muted' }],
        sentence: 'Added to the library',
      }
    case 'status': {
      const [from, to] = [statusWord(change.from, category), statusWord(change.to, category)]
      return {
        kind: 'Status',
        tone: change.to,
        detail: [
          { text: from, tone: change.from },
          { text: ' → ', tone: 'muted' },
          { text: to, tone: change.to },
        ],
        sentence: `Status: ${from} → ${to}`,
      }
    }
    case 'rating':
      return change.to === null
        ? { kind: 'Rating', tone: 'rating', detail: [{ text: 'cleared', tone: 'muted' }], sentence: 'Rating cleared' }
        : {
            kind: 'Rating',
            tone: 'rating',
            detail: [{ text: `${change.to}/10`, tone: 'rating' }],
            sentence: `Rated ${change.to}/10`,
          }
    case 'note': {
      const [detail, sentence] = NOTE[change.action]
      return { kind: 'Note', tone: 'muted', detail: [{ text: detail }], sentence }
    }
    case 'details':
      return { kind: 'Details', tone: 'muted', detail: [{ text: 'edited' }], sentence: 'Edited details' }
    case 'source': {
      const name = providerName(change.provider)
      return { kind: 'Source', tone: 'muted', detail: [{ text: `linked to ${name}` }], sentence: `Linked to ${name}` }
    }
    case 'progress':
      return {
        kind: 'Progress',
        tone: 'active',
        detail: [{ text: change.page !== undefined ? `p. ${change.page}` : playtimeText(change.playtimeMinutes ?? 0) }],
        sentence:
          change.page !== undefined
            ? `Reached page ${change.page}`
            : change.playtimeMinutes !== undefined
              ? `Logged ${playtimeText(change.playtimeMinutes)} played`
              : 'Updated the play log',
      }
    case 'episodes': {
      const where = categoryFacts(category).seasons ? `S${change.season} ` : ''
      const [added, removed] = [change.added, change.removed].map((ranges) =>
        ranges.length ? `${where}${episodeRanges(ranges)}` : '',
      )
      return {
        kind: 'Episodes',
        tone: 'active',
        detail: added ? [{ text: added }] : [{ text: `unmarked ${removed}`, tone: 'muted' }],
        sentence: [added && `Watched ${added}`, removed && `Unmarked ${removed}`].filter(Boolean).join('; '),
      }
    }
    case 'viewing_started':
      return {
        kind: 'Viewing',
        tone: 'active',
        detail: [{ text: `${ordinal(change.viewing)} started` }],
        sentence: `Started viewing ${change.viewing}`,
      }
    case 'completed':
      return {
        kind: 'Finished',
        tone: 'completed',
        detail: [{ text: `${ordinal(change.count)} time` }],
        sentence: `Finished (${change.count} in total)`,
      }
    case 'started':
      return { kind: 'Started', tone: 'active', detail: [], sentence: 'Started' }
    default:
      return change satisfies never
  }
}

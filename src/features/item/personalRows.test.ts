import { describe, expect, it } from 'vitest'
import type { HistoryRow } from '@/components/saga/HistoryRows'
import type { Change } from '@/lib/events'
import { personalRows, type PersonalItem } from './personalRows'

const item = (patch: Partial<PersonalItem>): PersonalItem => ({
  category: 'movies',
  status: 'active',
  completions: 0,
  progress: { kind: 'none' },
  ...patch,
})
const event = (change: Change, year: number): HistoryRow => ({
  _id: `${change.type}-${year}`,
  at: new Date(year, 5, 1, 12).getTime(),
  precision: 'year',
  change,
})
const settled = { rows: [], settled: true }
/** The rows' labels, as the page shows them. */
const labels = (input: PersonalItem, history = settled) => personalRows(input, history).rows.map((row) => row.label)

describe('personalRows', () => {
  it.each<[string, PersonalItem, string[]]>([
    ['a movie you are watching', item({}), ['Rating', 'Rewatch']],
    ['a finished movie', item({ status: 'completed', completions: 1 }), ['Rating', 'Rewatch', 'Watched']],
    ['a series halfway through: no "Watched 0×"', item({ category: 'series' }), ['Rating', 'Rewatch']],
    ['a series on its second viewing', item({ category: 'series', completions: 1 }), ['Rating', 'Rewatch', 'Watched']],
    [
      'Completed with the count corrected to 0 keeps the count to fix',
      item({ status: 'completed', completions: 0 }),
      ['Rating', 'Rewatch', 'Watched'],
    ],
    [
      'a queued book on no page',
      item({ category: 'books', status: 'queued', progress: { kind: 'page', page: 0 } }),
      ['Rating', 'Reread'],
    ],
    [
      'a queued book with a page set',
      item({ category: 'books', status: 'queued', progress: { kind: 'page', page: 12 } }),
      ['Rating', 'Reread', 'Page'],
    ],
    [
      'a book being read',
      item({ category: 'books', progress: { kind: 'page', page: 0 } }),
      ['Rating', 'Reread', 'Page'],
    ],
    [
      'a game finished twice',
      item({ category: 'games', status: 'completed', completions: 2, progress: { kind: 'play' } }),
      ['Rating', 'Replay', 'Platform', 'Playtime', 'Finished'],
    ],
    ['an anime', item({ category: 'anime', status: 'paused' }), ['Rating', 'Rewatch']],
  ])('%s', (_, input, expected) => {
    expect(labels(input)).toEqual(expected)
  })

  it('dates the first start and the last finish, in the category’s words', () => {
    const rows = [
      event({ type: 'completed', count: 2 }, 2024),
      event({ type: 'status', from: 'completed', to: 'active' }, 2023),
      event({ type: 'completed', count: 1 }, 2021),
      event({ type: 'started' }, 2019),
    ]
    const { dates } = personalRows(item({ category: 'games', completions: 2 }), { rows, settled: true })
    expect(dates).toEqual([
      { label: 'Started', date: '2019' },
      { label: 'Last finished', date: '2024' },
    ])
  })

  it('says a counted finish with no date is unknown only once History has fully loaded', () => {
    const counted = item({
      category: 'books',
      status: 'completed',
      completions: 3,
      progress: { kind: 'page', page: 0 },
    })
    expect(personalRows(counted, { rows: [], settled: true }).dates).toEqual([{ label: 'Last read', date: null }])
    expect(personalRows(counted, { rows: [], settled: false }).dates).toEqual([])
    expect(personalRows(item({}), settled).dates).toEqual([])
  })
})

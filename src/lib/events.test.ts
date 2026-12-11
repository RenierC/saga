import { describe, expect, it } from 'vitest'
import type { Category } from './categories'
import { eventWording, type Change } from './events'

/** The compact row (kind, what changed) and the sentence, as History and Activity show them. */
const words = (change: Change, category: Category = 'movies') => {
  const { kind, detail, sentence } = eventWording(change, category)
  return [kind, detail.map((part) => part.text).join(''), sentence]
}

describe('eventWording', () => {
  it.each<[Change, Category, string[]]>([
    [{ type: 'added' }, 'movies', ['Added', 'to the library', 'Added to the library']],
    [
      { type: 'status', from: 'queued', to: 'active' },
      'books',
      ['Status', 'Reading list → Reading', 'Status: Reading list → Reading'],
    ],
    [
      { type: 'status', from: 'queued', to: 'completed' },
      'games',
      ['Status', 'Backlog → Completed', 'Status: Backlog → Completed'],
    ],
    [{ type: 'rating', to: 8 }, 'movies', ['Rating', '8/10', 'Rated 8/10']],
    [{ type: 'rating', to: null }, 'movies', ['Rating', 'cleared', 'Rating cleared']],
    [{ type: 'note', action: 'added' }, 'movies', ['Note', 'added', 'Added a note']],
    [{ type: 'note', action: 'edited' }, 'movies', ['Note', 'edited', 'Edited the note']],
    [{ type: 'note', action: 'removed' }, 'movies', ['Note', 'removed', 'Removed the note']],
    [{ type: 'details' }, 'movies', ['Details', 'edited', 'Edited details']],
    [{ type: 'source', provider: 'cinemeta' }, 'movies', ['Source', 'linked to IMDb', 'Linked to IMDb']],
    [{ type: 'source', provider: 'elsewhere' }, 'movies', ['Source', 'linked to elsewhere', 'Linked to elsewhere']],
    [{ type: 'progress', page: 40 }, 'books', ['Progress', 'p. 40', 'Reached page 40']],
    [{ type: 'progress', playtimeMinutes: 514 }, 'games', ['Progress', '8h 34m', 'Logged 8h 34m played']],
    [{ type: 'progress' }, 'games', ['Progress', '0h', 'Updated the play log']],
    [
      { type: 'episodes', viewing: 1, season: 2, added: [{ from: 1, to: 3 }], removed: [] },
      'series',
      ['Episodes', 'S2 E1–3', 'Watched S2 E1–3'],
    ],
    [
      { type: 'episodes', viewing: 1, season: 1, added: [{ from: 1, to: 3 }], removed: [] },
      'anime',
      ['Episodes', 'E1–3', 'Watched E1–3'],
    ],
    [
      { type: 'episodes', viewing: 1, season: 1, added: [], removed: [{ from: 4, to: 4 }] },
      'series',
      ['Episodes', 'unmarked S1 E4', 'Unmarked S1 E4'],
    ],
    [
      { type: 'episodes', viewing: 1, season: 1, added: [{ from: 5, to: 5 }], removed: [{ from: 7, to: 8 }] },
      'series',
      ['Episodes', 'S1 E5', 'Watched S1 E5; Unmarked S1 E7–8'],
    ],
    [{ type: 'viewing_started', viewing: 2 }, 'series', ['Viewing', '2nd started', 'Started viewing 2']],
    [{ type: 'completed', count: 12 }, 'movies', ['Finished', '12th time', 'Finished (12 in total)']],
    [{ type: 'completed', count: 1 }, 'games', ['Finished', '1st time', 'Finished (1 in total)']],
    [{ type: 'started' }, 'books', ['Started', '', 'Started']],
  ])('%o in %s reads %o', (change, category, expected) => {
    expect(words(change, category)).toEqual(expected)
  })

  it('numbers finishes and viewings in English ordinals, teens included', () => {
    const time = (count: number) => eventWording({ type: 'completed', count }, 'movies').detail[0]?.text
    const cases = { 1: '1st', 2: '2nd', 3: '3rd', 4: '4th', 11: '11th', 12: '12th', 13: '13th', 21: '21st' }
    for (const [count, text] of Object.entries(cases)) expect(time(Number(count))).toBe(`${text} time`)
    expect(time(22)).toBe('22nd time')
    expect(time(111)).toBe('111th time')
  })

  it('colors an event by its meaning: a status by where it moved, a finish as completed, a rating as the rating', () => {
    const tone = (change: Change) => eventWording(change, 'movies').tone
    expect(tone({ type: 'status', from: 'active', to: 'dropped' })).toBe('dropped')
    expect(tone({ type: 'completed', count: 2 })).toBe('completed')
    expect(tone({ type: 'rating', to: 7 })).toBe('rating')
    expect(tone({ type: 'started' })).toBe('active')
    expect(tone({ type: 'details' })).toBe('muted')
  })
})

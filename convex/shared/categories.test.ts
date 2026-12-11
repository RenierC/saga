import { describe, expect, it } from 'vitest'
import { CATEGORIES, categoryFacts, initialProgress, isEpisodic } from './categories'

// The words each category shows today, pinned row by row: the shelf, item page, palette and Activity read them.
const WORDS = {
  anime: ['Watchlist', 'Watching', 'Watched', 'Log watch', 'Rewatch', 'watch'],
  movies: ['Watchlist', 'Watching', 'Watched', 'Log watch', 'Rewatch', 'watch'],
  series: ['Watchlist', 'Watching', 'Watched', 'Log watch', 'Rewatch', 'watch'],
  books: ['Reading list', 'Reading', 'Read', 'Log read', 'Reread', 'read'],
  games: ['Backlog', 'Playing', 'Finished', 'Log finish', 'Replay', 'play'],
}

describe('category facts', () => {
  it.each(CATEGORIES)(
    '%s says its queue, its active word, its count, its finish, its revisit and its verb',
    (category) => {
      const { queued, active, count, logFinish, revisit, verb } = categoryFacts(category).words
      expect([queued, active, count, logFinish, revisit, verb]).toEqual(WORDS[category])
    },
  )

  it('series and anime track episodes; only series has seasons', () => {
    expect(CATEGORIES.filter(isEpisodic)).toEqual(['anime', 'series'])
    expect(CATEGORIES.filter((category) => categoryFacts(category).seasons)).toEqual(['series'])
  })

  it('books start on page 0, games with an empty play log, the rest with no stored progress', () => {
    expect(initialProgress('books')).toEqual({ kind: 'page', page: 0 })
    expect(initialProgress('games')).toEqual({ kind: 'play' })
    for (const category of ['movies', 'series', 'anime'] as const)
      expect(initialProgress(category)).toEqual({ kind: 'none' })
  })
})

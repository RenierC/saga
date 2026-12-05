import { beforeEach, expect, test, vi } from 'vitest'
import { api } from './_generated/api'
import { backend } from './test.setup'

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-10T12:00:00Z'))
  return () => vi.useRealTimers()
})

const DEC = { from: Date.parse('2026-12-01T00:00:00Z'), to: Date.parse('2027-01-01T00:00:00Z') }

/** One item per category, each with some real activity. */
async function oneOfEach(t: ReturnType<typeof backend>) {
  const movie = await t.mutation(api.items.create, { category: 'movies', title: 'Arrival', status: 'queued' })
  await t.mutation(api.progress.logCompletion, { id: movie.id })
  const series = await t.mutation(api.items.create, { category: 'series', title: 'Severance' })
  await t.mutation(api.progress.episodeCommand, { id: series.id, command: { type: 'through', episode: 3, season: 1 } })
  const anime = await t.mutation(api.items.create, { category: 'anime', title: 'Cowboy Bebop' })
  await t.mutation(api.progress.episodeCommand, { id: anime.id, command: { type: 'next' } })
  const book = await t.mutation(api.items.create, {
    category: 'books',
    title: 'Dune',
    details: { category: 'books', totalPages: 600 },
  })
  await t.mutation(api.progress.setPage, { id: book.id, page: 50 })
  const game = await t.mutation(api.items.create, { category: 'games', title: 'Hades' })
  await t.mutation(api.progress.logPlay, { id: game.id, playtimeMinutes: 720, playedOn: null })
  return { movie, series, anime, book, game }
}

test('the month shows all five categories, including a finished movie', async () => {
  const t = backend()
  await oneOfEach(t)
  const { journal, totals } = await t.query(api.activity.overview, DEC)
  expect(journal.map((title) => title.category).sort()).toEqual(['anime', 'books', 'games', 'movies', 'series'])
  expect(journal.find((title) => title.category === 'movies')?.records.map((record) => record.change.type)).toContain(
    'completed',
  )
  expect(totals).toMatchObject({ episodes: 4, completions: 1, progress: 2 })
})

test('titles come newest activity first, with their events newest first', async () => {
  const t = backend()
  const { movie } = await oneOfEach(t)
  vi.setSystemTime(new Date('2026-12-20T12:00:00Z'))
  await t.mutation(api.items.update, { id: movie.id, change: { field: 'rating', value: 9 } })
  const { journal } = await t.query(api.activity.overview, DEC)
  expect(journal[0]).toMatchObject({ title: 'Arrival', rating: 9, recordCount: 4 })
  expect(journal[0]?.records[0]?.change).toEqual({ type: 'rating', to: 9 })
})

test('only events inside the period count, and a category narrows them', async () => {
  const t = backend()
  await oneOfEach(t)
  vi.setSystemTime(new Date('2027-02-01T12:00:00Z'))
  const late = await t.mutation(api.items.create, { category: 'movies', title: 'Solaris' })
  await t.mutation(api.progress.logCompletion, { id: late.id })
  expect((await t.query(api.activity.overview, DEC)).journal.map((title) => title.title)).not.toContain('Solaris')
  const movies = await t.query(api.activity.overview, { category: 'movies' })
  expect(movies.journal.map((title) => title.title).sort()).toEqual(['Arrival', 'Solaris'])
  expect(movies.totals.completions).toBe(2)
  expect((await t.query(api.activity.overview, {})).journal).toHaveLength(6)
})

test('a title that was only added is listed apart from the ones with activity', async () => {
  const t = backend()
  await t.mutation(api.items.create, { category: 'books', title: 'Someday' })
  const { journal, additions, totals } = await t.query(api.activity.overview, DEC)
  expect(journal).toEqual([])
  expect(additions.map((title) => title.title)).toEqual(['Someday'])
  expect(totals.additions).toBe(1)
})

test('the genre breakdown covers titles with progress or a completion, and counts the ones with no genres', async () => {
  const t = backend()
  const { movie, series, game } = await oneOfEach(t)
  await t.mutation(api.items.editDetails, {
    id: movie.id,
    title: 'Arrival',
    year: 2016,
    description: null,
    genres: ['Drama', 'Science Fiction'],
    details: { category: 'movies' },
  })
  await t.mutation(api.items.editDetails, {
    id: series.id,
    title: 'Severance',
    year: null,
    description: null,
    genres: ['Drama'],
    details: { category: 'series' },
  })
  await t.mutation(api.items.update, { id: series.id, change: { field: 'rating', value: 8 } })
  await t.mutation(api.items.update, { id: movie.id, change: { field: 'rating', value: 6 } })
  await t.mutation(api.items.update, { id: game.id, change: { field: 'note', value: 'x' } })
  const result = await t.query(api.activity.genres, DEC)
  expect(result).toMatchObject({ eligibleTitleCount: 5, missingGenreTitleCount: 3 })
  expect(result.genres.map((genre) => [genre.genre, genre.titleCount])).toEqual([
    ['Drama', 2],
    ['Science Fiction', 1],
  ])
  expect(result.genres[0]).toMatchObject({ meanRating: 7, ratedCount: 2, unratedCount: 0 })
  expect(result.genres[0]?.titles.map((title) => title.title).sort()).toEqual(['Arrival', 'Severance'])
})

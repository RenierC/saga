import { beforeEach, expect, test, vi } from 'vitest'
import { api, internal } from './_generated/api'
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
  const { journal } = await t.query(api.activity.titles, DEC)
  expect(journal.map((title) => title.category).sort()).toEqual(['anime', 'books', 'games', 'movies', 'series'])
  expect(journal.find((title) => title.category === 'movies')?.records.map((record) => record.change.type)).toContain(
    'completed',
  )
})

test('titles come newest activity first, with their events newest first', async () => {
  const t = backend()
  const { movie } = await oneOfEach(t)
  vi.setSystemTime(new Date('2026-12-20T12:00:00Z'))
  await t.mutation(api.items.update, { id: movie.id, change: { field: 'rating', value: 9 } })
  const { journal } = await t.query(api.activity.titles, DEC)
  expect(journal[0]).toMatchObject({ title: 'Arrival', rating: 9, recordCount: 4 })
  expect(journal[0]?.records[0]?.change).toEqual({ type: 'rating', to: 9 })
})

test('only events inside the period count, and a category narrows them', async () => {
  const t = backend()
  await oneOfEach(t)
  vi.setSystemTime(new Date('2027-02-01T12:00:00Z'))
  const late = await t.mutation(api.items.create, { category: 'movies', title: 'Solaris' })
  await t.mutation(api.progress.logCompletion, { id: late.id })
  expect((await t.query(api.activity.titles, DEC)).journal.map((title) => title.title)).not.toContain('Solaris')
  const movies = await t.query(api.activity.titles, { category: 'movies' })
  expect(movies.journal.map((title) => title.title).sort()).toEqual(['Arrival', 'Solaris'])
  expect((await t.query(api.activity.titles, {})).journal).toHaveLength(6)
})

test('a title that was only added is listed apart from the ones with activity', async () => {
  const t = backend()
  await t.mutation(api.items.create, { category: 'books', title: 'Someday' })
  const { journal, additions } = await t.query(api.activity.titles, DEC)
  expect(journal).toEqual([])
  expect(additions.map((title) => title.title)).toEqual(['Someday'])
})

test('the genre breakdown covers titles with progress or a completion, and counts the ones with no genres', async () => {
  const t = backend()
  const { movie, series, game } = await oneOfEach(t)
  await t.mutation(api.items.editDetails, {
    id: movie.id,
    title: 'Arrival',
    year: 2016,
    description: null,
    genres: ['Drama', 'Sci-Fi'],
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
    ['Sci-Fi', 1],
  ])
  expect(result.genres[0]).toMatchObject({ meanRating: 7, ratedCount: 2, unratedCount: 0 })
  expect(result.genres[0]?.titles.map((title) => title.title).sort()).toEqual(['Arrival', 'Severance'])
})

// The per-day rollup.

const DAYS = { from: Date.parse('2026-12-01T00:00:00Z'), to: Date.parse('2027-01-01T00:00:00Z') }
const dayRows = (t: ReturnType<typeof backend>, extra: object = {}) => t.query(api.activity.days, { ...DAYS, ...extra })

test('recording an event updates its day, per title', async () => {
  const t = backend()
  const { series, movie } = await oneOfEach(t)
  const [day, ...rest] = await dayRows(t)
  expect(rest).toEqual([])
  expect(day).toMatchObject({ day: '2026-12-10', episodes: 4, finished: 1 })
  expect(day?.touched).toHaveLength(5)
  await t.mutation(api.progress.episodeCommand, { id: series.id, command: { type: 'next' } })
  expect((await dayRows(t))[0]?.episodes).toBe(5)
  expect((await dayRows(t, { category: 'movies' }))[0]).toMatchObject({ episodes: 0, finished: 1, touched: [movie.id] })
})

test('a day is the stored time zone’s, so the same moment can land on different days', async () => {
  vi.setSystemTime(new Date('2026-12-10T03:00:00Z')) // still the 9th in Los Angeles
  const t = backend()
  await t.mutation(api.settings.captureTimeZone, { timeZone: 'America/Los_Angeles' })
  const movie = await t.mutation(api.items.create, { category: 'movies', title: 'Arrival' })
  await t.mutation(api.progress.logCompletion, { id: movie.id })
  expect((await dayRows(t)).map((row) => row.day)).toEqual(['2026-12-09'])
})

test('marking Completed counts as a finish, once, even with a completion logged the same day', async () => {
  const t = backend()
  const status = await t.mutation(api.items.create, { category: 'books', title: 'Dune' })
  await t.mutation(api.items.update, { id: status.id, change: { field: 'status', value: 'completed' } })
  const logged = await t.mutation(api.items.create, { category: 'movies', title: 'Arrival' })
  await t.mutation(api.progress.logCompletion, { id: logged.id })
  expect((await dayRows(t))[0]?.finished).toBe(2)
})

test('undo and deleting a title take it back out of its day', async () => {
  const t = backend()
  const series = await t.mutation(api.items.create, { category: 'series', title: 'Severance' })
  await t.mutation(api.progress.episodeCommand, { id: series.id, command: { type: 'next' } })
  expect((await dayRows(t))[0]?.episodes).toBe(1)
  await t.mutation(api.progress.episodeCommand, { id: series.id, command: { type: 'undo' } })
  expect((await dayRows(t))[0]).toMatchObject({ episodes: 0, touched: [], added: 1 })
  await t.mutation(api.items.remove, { id: series.id })
  expect(await dayRows(t)).toEqual([])
})

test('the backfill rebuilds the rollup from the events, matching what recording wrote, and is repeatable', async () => {
  const t = backend()
  await t.mutation(api.settings.captureTimeZone, { timeZone: 'UTC' })
  await oneOfEach(t)
  const written = await dayRows(t)
  // A library from before the rollup existed: only a raw write can empty it.
  await t.run(async (ctx) => {
    for (const row of await ctx.db.query('days').collect()) await ctx.db.delete('days', row._id)
  })
  expect(await dayRows(t)).toEqual([])
  const run = async () => {
    let cursor: string | null = null
    for (;;) {
      const page: { cursor: string; done: boolean } = await t.mutation(internal.activity.backfillDays, {
        cursor,
        numItems: 2,
      })
      if (page.done) return
      cursor = page.cursor
    }
  }
  await run()
  expect(await dayRows(t)).toEqual(written)
  await t.run((ctx) => ctx.db.insert('days', { day: '2026-12-09', entries: [] })) // a stale row from before the zone was stored
  await run()
  expect(await dayRows(t)).toEqual(written)
})

test('a year reads one row per day however many events it holds, and genres are not cut at 3000 events', async () => {
  const t = backend()
  const movie = await t.mutation(api.items.create, { category: 'movies', title: 'Arrival' })
  await t.mutation(api.items.editDetails, {
    id: movie.id,
    title: 'Arrival',
    year: null,
    description: null,
    genres: ['Drama'],
    details: { category: 'movies' },
  })
  // 3100 finishes in one day, written raw: through the mutations this would be 3100 calls.
  await t.run(async (ctx) => {
    const item = (await ctx.db.get('items', movie.id))!
    for (let i = 0; i < 3100; i++)
      await ctx.db.insert('events', {
        itemId: item._id,
        category: 'movies',
        at: Date.parse('2026-03-01T12:00:00Z') + i,
        change: { type: 'completed', count: i + 1 },
      })
    await ctx.db.insert('days', {
      day: '2026-03-01',
      entries: [
        { itemId: item._id, category: 'movies', events: 3100, added: 0, episodes: 0, finished: true, progress: true },
      ],
    })
  })
  const year = { from: Date.parse('2026-01-01T00:00:00Z'), to: Date.parse('2027-01-01T00:00:00Z') }
  expect(await t.query(api.activity.days, year)).toHaveLength(2)
  expect((await t.query(api.activity.genres, year)).genres[0]).toMatchObject({ genre: 'Drama', titleCount: 1 })
})

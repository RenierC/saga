import { beforeEach, expect, test, vi } from 'vitest'
import { api } from './_generated/api'
import type { Id } from './_generated/dataModel'
import type { FunctionArgs } from 'convex/server'
import { backend } from './test.setup'

beforeEach(() => {
  vi.useFakeTimers()
  return () => vi.useRealTimers()
})

const page = { numItems: 20, cursor: null }

test('logging a watch on a queued movie completes it, and each watch counts', async () => {
  const t = backend()
  const { id } = await t.mutation(api.items.create, { category: 'movies', title: 'Arrival' })
  await t.mutation(api.progress.logCompletion, { id })
  await t.mutation(api.progress.logCompletion, { id })
  expect(await t.query(api.items.get, { id })).toMatchObject({ status: 'completed', completions: 2 })
  const events = (await t.query(api.activity.history, { itemId: id, paginationOpts: page })).page
    .map((event) => event.change)
    .reverse()
  expect(events).toEqual([
    { type: 'added' },
    { type: 'status', from: 'queued', to: 'completed' },
    { type: 'completed', count: 1 },
    { type: 'completed', count: 2 },
  ])
})

test('correcting the count changes it without recording a finish', async () => {
  const t = backend()
  const { id } = await t.mutation(api.items.create, { category: 'movies', title: 'Arrival' })
  await t.mutation(api.progress.setCompletions, { id, count: 4 })
  expect(await t.query(api.items.get, { id })).toMatchObject({ completions: 4, status: 'queued' })
  expect((await t.query(api.activity.history, { itemId: id, paginationOpts: page })).page).toHaveLength(1)
  await expect(t.mutation(api.progress.setCompletions, { id, count: -1 })).rejects.toThrow('zero or more')
})

async function history(t: ReturnType<typeof backend>, itemId: Id<'items'>) {
  return (await t.query(api.activity.history, { itemId, paginationOpts: page })).page
    .map((event) => event.change)
    .reverse()
}

test('setting a book page starts a queued book, and only books track pages', async () => {
  const t = backend()
  const { id } = await t.mutation(api.items.create, {
    category: 'books',
    title: 'Dune',
    details: { category: 'books', author: 'Frank Herbert', totalPages: 600 },
  })
  await t.mutation(api.progress.setPage, { id, page: 120 })
  await t.mutation(api.progress.setPage, { id, page: 120 })
  expect(await t.query(api.items.get, { id })).toMatchObject({
    status: 'active',
    progress: { kind: 'page', page: 120 },
  })
  expect(await history(t, id)).toEqual([
    { type: 'added' },
    { type: 'status', from: 'queued', to: 'active' },
    { type: 'progress', page: 120 },
  ])
  expect((await t.query(api.items.browse, { category: 'books', paginationOpts: page })).page[0]).toMatchObject({
    position: 'p. 120/600',
  })
  await expect(t.mutation(api.progress.setPage, { id, page: -1 })).rejects.toThrow('Page')
  const movie = await t.mutation(api.items.create, { category: 'movies', title: 'Heat' })
  await expect(t.mutation(api.progress.setPage, { id: movie.id, page: 3 })).rejects.toThrow('books')
})

test('changing only the platform is not progress in History', async () => {
  const t = backend()
  const { id } = await t.mutation(api.items.create, { category: 'games', title: 'Celeste' })
  await t.mutation(api.progress.logPlay, { id, playtimeMinutes: 90, playedOn: 'PC' })
  await t.mutation(api.progress.logPlay, { id, playtimeMinutes: 90, playedOn: 'Switch' })
  const { page: events } = await t.query(api.activity.history, { itemId: id, paginationOpts: page })
  expect(events.filter((event) => event.change.type === 'progress')).toHaveLength(1)
})

test('the platforms played on are counted across games, most-used first', async () => {
  const t = backend()
  for (const [title, playedOn] of [
    ['Celeste', 'Switch'],
    ['Hades', 'PC'],
    ['Tunic', 'PC'],
  ] as const) {
    const { id } = await t.mutation(api.items.create, { category: 'games', title })
    await t.mutation(api.progress.logPlay, { id, playtimeMinutes: null, playedOn })
  }
  await t.mutation(api.items.create, { category: 'movies', title: 'Arrival' })
  expect(await t.query(api.progress.platforms, {})).toEqual([
    { name: 'PC', count: 2 },
    { name: 'Switch', count: 1 },
  ])
})

test('logging a play records playtime and where it was played', async () => {
  const t = backend()
  const { id } = await t.mutation(api.items.create, { category: 'games', title: 'Celeste' })
  await t.mutation(api.progress.logPlay, { id, playtimeMinutes: 750, playedOn: ' Switch ' })
  expect(await t.query(api.items.get, { id })).toMatchObject({
    status: 'active',
    progress: { kind: 'play', playtimeMinutes: 750, playedOn: 'Switch' },
  })
  await t.mutation(api.progress.logPlay, { id, playtimeMinutes: null, playedOn: null })
  expect(await t.query(api.items.get, { id })).toMatchObject({ progress: { kind: 'play' } })
  await expect(t.mutation(api.progress.logPlay, { id, playtimeMinutes: -1, playedOn: null })).rejects.toThrow(
    'Playtime',
  )
  await expect(t.mutation(api.progress.logPlay, { id, playtimeMinutes: 1.5, playedOn: null })).rejects.toThrow(
    'Playtime',
  )
})

const send = (
  t: ReturnType<typeof backend>,
  id: Id<'items'>,
  command: FunctionArgs<typeof api.progress.episodeCommand>['command'],
) => t.mutation(api.progress.episodeCommand, { id, command })
const marks = async (t: ReturnType<typeof backend>, id: Id<'items'>) =>
  (await t.query(api.progress.viewing, { id }))?.marks

test('marking episodes starts a queued series and keeps each season apart', async () => {
  const t = backend()
  const { id } = await t.mutation(api.items.create, { category: 'series', title: 'Severance' })
  await send(t, id, { type: 'next' })
  await send(t, id, { type: 'next' })
  await send(t, id, { type: 'only', episode: 5 })
  await send(t, id, { type: 'only', season: 2, episode: 1 })
  expect(await marks(t, id)).toEqual([
    {
      season: 1,
      ranges: [
        { from: 1, to: 2 },
        { from: 5, to: 5 },
      ],
    },
    { season: 2, ranges: [{ from: 1, to: 1 }] },
  ])
  expect(await t.query(api.items.get, { id })).toMatchObject({ status: 'active' })
  expect(await history(t, id)).toEqual([
    { type: 'added' },
    { type: 'status', from: 'queued', to: 'active' },
    { type: 'episodes', viewing: 1, season: 1, added: [{ from: 1, to: 1 }], removed: [] },
    { type: 'episodes', viewing: 1, season: 1, added: [{ from: 2, to: 2 }], removed: [] },
    { type: 'episodes', viewing: 1, season: 1, added: [{ from: 5, to: 5 }], removed: [] },
    { type: 'episodes', viewing: 1, season: 2, added: [{ from: 1, to: 1 }], removed: [] },
  ])
})

test('marking through an episode fills the gap, and unmarking removes just that episode', async () => {
  const t = backend()
  const { id } = await t.mutation(api.items.create, { category: 'series', title: 'Severance' })
  await send(t, id, { type: 'through', episode: 4 })
  await send(t, id, { type: 'unmark', episode: 2 })
  await send(t, id, { type: 'unmark', episode: 2 })
  expect(await marks(t, id)).toEqual([
    {
      season: 1,
      ranges: [
        { from: 1, to: 1 },
        { from: 3, to: 4 },
      ],
    },
  ])
  expect((await t.query(api.items.browse, { category: 'series', paginationOpts: page })).page[0]).toMatchObject({
    position: 'S1 · E1',
  })
  await expect(send(t, id, { type: 'only', episode: 0 })).rejects.toThrow('Episode')
})

test('undo reverses the latest change, and the automatic start it caused', async () => {
  const t = backend()
  const { id } = await t.mutation(api.items.create, { category: 'series', title: 'Severance' })
  await send(t, id, { type: 'through', episode: 3 })
  await send(t, id, { type: 'unmark', episode: 3 })
  await send(t, id, { type: 'undo' })
  expect(await marks(t, id)).toEqual([{ season: 1, ranges: [{ from: 1, to: 3 }] }])
  await send(t, id, { type: 'undo' })
  expect(await marks(t, id)).toEqual([])
  expect(await t.query(api.items.get, { id })).toMatchObject({ status: 'queued' })
  expect(await history(t, id)).toEqual([{ type: 'added' }])
  await send(t, id, { type: 'undo' })
})

test('a new viewing starts fresh, and undo returns to the previous one', async () => {
  const t = backend()
  const { id } = await t.mutation(api.items.create, { category: 'series', title: 'Severance' })
  await send(t, id, { type: 'through', episode: 9 })
  await send(t, id, { type: 'newViewing' })
  expect(await t.query(api.progress.viewing, { id })).toMatchObject({ number: 2, season: 1, marks: [] })
  await expect(send(t, id, { type: 'newViewing' })).rejects.toThrow('Nothing is marked')
  await send(t, id, { type: 'next' })
  expect(await marks(t, id)).toEqual([{ season: 1, ranges: [{ from: 1, to: 1 }] }])
  await send(t, id, { type: 'undo' })
  await send(t, id, { type: 'undo' })
  expect(await t.query(api.progress.viewing, { id })).toMatchObject({
    number: 1,
    marks: [{ season: 1, ranges: [{ from: 1, to: 9 }] }],
  })
})

test('anime has one season', async () => {
  const t = backend()
  const { id } = await t.mutation(api.items.create, {
    category: 'anime',
    title: 'Cowboy Bebop',
    details: { category: 'anime', totalEpisodes: 26 },
  })
  await send(t, id, { type: 'through', episode: 3 })
  await expect(send(t, id, { type: 'only', season: 2, episode: 1 })).rejects.toThrow('one season')
  expect((await t.query(api.items.browse, { category: 'anime', paginationOpts: page })).page[0]).toMatchObject({
    position: 'Ep 3/26',
  })
  const movie = await t.mutation(api.items.create, { category: 'movies', title: 'Heat' })
  await expect(send(t, movie.id, { type: 'next' })).rejects.toThrow('series and anime')
})

test('removing a series removes its viewings', async () => {
  const t = backend()
  const { id } = await t.mutation(api.items.create, { category: 'series', title: 'Severance' })
  await send(t, id, { type: 'next' })
  await t.mutation(api.items.remove, { id })
  // The query reads viewings by item id alone, so one left behind would still show here.
  expect(await t.query(api.progress.viewing, { id })).toBeNull()
})

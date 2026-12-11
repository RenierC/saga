import { beforeEach, expect, test, vi } from 'vitest'
import { api, internal } from './_generated/api'
import type { Id } from './_generated/dataModel'
import { backend } from './test.setup'
import { detailChanges } from './shared/details'

beforeEach(() => {
  vi.useFakeTimers()
  return () => vi.useRealTimers()
})

const page = { numItems: 20, cursor: null }
const arrival = {
  category: 'movies' as const,
  title: 'Arrival',
  year: 2016,
  source: { provider: 'cinemeta', id: 'tt2543164' },
  coverUrl: 'https://images.example/arrival.jpg',
}

async function history(t: ReturnType<typeof backend>, itemId: Id<'items'>) {
  const result = await t.query(api.activity.history, { itemId, paginationOpts: page })
  return result.page.map((event) => event.change).reverse()
}

test('adding the same Cinemeta result twice gives one item', async () => {
  const t = backend()
  const [first, second] = await Promise.all([
    t.mutation(api.items.create, arrival),
    t.mutation(api.items.create, arrival),
  ])
  expect(second.id).toBe(first.id)
  expect([first.created, second.created].sort()).toEqual([false, true])
  expect((await t.query(api.items.browse, { category: 'movies', paginationOpts: page })).page).toHaveLength(1)
  expect(
    await t.query(api.items.bySource, {
      category: 'movies',
      sources: [arrival.source, { provider: 'cinemeta', id: 'tt0000001' }],
    }),
  ).toEqual([{ ...arrival.source, itemId: first.id, status: 'queued', rating: null }])
})

test('two manual movies with the same title stay separate', async () => {
  const t = backend()
  const a = await t.mutation(api.items.create, { category: 'movies', title: 'Solaris' })
  const b = await t.mutation(api.items.create, { category: 'movies', title: 'Solaris' })
  expect(a.id).not.toBe(b.id)
})

test('a new provider movie keeps the picked cover and is queued with an added event', async () => {
  const t = backend()
  const { id } = await t.mutation(api.items.create, arrival)
  expect(await t.query(api.items.get, { id })).toMatchObject({
    title: 'Arrival',
    year: 2016,
    status: 'queued',
    completions: 0,
    coverUrl: arrival.coverUrl,
    coverKind: 'url',
    hasProviderCover: true,
  })
  expect(await history(t, id)).toEqual([{ type: 'added' }])
})

test('the shelf filters by status and sorts by title, rating and year', async () => {
  const t = backend()
  const make = async (title: string, year: number, rating: number | null, status: 'queued' | 'completed') => {
    const { id } = await t.mutation(api.items.create, { category: 'movies', title, year, status })
    await t.mutation(api.items.update, { id, change: { field: 'rating', value: rating } })
  }
  await make('Élan', 2001, 6, 'completed')
  await make('alien', 1979, 9, 'queued')
  await make('Brazil', 1985, null, 'completed')
  const titles = async (args: { status?: 'completed'; sort?: 'title' | 'rating' | 'year' | 'added' }) =>
    (await t.query(api.items.browse, { category: 'movies', paginationOpts: page, ...args })).page.map(
      (card) => card.title,
    )
  expect(await titles({})).toEqual(['Brazil', 'alien', 'Élan'])
  expect(await titles({ sort: 'title' })).toEqual(['alien', 'Brazil', 'Élan'])
  expect(await titles({ sort: 'rating' })).toEqual(['alien', 'Élan', 'Brazil'])
  expect(await titles({ sort: 'year' })).toEqual(['Élan', 'Brazil', 'alien'])
  expect(await titles({ status: 'completed', sort: 'title' })).toEqual(['Brazil', 'Élan'])
})

test('each personal change is one event in the item history', async () => {
  const t = backend()
  const { id } = await t.mutation(api.items.create, { category: 'movies', title: 'Heat' })
  await t.mutation(api.items.update, { id, change: { field: 'status', value: 'active' } })
  await t.mutation(api.items.update, { id, change: { field: 'rating', value: 8 } })
  await t.mutation(api.items.update, { id, change: { field: 'note', value: 'Great score' } })
  await t.mutation(api.items.update, { id, change: { field: 'revisit', value: true } })
  await t.mutation(api.items.update, { id, change: { field: 'rating', value: 8 } })
  expect(await t.query(api.items.get, { id })).toMatchObject({
    status: 'active',
    rating: 8,
    note: 'Great score',
    revisit: true,
  })
  expect(await history(t, id)).toEqual([
    { type: 'added' },
    { type: 'status', from: 'queued', to: 'active' },
    { type: 'rating', to: 8 },
    { type: 'note', action: 'added' },
  ])
})

const MINUTE = 60_000

/** Whether an uploaded file is still in storage. No query exposes storage, so this one fact is read raw. */
const inStorage = async (t: ReturnType<typeof backend>, storageId: Id<'_storage'>) =>
  (await t.run((ctx) => ctx.db.system.get('_storage', storageId))) !== null

async function writer(startAt: string) {
  vi.setSystemTime(new Date(startAt))
  const t = backend()
  const { id } = await t.mutation(api.items.create, { category: 'movies', title: 'Heat' })
  const write = async (value: string, minutesLater = 0) => {
    vi.advanceTimersByTime(minutesLater * MINUTE)
    await t.mutation(api.items.update, { id, change: { field: 'note', value } })
  }
  const notes = async () => (await history(t, id)).slice(1)
  /** Per day in Activity, how many records each title has (here the one title). */
  const counted = async () =>
    Promise.all(
      (await t.query(api.activity.days, {})).map(async ({ day }) => {
        const from = Date.parse(`${day}T00:00:00Z`)
        const { journal, additions } = await t.query(api.activity.titles, { from, to: from + 24 * 60 * MINUTE })
        return [day, [...journal, ...additions].map((title) => title.recordCount)]
      }),
    )
  return { t, id, write, notes, counted }
}

test('one writing session is one note event, however long it runs', async () => {
  const { write, notes, counted } = await writer('2026-12-10T12:00:00Z')
  await write('Great')
  await write('Great score', 9)
  await write('Great score, long', 9)
  expect(await notes()).toEqual([{ type: 'note', action: 'added' }])
  expect(await counted()).toEqual([['2026-12-10', [2]]]) // added to the library, and the note
})

test('writing again after the window is a second event', async () => {
  const { write, notes, counted } = await writer('2026-12-10T12:00:00Z')
  await write('Great score')
  await write('Great score, long', 10)
  await write('Great score, too long', 1)
  expect(await notes()).toEqual([
    { type: 'note', action: 'added' },
    { type: 'note', action: 'edited' },
  ])
  expect(await counted()).toEqual([['2026-12-10', [3]]])
})

test('clearing the note reads as removed, in the same session or a later one', async () => {
  const { write, notes } = await writer('2026-12-10T12:00:00Z')
  await write('Great score')
  await write('', 1)
  expect(await notes()).toEqual([{ type: 'note', action: 'removed' }])
  await write('Loud', 1)
  expect(await notes()).toEqual([{ type: 'note', action: 'edited' }])
  await write('', 30)
  expect(await notes()).toEqual([
    { type: 'note', action: 'edited' },
    { type: 'note', action: 'removed' },
  ])
})

test('another change in between starts a new note event', async () => {
  const { t, id, write, notes } = await writer('2026-12-10T12:00:00Z')
  await write('Great score')
  vi.advanceTimersByTime(MINUTE)
  await t.mutation(api.items.update, { id, change: { field: 'rating', value: 8 } })
  await write('Great score, long', 1)
  expect(await notes()).toEqual([
    { type: 'note', action: 'added' },
    { type: 'rating', to: 8 },
    { type: 'note', action: 'edited' },
  ])
})

test('a session that crosses midnight moves its event to the new day', async () => {
  const { write, counted } = await writer('2026-12-10T12:00:00Z')
  await write('Great score', 11 * 60 + 58) // 23:58
  await write('Great score, long', 4)
  expect(await counted()).toEqual([
    ['2026-12-10', [1]],
    ['2026-12-11', [1]],
  ])
})

test('marking a movie completed counts one completion', async () => {
  const t = backend()
  const { id } = await t.mutation(api.items.create, { category: 'movies', title: 'Heat' })
  await t.mutation(api.items.update, { id, change: { field: 'status', value: 'completed' } })
  expect(await t.query(api.items.get, { id })).toMatchObject({ status: 'completed', completions: 1 })
  expect((await history(t, id)).slice(1)).toEqual([
    { type: 'status', from: 'queued', to: 'completed' },
    { type: 'completed', count: 1 },
  ])
})

test('adding a movie as completed counts it as finished once', async () => {
  const t = backend()
  const { id } = await t.mutation(api.items.create, { category: 'movies', title: 'Heat', status: 'completed' })
  expect(await t.query(api.items.get, { id })).toMatchObject({ completions: 1 })
  expect(await history(t, id)).toEqual([{ type: 'added' }, { type: 'completed', count: 1 }])
})

test('editing details records one event, and saving unchanged details records none', async () => {
  const t = backend()
  const { id } = await t.mutation(api.items.create, { category: 'movies', title: 'Heat' })
  const edit = {
    id,
    title: 'Heat (1995)',
    year: 1995,
    description: 'A heist.',
    genres: ['Crime', ' Crime ', 'Drama'],
    details: { category: 'movies' as const, runtime: 170, director: 'Michael Mann' },
  }
  await t.mutation(api.items.editDetails, edit)
  await t.mutation(api.items.editDetails, {
    ...edit,
    details: { director: 'Michael Mann', category: 'movies' as const, runtime: 170 },
  })
  expect(await t.query(api.items.get, { id })).toMatchObject({
    title: 'Heat (1995)',
    year: 1995,
    genres: ['Crime', 'Drama'],
    details: { runtime: 170, director: 'Michael Mann' },
  })
  expect(await history(t, id)).toEqual([{ type: 'added' }, { type: 'details' }])
  await expect(t.mutation(api.items.editDetails, { ...edit, details: { category: 'games' as const } })).rejects.toThrow(
    'another category',
  )
})

test('provider details that fail validation is skipped, not fatal', async () => {
  const t = backend()
  const { id } = await t.mutation(api.items.create, { ...arrival, coverUrl: undefined })
  await t.mutation(internal.items.fillDetails, {
    id,
    found: {
      year: 1.5,
      description: 'Plot',
      coverUrl: 'http://insecure.example/p.jpg',
      details: { category: 'movies', director: 'x'.repeat(600) },
    },
  })
  expect(await t.query(api.items.get, { id })).toMatchObject({
    year: 2016,
    description: 'Plot',
    coverUrl: null,
    details: { category: 'movies' },
  })
})

test('provider details fill only empty fields', async () => {
  const t = backend()
  const { id } = await t.mutation(api.items.create, { ...arrival, coverUrl: undefined })
  await t.mutation(api.items.editDetails, {
    id,
    title: 'Arrival',
    year: 2016,
    description: 'My own summary',
    genres: [],
    details: { category: 'movies', director: 'Villeneuve' },
  })
  await t.mutation(internal.items.fillDetails, {
    id,
    found: {
      year: 2017,
      description: 'Provider plot',
      genres: ['Sci-Fi'],
      coverUrl: 'https://images.example/poster.jpg',
      details: { category: 'movies', runtime: 116, director: 'Denis Villeneuve' },
    },
  })
  expect(await t.query(api.items.get, { id })).toMatchObject({
    year: 2016,
    description: 'My own summary',
    genres: ['Sci-Fi'],
    details: { runtime: 116, director: 'Villeneuve' },
    coverUrl: 'https://images.example/poster.jpg',
    hasProviderCover: true,
  })
  expect((await t.query(api.items.get, { id }))?.enrichedAt).toEqual(expect.any(Number))
})

test('covers switch between a pasted URL, the provider artwork and none', async () => {
  const t = backend()
  const { id } = await t.mutation(api.items.create, arrival)
  await t.mutation(api.items.setCover, { id, choice: { kind: 'url', url: 'https://images.example/mine.jpg' } })
  expect(await t.query(api.items.get, { id })).toMatchObject({ coverUrl: 'https://images.example/mine.jpg' })
  await t.mutation(api.items.setCover, { id, choice: { kind: 'provider' } })
  expect(await t.query(api.items.get, { id })).toMatchObject({ coverUrl: arrival.coverUrl })
  await t.mutation(api.items.setCover, { id, choice: { kind: 'none' } })
  expect(await t.query(api.items.get, { id })).toMatchObject({ coverUrl: null, coverKind: null })
  await expect(
    t.mutation(api.items.setCover, { id, choice: { kind: 'url', url: 'http://insecure.example/a.jpg' } }),
  ).rejects.toThrow('HTTPS')
})

test('an uploaded cover is deleted when it is replaced', async () => {
  const t = backend()
  const { id } = await t.mutation(api.items.create, { category: 'movies', title: 'Heat' })
  const storageId = await t.run((ctx) => ctx.storage.store(new Blob(['jpeg'], { type: 'image/jpeg' })))
  await t.mutation(api.items.setCover, { id, choice: { kind: 'upload', storageId } })
  expect(await t.query(api.items.get, { id })).toMatchObject({ coverKind: 'upload', coverUrl: expect.any(String) })
  await t.mutation(api.items.setCover, { id, choice: { kind: 'none' } })
  expect(await inStorage(t, storageId)).toBe(false)
})

test('an upload that is not an image is rejected', async () => {
  const t = backend()
  const { id } = await t.mutation(api.items.create, { category: 'movies', title: 'Heat' })
  const storageId = await t.run((ctx) => ctx.storage.store(new Blob(['text'], { type: 'text/plain' })))
  await expect(t.mutation(api.items.setCover, { id, choice: { kind: 'upload', storageId } })).rejects.toThrow('image')
  expect(await t.query(api.items.get, { id })).toMatchObject({ coverKind: null })
})

test('removing an item deletes it with its history and uploaded cover', async () => {
  const t = backend()
  const { id } = await t.mutation(api.items.create, { category: 'movies', title: 'Heat', note: 'n' })
  const storageId = await t.run((ctx) => ctx.storage.store(new Blob(['jpeg'], { type: 'image/jpeg' })))
  await t.mutation(api.items.setCover, { id, choice: { kind: 'upload', storageId } })
  await t.mutation(api.items.update, { id, change: { field: 'rating', value: 5 } })
  await t.mutation(api.items.remove, { id })
  expect(await t.query(api.items.get, { id })).toBeNull()
  expect(await history(t, id)).toEqual([])
  expect(await inStorage(t, storageId)).toBe(false)
})

test('invalid input is rejected', async () => {
  const t = backend()
  await expect(
    t.mutation(api.items.create, { ...arrival, source: { ...arrival.source, url: 'http://imdb.example/' } }),
  ).rejects.toThrow('HTTPS')
  await expect(t.mutation(api.items.create, { category: 'movies', title: '   ' })).rejects.toThrow('Title')
  await expect(t.mutation(api.items.create, { category: 'movies', title: 'X', year: 1.5 })).rejects.toThrow('Year')
  const { id } = await t.mutation(api.items.create, { category: 'movies', title: 'X' })
  await expect(t.mutation(api.items.update, { id, change: { field: 'rating', value: 11 } })).rejects.toThrow('Rating')
})

test('a book is found by its author and starts at page zero', async () => {
  const t = backend()
  const { id } = await t.mutation(api.items.create, {
    category: 'books',
    title: 'Dune',
    details: { category: 'books', author: 'Frank Herbert' },
  })
  await t.mutation(api.items.create, { category: 'movies', title: 'Dune Part Two' })
  const found = (author: string) => t.query(api.library.search, { text: author, categories: ['books'] })
  expect((await found('herbert')).map((row) => row.id)).toEqual([id])
  expect(await t.query(api.items.get, { id })).toMatchObject({
    progress: { kind: 'page', page: 0 },
    details: { author: 'Frank Herbert' },
  })
})

test('an item in another category cannot take these details', async () => {
  const t = backend()
  await expect(
    t.mutation(api.items.create, { category: 'games', title: 'Celeste', details: { category: 'books' } }),
  ).rejects.toThrow('another category')
})

test('the provider rating is kept apart from the personal rating and never overwritten', async () => {
  const t = backend()
  const { id } = await t.mutation(api.items.create, arrival)
  await t.mutation(internal.items.fillDetails, { id, found: { providerRating: { label: 'IMDb', value: 7.9 } } })
  await t.mutation(internal.items.fillDetails, { id, found: { providerRating: { label: 'IMDb', value: 8.5 } } })
  expect(await t.query(api.items.get, { id })).toMatchObject({
    rating: null,
    providerRating: { label: 'IMDb', value: 7.9 },
  })
  await t.mutation(api.items.update, { id, change: { field: 'rating', value: 6 } })
  expect(await t.query(api.items.get, { id })).toMatchObject({
    rating: 6,
    providerRating: { label: 'IMDb', value: 7.9 },
  })
})

test('every category adds from its provider, and sources stay separate per category', async () => {
  const t = backend()
  const added = await Promise.all([
    t.mutation(api.items.create, { category: 'series', title: 'Severance', source: { provider: 'tvmaze', id: '1' } }),
    t.mutation(api.items.create, { category: 'anime', title: 'Cowboy Bebop', source: { provider: 'kitsu', id: '1' } }),
    t.mutation(api.items.create, { category: 'games', title: 'Celeste', source: { provider: 'steam', id: '504230' } }),
    t.mutation(api.items.create, {
      category: 'books',
      title: 'Dune',
      source: { provider: 'openlibrary', id: '/works/OL893415W' },
    }),
  ])
  expect(added.every((row) => row.created)).toBe(true)
  expect(
    await t.query(api.items.bySource, { category: 'series', sources: [{ provider: 'tvmaze', id: '1' }] }),
  ).toHaveLength(1)
  expect(
    await t.query(api.items.bySource, { category: 'books', sources: [{ provider: 'tvmaze', id: '1' }] }),
  ).toHaveLength(0)
})

test('Edit details saves genres in the shared vocabulary, on a manual item too', async () => {
  const t = backend()
  const { id } = await t.mutation(api.items.create, { category: 'games', title: 'Hand-entered' })
  await t.mutation(api.items.editDetails, {
    id,
    title: 'Hand-entered',
    year: null,
    description: null,
    genres: [' role-playing ', 'RPG', 'science fiction', 'Cozy'],
    details: { category: 'games' },
  })
  expect((await t.query(api.items.get, { id }))?.genres).toEqual(['RPG', 'Sci-Fi', 'Cozy'])
})

test('browse filters by genre and revisit, spans categories on All, and the facets count the shelf', async () => {
  const t = backend()
  const make = async (category: 'movies' | 'games', title: string, genres: string[], revisit: boolean) => {
    const { id } = await t.mutation(api.items.create, { category, title, status: 'completed' })
    await t.mutation(api.items.editDetails, {
      id,
      title,
      year: null,
      description: null,
      genres,
      details: { category },
    })
    if (revisit) await t.mutation(api.items.update, { id, change: { field: 'revisit', value: true } })
  }
  await make('movies', 'Alien', ['Horror', 'Sci-Fi'], true)
  await make('movies', 'Heat', ['Crime'], false)
  await make('games', 'Doom', ['Horror'], true)
  const titles = async (args: Record<string, unknown>) =>
    (await t.query(api.items.browse, { paginationOpts: page, ...args })).page.map((card) => card.title).sort()
  expect(await titles({})).toEqual(['Alien', 'Doom', 'Heat'])
  expect(await titles({ exclude: ['games'] })).toEqual(['Alien', 'Heat'])
  expect(await titles({ category: 'movies', genre: 'Horror' })).toEqual(['Alien'])
  expect(await titles({ genre: 'Horror', revisit: true, status: 'completed' })).toEqual(['Alien', 'Doom'])
  expect(await titles({ category: 'movies', revisit: true })).toEqual(['Alien'])
  const facets = await t.query(api.items.browseFacets, { category: 'movies', status: 'completed', genre: 'Horror' })
  expect(facets).toMatchObject({ total: 2, byStatus: { completed: 2 }, count: 1, withGenres: 2 })
  expect(facets.genres[0]).toEqual(['Crime', 1])
})

test('searching All ranks the best title match first, across categories', async () => {
  const t = backend()
  const add = (category: 'anime' | 'movies' | 'series' | 'games', title: string) =>
    t.mutation(api.items.create, { category, title })
  await add('anime', 'Saint Seiya: Knights of the Zodiac')
  await add('anime', 'Fist of the North Star')
  await add('movies', 'The Bad Guys')
  await add('movies', 'Arrival')
  await add('series', 'Breaking Bad')
  await add('games', 'Call of Duty: Black Ops')
  await add('games', 'Call of Duty')
  await add('series', 'Arrival of the Fittest')
  const titles = async (text: string) =>
    (await t.query(api.library.search, { text, categories: [] })).map((r) => r.title)

  expect((await titles('call of duty'))[0]).toBe('Call of Duty')
  expect(await titles('call of duty')).toEqual(['Call of Duty', 'Call of Duty: Black Ops'])
  expect((await titles('breaking bad'))[0]).toBe('Breaking Bad')
  expect((await titles('arrival'))[0]).toBe('Arrival')
  expect(await titles('of')).toEqual([])
})

// ── Find on a provider (link) ─────────────────────────────────────────────

const eldenRing = {
  title: 'ELDEN RING',
  year: 2022,
  description: 'An action RPG in the Lands Between.',
  genres: ['RPG', 'Action'],
  coverUrl: 'https://images.example/elden-ring-portrait.jpg',
  details: { category: 'games' as const, platform: 'windows' },
}
const steamSource = { provider: 'steam', id: '1245620', url: 'https://store.steampowered.com/app/1245620' }

/** A game imported without a source, with an old landscape cover and the owner's own layer on it. */
async function importedGame(t: ReturnType<typeof backend>) {
  const { id } = await t.mutation(api.items.create, {
    category: 'games',
    title: 'Elden Ring',
    year: 2022,
    status: 'active',
    note: 'Beat Margit on the fifth try.',
    coverUrl: 'https://media.rawg.io/landscape.jpg',
  })
  await t.mutation(api.items.update, { id, change: { field: 'rating', value: 9 } })
  await t.mutation(api.progress.logPlay, { id, playtimeMinutes: 600, playedOn: 'PC' })
  return id
}

test('linking an item to a provider fills empty fields and leaves the personal layer alone', async () => {
  const t = backend()
  const id = await importedGame(t)
  const before = await t.query(api.items.get, { id })
  const eventsBefore = await history(t, id)
  await t.mutation(api.items.link, { id, source: steamSource, found: eldenRing, replace: [] })
  const after = await t.query(api.items.get, { id })
  expect(after).toMatchObject({
    // filled, because they were empty
    description: eldenRing.description,
    genres: ['RPG', 'Action'],
    details: { category: 'games', platform: 'windows' },
    source: steamSource,
    hasProviderCover: true,
    // kept, because they had a value and were not chosen
    title: 'Elden Ring',
    year: 2022,
    coverUrl: 'https://media.rawg.io/landscape.jpg',
    // the personal layer, untouched
    status: before?.status,
    rating: before?.rating,
    note: before?.note,
    revisit: before?.revisit,
    completions: before?.completions,
    progress: before?.progress,
  })
  expect(await history(t, id)).toEqual([...eventsBefore, { type: 'source', provider: 'steam' }])
})

test('the provider cover and filled fields are replaced only when chosen', async () => {
  const t = backend()
  const id = await importedGame(t)
  await t.mutation(api.items.link, {
    id,
    source: steamSource,
    found: eldenRing,
    replace: ['cover', 'title'],
  })
  expect(await t.query(api.items.get, { id })).toMatchObject({
    title: 'ELDEN RING',
    coverUrl: eldenRing.coverUrl,
    coverKind: 'url',
    year: 2022,
  })
})

test('replacing an uploaded cover on link deletes the upload', async () => {
  const t = backend()
  const id = await importedGame(t)
  const storageId = await t.run((ctx) => ctx.storage.store(new Blob(['jpeg'], { type: 'image/jpeg' })))
  await t.mutation(api.items.setCover, { id, choice: { kind: 'upload', storageId } })
  await t.mutation(api.items.link, { id, source: steamSource, found: eldenRing, replace: [] })
  expect((await t.query(api.items.get, { id }))?.coverKind).toBe('upload')
  await t.mutation(api.items.link, { id, source: steamSource, found: eldenRing, replace: ['cover'] })
  expect((await t.query(api.items.get, { id }))?.coverUrl).toBe(eldenRing.coverUrl)
  expect(await inStorage(t, storageId)).toBe(false)
})

test('a source another item already has is refused, and linking moves an item off its old source', async () => {
  const t = backend()
  const { id: owner } = await t.mutation(api.items.create, {
    category: 'games',
    title: 'Elden Ring',
    source: steamSource,
  })
  const id = await importedGame(t)
  await expect(t.mutation(api.items.link, { id, source: steamSource, found: eldenRing, replace: [] })).rejects.toThrow(
    'already has this source',
  )
  await t.mutation(api.items.link, {
    id: owner,
    source: { provider: 'wikidata', id: 'Q64826862' },
    found: { title: 'Elden Ring' },
    replace: [],
  })
  await t.mutation(api.items.link, { id, source: steamSource, found: eldenRing, replace: [] })
  expect(
    await t.query(api.items.bySource, {
      category: 'games',
      sources: [
        { provider: 'steam', id: '1245620' },
        { provider: 'wikidata', id: 'Q64826862' },
      ],
    }),
  ).toEqual([
    expect.objectContaining({ provider: 'steam', itemId: id }),
    expect.objectContaining({ provider: 'wikidata', itemId: owner }),
  ])
})

// ── Refresh details (refill blanks of a linked item) ────────────────────────

test('refreshing fills only blanks, says what it filled, and writes one details event', async () => {
  const t = backend()
  const { id } = await t.mutation(api.items.create, { ...arrival, coverUrl: undefined })
  await t.mutation(api.items.editDetails, {
    id,
    title: 'Arrival',
    year: 2016,
    description: 'My own summary',
    genres: [],
    details: { category: 'movies', director: 'Villeneuve' },
  })
  const before = await t.query(api.items.get, { id })
  const eventsBefore = await history(t, id)
  const refresh = (found: object) => t.mutation(internal.items.refreshDetails, { id, found })
  const found = {
    year: 2017,
    description: 'Provider plot',
    genres: ['Sci-Fi'],
    coverUrl: 'https://images.example/poster.jpg',
    details: { category: 'movies' as const, runtime: 116, director: 'Denis Villeneuve' },
  }
  expect(await refresh(found)).toEqual(['cover', 'genres', 'runtime'])
  expect(await t.query(api.items.get, { id })).toMatchObject({
    year: 2016,
    description: 'My own summary',
    genres: ['Sci-Fi'],
    details: { runtime: 116, director: 'Villeneuve' },
    status: before?.status,
    note: before?.note,
    rating: before?.rating,
  })
  expect(await history(t, id)).toEqual([...eventsBefore, { type: 'details' }])
  // Nothing left to fill: no change and no new event.
  expect(await refresh(found)).toEqual([])
  expect(await history(t, id)).toEqual([...eventsBefore, { type: 'details' }])
})

test('a provider with nothing new leaves the item and its History alone', async () => {
  const t = backend()
  const { id } = await t.mutation(api.items.create, { ...arrival, coverUrl: undefined })
  const eventsBefore = await history(t, id)
  expect(await t.mutation(internal.items.refreshDetails, { id, found: { genres: [] } })).toEqual([])
  expect(await history(t, id)).toEqual(eventsBefore)
})

// ── One details merge: the link preview is what the link applies ────────────

type Found = Parameters<typeof detailChanges>[1]
const BASICS = ['cover', 'title', 'year', 'description', 'genres'] as const

/** What the item shows for a field, as the preview names it: a basic or a details key. */
function shown(item: NonNullable<Awaited<ReturnType<typeof getItem>>>, field: string) {
  if (field === 'cover') return item.coverUrl
  if ((BASICS as readonly string[]).includes(field)) return item[field as 'title' | 'year' | 'description' | 'genres']
  return (item.details as Record<string, unknown>)[field] ?? null
}
const getItem = (t: ReturnType<typeof backend>, id: Id<'items'>) => t.query(api.items.get, { id })

const kenLiu = {
  title: 'The Paper Menagerie',
  year: 2016,
  description: 'Stories.',
  genres: ['science fiction', 'Fantasy'],
  coverUrl: 'https://covers.example/menagerie.jpg',
  details: { category: 'books' as const, author: 'Ken Liu', publisher: 'Saga Press', totalPages: 450 },
}

/** Items, what a provider found for them, and the fields a link replaces: shared by link and Refresh. */
const MERGES: [string, (t: ReturnType<typeof backend>) => Promise<Id<'items'>>, Found, string[]][] = [
  ['an imported game, taking only blanks', importedGame, eldenRing, []],
  ['an imported game, replacing its cover and title', importedGame, eldenRing, ['cover', 'title']],
  [
    'a book with an edited author and genres, replacing genres but not the author',
    async (t) => {
      const { id } = await t.mutation(api.items.create, { category: 'books', title: 'The paper menagerie' })
      await t.mutation(api.items.editDetails, {
        id,
        title: 'The paper menagerie',
        year: null,
        description: null,
        genres: ['Short Stories'],
        details: { category: 'books', author: 'Liu' },
      })
      return id
    },
    kenLiu,
    ['genres', 'author', 'isbn'],
  ],
  [
    'a movie whose provider repeats its year and sends one detail too long',
    async (t) => (await t.mutation(api.items.create, { ...arrival, coverUrl: undefined })).id,
    {
      title: 'Arrival',
      year: 2016,
      description: '  ',
      coverUrl: 'http://insecure.example/arrival.jpg',
      details: { category: 'movies', runtime: 116, director: 'x'.repeat(600) },
    },
    ['year', 'cover', 'runtime'],
  ],
  [
    'a manual game with an uploaded cover, replacing it',
    async (t) => {
      const { id } = await t.mutation(api.items.create, { category: 'games', title: 'Elden Ring', year: 2021 })
      const storageId = await t.run((ctx) => ctx.storage.store(new Blob(['jpeg'], { type: 'image/jpeg' })))
      await t.mutation(api.items.setCover, { id, choice: { kind: 'upload', storageId } })
      return id
    },
    eldenRing,
    ['cover', 'year', 'platform'],
  ],
]

test.each(MERGES)('link preview = applied: %s', async (_name, setup, found, replace) => {
  const t = backend()
  const id = await setup(t)
  const before = (await getItem(t, id))!
  const preview = detailChanges(before, found)
  await t.mutation(api.items.link, { id, source: steamSource, found: { title: before.title, ...found }, replace })
  const after = (await getItem(t, id))!
  const fields = [...BASICS, ...Object.keys(found.details ?? {}).filter((key) => key !== 'category')]
  for (const field of fields) {
    const change = preview.find((row) => row.field === field)
    const taken = change && (change.mine === null || replace.includes(field))
    expect([field, shown(after, field)]).toEqual([field, taken ? change.theirs : shown(before, field)])
  }
})

// Refresh has no preview step: it fills only blanks and says which. What it says is the link preview's "Adds"
// rows, and those are exactly the fields that change.
test.each(MERGES)('refresh preview = applied: %s', async (_name, setup, { title: _title, ...found }) => {
  // A refresh keeps the title: only a link takes the provider's.
  const t = backend()
  const id = await setup(t)
  const before = (await getItem(t, id))!
  const adds = detailChanges(before, found).filter((change) => change.mine === null)
  const filled = await t.mutation(internal.items.refreshDetails, { id, found })
  // 'rating' is the provider's score, which a refresh also reports; the preview's rows are details only.
  expect(filled.filter((field) => field !== 'rating').sort()).toEqual(adds.map((change) => change.field).sort())
  const after = (await getItem(t, id))!
  const fields = [...BASICS, ...Object.keys(found.details ?? {}).filter((key) => key !== 'category')]
  for (const field of fields) {
    const add = adds.find((change) => change.field === field)
    expect([field, shown(after, field)]).toEqual([field, add ? add.theirs : shown(before, field)])
  }
})

test('a link takes each provider detail on its own: one that fails validation leaves the rest', async () => {
  const t = backend()
  const { id } = await t.mutation(api.items.create, { ...arrival, coverUrl: undefined })
  const found = { title: 'Arrival', details: { category: 'movies' as const, runtime: 116, director: 'x'.repeat(600) } }
  expect(detailChanges((await getItem(t, id))!, found)).toEqual([{ field: 'runtime', mine: null, theirs: 116 }])
  await t.mutation(api.items.link, { id, source: arrival.source, found, replace: [] })
  expect((await getItem(t, id))?.details).toEqual({ category: 'movies', runtime: 116 })
})

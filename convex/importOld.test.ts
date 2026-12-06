import { expect, test } from 'vitest'
import { api, internal } from './_generated/api'
import type { OldItem } from './importOld'
import { backend } from './test.setup'

const day = (n: number) => Date.UTC(2026, 6, n)

function old(overrides: Partial<OldItem>): OldItem {
  return {
    category: 'movies',
    title: 'Arrival',
    status: 'watchlist',
    notes: '',
    rating: null,
    count: 0,
    revisit: null,
    year: 2016,
    coverUrl: null,
    createdAt: day(1),
    updatedAt: day(1),
    source: null,
    description: null,
    genres: [],
    position: null,
    activity: [],
    ...overrides,
  }
}

const row = (type: string, at: number, payload: object = {}) => ({ type, at, payload: JSON.stringify(payload) })

test('a finished movie keeps its dates, count, rating, note and history', async () => {
  const t = backend()
  await t.mutation(internal.importOld.batch, {
    items: [
      old({
        status: 'completed',
        notes: 'Loved the score.',
        rating: 8,
        count: 2,
        revisit: 1,
        updatedAt: day(5),
        source: { provider: 'cinemeta', id: 'tt2543164', url: 'https://www.imdb.com/title/tt2543164/' },
        coverUrl: 'https://images.example/arrival.jpg',
        genres: ['Drama', 'Science Fiction'],
        imdbRating: 7.9,
        runtime: 116,
        activity: [
          row('completed', day(3)),
          row('status_changed', day(3), { from: 'watchlist', to: 'completed' }),
          row('rated', day(4), { rating: 8 }),
          row('note_added', day(4)),
          row('revisit_toggled', day(4), { revisit: true }),
        ],
      }),
    ],
  })
  const [item] = await t.run((ctx) => ctx.db.query('items').collect())
  expect(item).toMatchObject({
    status: 'completed',
    rating: 8,
    note: 'Loved the score.',
    revisit: true,
    completions: 2,
    addedAt: day(1),
    updatedAt: day(5),
    sourceKey: 'movies:cinemeta:tt2543164',
    cover: { kind: 'url', url: 'https://images.example/arrival.jpg' },
    providerRating: { label: 'IMDb', value: 7.9 },
    details: { category: 'movies', runtime: 116 },
  })
  const events = await t.run((ctx) => ctx.db.query('events').collect())
  expect(events.map((event) => [event.at, event.change])).toEqual([
    [day(1), { type: 'added' }],
    [day(3), { type: 'completed', count: 2 }],
    [day(3), { type: 'status', from: 'queued', to: 'completed' }],
    [day(4), { type: 'rating', to: 8 }],
    [day(4), { type: 'note', action: 'added' }],
  ])
})

test('a series keeps the episodes marked in every season, ending where the old app stood', async () => {
  const t = backend()
  await t.mutation(internal.importOld.batch, {
    items: [
      old({
        category: 'series',
        title: 'Invincible',
        status: 'in_progress',
        position: { season: 3, episode: 2 },
        activity: [
          row('progressed', day(2), { season: 1, episode: 8 }),
          row('progressed', day(3), { season: 2, episode: 4 }),
          row('progressed', day(4), { season: 2, episode: 3 }),
          row('progressed', day(5), { season: 3, episode: 1 }),
        ],
      }),
    ],
  })
  const [viewing] = await t.run((ctx) => ctx.db.query('viewings').collect())
  expect(viewing).toMatchObject({
    number: 1,
    startedAt: day(2),
    endedAt: null,
    season: 3,
    marks: [
      { season: 1, ranges: [{ from: 1, to: 8 }] },
      { season: 2, ranges: [{ from: 1, to: 3 }] },
      { season: 3, ranges: [{ from: 1, to: 2 }] },
    ],
  })
  const changes = (await t.run((ctx) => ctx.db.query('events').collect())).map((event) => event.change)
  expect(changes).toContainEqual({
    type: 'episodes',
    viewing: 1,
    season: 2,
    added: [],
    removed: [{ from: 4, to: 4 }],
  })
})

test('an untouched queued anime gets no viewing, and a second item with the same source keeps none', async () => {
  const t = backend()
  const kitsu = { provider: 'kitsu', id: '306' }
  const report = await t.mutation(internal.importOld.batch, {
    items: [
      old({ category: 'anime', title: 'Serial Experiments Lain', source: kitsu, position: { season: 1, episode: 1 } }),
      old({ category: 'anime', title: 'Lain (duplicate)', source: kitsu, status: 'dropped', position: null }),
    ],
  })
  expect(report).toMatchObject({ items: 2, viewings: 0 })
  expect(report.sourceDropped).toHaveLength(1)
  expect(await t.query(internal.importOld.counts, {})).toMatchObject({ anime: 2, movies: 0 })
  const items = await t.run((ctx) => ctx.db.query('items').collect())
  expect(items.map((item) => [item.status, item.sourceKey])).toEqual([
    ['queued', 'anime:kitsu:306'],
    ['dropped', null],
  ])
})

test('an untoggled "no" stays undecided, logged finishes are counted, and unmarked episodes keep their viewing', async () => {
  const t = backend()
  await t.mutation(internal.importOld.batch, {
    items: [
      old({ title: 'Default zero', revisit: 0 }),
      old({ title: 'Said no', revisit: 0, activity: [row('revisit_toggled', day(2), { revisit: false })] }),
      old({
        title: 'Logged twice',
        status: 'completed',
        activity: [row('completed', day(2)), row('completed', day(3))],
      }),
      old({
        category: 'anime',
        title: 'Unmarked',
        activity: [row('progressed', day(2), { episode: 3 }), row('progressed', day(3), { episode: 0 })],
      }),
    ],
  })
  const items = await t.run((ctx) => ctx.db.query('items').collect())
  expect(items.map((item) => [item.title, item.revisit, item.completions])).toEqual([
    ['Default zero', null, 0],
    ['Said no', false, 0],
    ['Logged twice', null, 2],
    ['Unmarked', null, 0],
  ])
  const viewings = await t.run((ctx) => ctx.db.query('viewings').collect())
  expect(viewings).toMatchObject([{ itemId: items[3]._id, number: 1, season: 1, marks: [] }])
})

test('the clean-up turns imported synopsis markup into plain text and leaves clean ones alone', async () => {
  const t = backend()
  await t.mutation(internal.importOld.batch, {
    items: [
      old({ title: 'Marked up', description: 'One.<br><br>Two <i>words</i> &amp; more.' }),
      old({ title: 'Plain', description: 'Nothing to change: 3 < 4.\n\nStill one line.' }),
    ],
  })
  expect(await t.mutation(internal.importOld.cleanSynopses, { cursor: null })).toMatchObject({ done: true })
  const items = await t.run((ctx) => ctx.db.query('items').collect())
  expect(items.map((item) => item.description)).toEqual([
    'One.\n\nTwo words & more.',
    'Nothing to change: 3 < 4.\n\nStill one line.',
  ])
})

test('dropping the clean-up History keeps older events and the item state', async () => {
  const t = backend()
  await t.mutation(internal.importOld.batch, { items: [old({ title: 'Old one' })] })
  const [item] = await t.run((ctx) => ctx.db.query('items').collect())
  const since = Date.now()
  await t.mutation(api.items.update, { id: item._id, change: { field: 'rating', value: 8 } })
  expect(await t.mutation(internal.importOld.dropEventsSince, { since })).toBe(1)
  expect(await t.mutation(internal.importOld.dropEventsSince, { since })).toBe(0)
  const events = await t.run((ctx) => ctx.db.query('events').collect())
  expect(events.map((event) => event.change.type)).toEqual(['added'])
  expect((await t.run((ctx) => ctx.db.get(item._id)))?.rating).toBe(8)
})

import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { api, internal } from './_generated/api'
import { backend } from './test.setup'
import { seed } from './demoSeed'
import { localDay } from './model/days'

const ZONE = 'Europe/Amsterdam'
const NOW = Date.parse('2027-03-30T09:00:00Z') // the morning after the clocks went forward in Amsterdam

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

/** A demo deployment as it runs: it starts empty, the first reset seeds it, then visitors use it. */
async function demoLibrary() {
  vi.stubEnv('SAGA_DEMO', '1')
  const t = backend()
  await t.mutation(api.settings.captureTimeZone, { timeZone: ZONE })
  await t.mutation(internal.demo.reset, {})
  return t
}

const titles = async (t: ReturnType<typeof backend>) =>
  (await t.run((ctx) => ctx.db.query('items').collect())).map((item) => item.title).sort()

/** The rollup as Activity reads it, in a stable order. */
const rollup = async (t: ReturnType<typeof backend>) =>
  (await t.query(api.activity.days, {}))
    .map((row) => ({ ...row, touched: [...row.touched].sort() }))
    .sort((a, b) => a.day.localeCompare(b.day))

test('the seed is a demo-sized library across all five categories', () => {
  expect(seed.items.length).toBeGreaterThanOrEqual(40)
  expect(new Set(seed.items.map((item) => item.category))).toEqual(
    new Set(['movies', 'series', 'anime', 'books', 'games']),
  )
  expect(seed.items.every((item) => item.cover === null || item.cover.kind === 'url')).toBe(true)
})

test('the reset replaces whatever visitors did with the seed, files included, and keeps the time zone', async () => {
  const t = await demoLibrary()
  await t.mutation(api.items.create, { category: 'games', title: 'Left by a visitor' })
  await t.run((ctx) => ctx.storage.store(new Blob(['not a cover'])))

  await t.mutation(internal.demo.reset, {})

  expect(await titles(t)).toEqual(seed.items.map((item) => item.title).sort())
  expect(await t.run((ctx) => ctx.db.system.query('_storage').collect())).toEqual([])
  expect(await t.run((ctx) => ctx.db.query('events').collect())).toHaveLength(seed.events.length)
  expect(await t.query(api.settings.get, {})).toEqual({ timeZone: ZONE })
})

test('the reset moves every date by the same whole number of local days, ending today', async () => {
  const t = await demoLibrary()
  await t.mutation(internal.demo.reset, {})
  const events = await t.run((ctx) => ctx.db.query('events').withIndex('by_at').collect())

  const newest = Math.max(...events.map((event) => event.at))
  expect(newest).toBeLessThanOrEqual(NOW)
  expect([localDay(NOW, ZONE), localDay(NOW - 86_400_000, ZONE)]).toContain(localDay(newest, ZONE))

  // The seed's events in order against the loaded ones: each day moved by the same count of calendar days, across
  // the daylight saving change in between.
  const dayNumber = (at: number) => Date.parse(localDay(at, ZONE)) / 86_400_000
  const byAt = [...seed.events].sort((a, b) => a.at - b.at)
  const shifts = new Set(
    byAt.flatMap((event, i) => (event.precision ? [] : [dayNumber(events[i]!.at) - dayNumber(event.at)])),
  )
  expect(shifts.size).toBe(1)
  expect([...shifts][0]).toBeGreaterThan(0)

  const items = await t.run((ctx) => ctx.db.query('items').collect())
  expect(items.every((item) => item.addedAt <= NOW && item.updatedAt <= NOW)).toBe(true)
})

test('after a reset the Activity rollup is what a recount from the events gives', async () => {
  const t = await demoLibrary()
  await t.mutation(internal.demo.reset, {})
  const loaded = await rollup(t)
  expect(loaded.length).toBeGreaterThan(30)

  let cursor: string | null = null
  for (;;) {
    const page: { cursor: string; done: boolean } = await t.mutation(internal.activity.backfillDays, {
      cursor,
      numItems: 500,
    })
    if (page.done) break
    cursor = page.cursor
  }
  expect(await rollup(t)).toEqual(loaded)
})

test('a library too big for one pass is reset over several', async () => {
  const t = await demoLibrary()
  await t.run(async (ctx) => {
    for (let i = 0; i < 4500; i++) await ctx.db.insert('settings', { timeZone: ZONE })
  })
  await t.mutation(internal.demo.reset, {})
  await t.finishAllScheduledFunctions(vi.runAllTimers)
  expect(await titles(t)).toHaveLength(seed.items.length)
  expect(await t.run((ctx) => ctx.db.query('settings').collect())).toHaveLength(1)
})

test('cover uploads are refused in the demo; a pasted link still works', async () => {
  const t = await demoLibrary()
  expect(await t.query(api.demo.mode, {})).toBe(true)
  const { id } = await t.mutation(api.items.create, { category: 'books', title: 'Piranesi' })
  await expect(t.mutation(api.items.generateCoverUploadUrl, {})).rejects.toThrow(/turned off in the demo/)
  const storageId = await t.run((ctx) => ctx.storage.store(new Blob(['x'], { type: 'image/png' })))
  await expect(t.mutation(api.items.setCover, { id, choice: { kind: 'upload', storageId } })).rejects.toThrow(
    /turned off in the demo/,
  )
  await t.mutation(api.items.setCover, { id, choice: { kind: 'url', url: 'https://example.com/cover.jpg' } })
  expect(await t.query(api.items.get, { id })).toMatchObject({ coverUrl: 'https://example.com/cover.jpg' })
})

test('without demo mode nothing changes: no banner, uploads work and the reset leaves the library alone', async () => {
  const t = backend()
  expect(await t.query(api.demo.mode, {})).toBe(false)
  await t.mutation(api.items.create, { category: 'games', title: 'Hades' })
  await expect(t.mutation(api.items.generateCoverUploadUrl, {})).resolves.toEqual(expect.any(String))
  await t.mutation(internal.demo.reset, {})
  expect(await titles(t)).toEqual(['Hades'])
})

test('demo mode switched on for a real library by mistake refuses to wipe it', async () => {
  const t = backend()
  await t.mutation(api.settings.captureTimeZone, { timeZone: ZONE })
  await t.mutation(api.items.create, { category: 'games', title: 'Hades' })
  vi.stubEnv('SAGA_DEMO', '1')
  await expect(t.mutation(internal.demo.reset, {})).rejects.toThrow(/Refusing to reset/)
  expect(await titles(t)).toEqual(['Hades'])
})

test('free text has length limits everywhere', async () => {
  const t = backend()
  const long = (n: number) => 'x'.repeat(n)
  await expect(t.mutation(api.items.create, { category: 'movies', title: long(501) })).rejects.toThrow(/Title/)
  await expect(
    t.mutation(api.items.create, { category: 'movies', title: 'Arrival', note: long(20_001) }),
  ).rejects.toThrow(/Note/)
  const { id } = await t.mutation(api.items.create, { category: 'movies', title: 'Arrival' })
  await expect(t.mutation(api.items.update, { id, change: { field: 'note', value: long(20_001) } })).rejects.toThrow(
    /Note/,
  )
  await expect(
    t.mutation(api.items.editDetails, {
      id,
      title: 'Arrival',
      year: 2016,
      description: long(10_001),
      genres: [],
      details: { category: 'movies' },
    }),
  ).rejects.toThrow(/Description/)
  await expect(
    t.mutation(api.items.editDetails, {
      id,
      title: 'Arrival',
      year: 2016,
      description: null,
      genres: [],
      details: { category: 'movies', director: long(501) },
    }),
  ).rejects.toThrow(/director/)
  await expect(t.mutation(api.settings.captureTimeZone, { timeZone: long(101) })).rejects.toThrow(/time zone/)
})

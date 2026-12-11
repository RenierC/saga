import { beforeEach, expect, test, vi } from 'vitest'
import { api, internal } from './_generated/api'
import type { Id } from './_generated/dataModel'
import { backend } from './test.setup'

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-10T12:00:00Z'))
  return () => vi.useRealTimers()
})

const local = (iso: string) => Date.parse(`${iso}T00:00:00+02:00`) // Europe/Amsterdam in summer
const YEAR_2019 = { from: Date.parse('2019-01-01T00:00:00+01:00'), to: Date.parse('2020-01-01T00:00:00+01:00') }
const MAY_2019 = { from: local('2019-05-01'), to: local('2019-06-01') }
const WEEK_OF_MAY_1 = { from: Date.parse('2019-04-29T00:00:00+02:00'), to: local('2019-05-06') }

async function library() {
  const t = backend()
  await t.mutation(api.settings.captureTimeZone, { timeZone: 'Europe/Amsterdam' })
  const game = await t.mutation(api.items.create, { category: 'games', title: 'Hades' })
  return { t, id: game.id }
}

const finishedOn = (days: { day: string; finished: number }[]) =>
  days.filter((row) => row.finished).map((row) => row.day)

test('a finish known to the day lands on that day', async () => {
  const { t, id } = await library()
  await t.mutation(api.progress.logDate, { id, milestone: 'finished', on: '2019-05-04' })
  expect(finishedOn(await t.query(api.activity.days, MAY_2019))).toEqual(['2019-05-04'])
  const { journal } = await t.query(api.activity.titles, { from: local('2019-05-04'), to: local('2019-05-05') })
  expect(journal.map((title) => title.title)).toEqual(['Hades'])
})

test('a finish known to the month counts in that month but on no day, and not in a week', async () => {
  const { t, id } = await library()
  await t.mutation(api.progress.logDate, { id, milestone: 'finished', on: '2019-05' })
  expect(finishedOn(await t.query(api.activity.days, MAY_2019))).toEqual(['2019-05'])
  expect(finishedOn(await t.query(api.activity.days, YEAR_2019))).toEqual(['2019-05'])
  expect(finishedOn(await t.query(api.activity.days, WEEK_OF_MAY_1))).toEqual([])
  expect((await t.query(api.activity.titles, MAY_2019)).journal.map((title) => title.title)).toEqual(['Hades'])
  expect((await t.query(api.activity.titles, WEEK_OF_MAY_1)).journal).toEqual([])
})

test('a finish known only to the year counts in the year’s totals but not in any month or on a day', async () => {
  const { t, id } = await library()
  await t.mutation(api.progress.logDate, { id, milestone: 'finished', on: '2019' })
  expect(finishedOn(await t.query(api.activity.days, YEAR_2019))).toEqual(['2019'])
  expect(finishedOn(await t.query(api.activity.days, {}))).toEqual(['2019'])
  const january = { from: Date.parse('2019-01-01T00:00:00+01:00'), to: Date.parse('2019-02-01T00:00:00+01:00') }
  expect(await t.query(api.activity.days, january)).toEqual([])
  expect((await t.query(api.activity.titles, january)).journal).toEqual([])
  const yearOnly = await t.query(api.activity.titles, { ...YEAR_2019, yearOnly: true })
  expect(yearOnly.journal[0]?.records.map((record) => record.precision)).toEqual(['year', 'year'])
})

test('a finish on a queued item completes it as of that date; a later status stays', async () => {
  const { t, id } = await library()
  await t.mutation(api.progress.logDate, { id, milestone: 'finished', on: '2019-05-04' })
  expect(await t.query(api.items.get, { id })).toMatchObject({ status: 'completed', completions: 1 })
  const events = (await t.query(api.activity.history, { itemId: id, paginationOpts: page })).page
  const status = events.find((event) => event.change.type === 'status')
  expect(status?.change).toEqual({ type: 'status', from: 'queued', to: 'completed' })
  expect(status?.at).toBe(events.find((event) => event.change.type === 'completed')?.at)

  await t.mutation(api.items.update, { id, change: { field: 'status', value: 'active' } })
  await t.mutation(api.progress.logDate, { id, milestone: 'finished', on: '2018' })
  expect(await t.query(api.items.get, { id })).toMatchObject({ status: 'active', completions: 2 })
})

test('a start then a finish, logged in that order, leaves the item completed', async () => {
  const { t, id } = await library()
  await t.mutation(api.progress.logDate, { id, milestone: 'started', on: '2026-11-11' })
  await t.mutation(api.progress.logDate, { id, milestone: 'finished', on: '2026-11-13' })
  expect(await t.query(api.items.get, { id })).toMatchObject({ status: 'completed', completions: 1 })
  const statuses = (await t.query(api.activity.history, { itemId: id, paginationOpts: page })).page
    .filter((event) => event.change.type === 'status')
    .map((event) => event.change)
  expect(statuses).toEqual([
    { type: 'status', from: 'active', to: 'completed' },
    { type: 'status', from: 'queued', to: 'active' },
  ])
})

test('finishes are numbered in date order, whenever they were entered', async () => {
  const { t, id } = await library()
  await t.mutation(api.progress.logCompletion, { id })
  await t.mutation(api.progress.logDate, { id, milestone: 'finished', on: '2019-05' })
  const finishes = (await t.query(api.activity.history, { itemId: id, paginationOpts: page })).page.filter(
    (event) => event.change.type === 'completed',
  )
  expect(finishes.map((event) => [new Date(event.at).getUTCFullYear(), event.change])).toEqual([
    [2026, { type: 'completed', count: 2 }],
    [2019, { type: 'completed', count: 1 }],
  ])
})

test('a start on a queued item makes it active then; on a finished one it is a start of its own', async () => {
  const { t, id } = await library()
  await t.mutation(api.progress.logDate, { id, milestone: 'started', on: '2019-04-20' })
  expect(await t.query(api.items.get, { id })).toMatchObject({ status: 'active' })
  const done = await t.mutation(api.items.create, { category: 'games', title: 'Celeste', status: 'completed' })
  await t.mutation(api.progress.logDate, { id: done.id, milestone: 'started', on: '2018' })
  const latest = (await t.query(api.activity.history, { itemId: done.id, paginationOpts: page })).page.at(-1)
  expect(latest).toMatchObject({ change: { type: 'started' }, precision: 'year' })
  expect(await t.query(api.items.get, { id: done.id })).toMatchObject({ status: 'completed' })
})

test.each([
  ['19-05-04', 'A date is YYYY-MM-DD'],
  ['2019-5-4', 'A date is YYYY-MM-DD'],
  ['2019-13', 'Month must be'],
  ['2019-02-30', 'not a real date'],
  ['1899', 'Dates start in 1900'],
  ['2026-12-11', 'in the future'],
  ['2027', 'in the future'],
])('a past date of %s is refused', async (on, message) => {
  const { t, id } = await library()
  await expect(t.mutation(api.progress.logDate, { id, milestone: 'finished', on })).rejects.toThrow(message)
})

test('today and this month are allowed', async () => {
  const { t, id } = await library()
  await t.mutation(api.progress.logDate, { id, milestone: 'started', on: '2026-12-10' })
  await t.mutation(api.progress.logDate, { id, milestone: 'finished', on: '2026-12' })
  expect(await t.query(api.items.get, { id })).toMatchObject({ status: 'active', completions: 1 })
})

test('events from before past dates read as known to the day and entered when they happened', async () => {
  const { t, id } = await library()
  // As the library stores them: no precision and no entry time.
  await t.run(async (ctx) => {
    await ctx.db.insert('events', {
      itemId: id as Id<'items'>,
      category: 'games',
      at: Date.parse('2024-03-02T20:00:00+01:00'),
      change: { type: 'completed', count: 1 },
    })
  })
  for (let cursor: string | null = null, done = false; !done;) {
    const result: { cursor: string; done: boolean } = await t.mutation(internal.activity.backfillDays, {
      cursor,
      numItems: 50,
    })
    ;({ cursor, done } = result)
  }
  const march = { from: Date.parse('2024-03-01T00:00:00+01:00'), to: Date.parse('2024-04-01T00:00:00+01:00') }
  expect(finishedOn(await t.query(api.activity.days, march))).toEqual(['2024-03-02'])
  const old = (await t.query(api.activity.history, { itemId: id, paginationOpts: page })).page.at(-1)!
  expect(old.precision).toBeUndefined()
  // A past finish logged now numbers after it.
  await t.mutation(api.progress.logDate, { id, milestone: 'finished', on: '2025' })
  expect((await t.query(api.items.get, { id }))?.completions).toBe(2)
})

const page = { numItems: 50, cursor: null }

test('on an item finished on unknown dates, a finished date dates one of those instead of adding one', async () => {
  const { t } = await library()
  const imported = await t.mutation(api.items.create, { category: 'games', title: 'Portal', status: 'completed' })
  await t.run(async (ctx) => {
    for (const event of await ctx.db.query('events').collect())
      if (event.itemId === imported.id && event.change.type === 'completed') await ctx.db.delete('events', event._id)
  })
  await t.mutation(api.progress.logDate, { id: imported.id, milestone: 'finished', on: '2011' })
  expect(await t.query(api.items.get, { id: imported.id })).toMatchObject({ completions: 1 })
  await t.mutation(api.progress.logDate, { id: imported.id, milestone: 'finished', on: '2012' })
  expect(await t.query(api.items.get, { id: imported.id })).toMatchObject({ completions: 2 })
})

const historyOf = async (t: Awaited<ReturnType<typeof library>>['t'], id: string) =>
  (await t.query(api.activity.history, { itemId: id as Id<'items'>, paginationOpts: page })).page

test('removing a logged finish takes it out of History and Activity and puts the status back', async () => {
  const { t, id } = await library()
  await t.mutation(api.progress.logDate, { id, milestone: 'finished', on: '2019-05-04' })
  const finish = (await historyOf(t, id)).find((event) => event.change.type === 'completed')!
  await t.mutation(api.progress.removeDate, { id, eventId: finish._id })
  expect(await t.query(api.items.get, { id })).toMatchObject({ status: 'queued', completions: 0 })
  expect((await historyOf(t, id)).map((event) => event.change.type)).toEqual(['added'])
  expect(await t.query(api.activity.days, MAY_2019)).toEqual([])
})

test('removing one of two finishes renumbers the other and keeps the item completed', async () => {
  const { t, id } = await library()
  await t.mutation(api.progress.logDate, { id, milestone: 'finished', on: '2019' })
  await t.mutation(api.progress.logDate, { id, milestone: 'finished', on: '2021-03' })
  const first = (await historyOf(t, id)).find(
    (event) => event.precision === 'year' && event.change.type === 'completed',
  )!
  await t.mutation(api.progress.removeDate, { id, eventId: first._id })
  expect(await t.query(api.items.get, { id })).toMatchObject({ status: 'completed', completions: 1 })
  const finishes = (await historyOf(t, id)).filter((event) => event.change.type === 'completed')
  expect(finishes.map((event) => event.change)).toEqual([{ type: 'completed', count: 1 }])
})

test('removing a logged start sends a queued item back to the queue; a later status stays', async () => {
  const { t, id } = await library()
  await t.mutation(api.progress.logDate, { id, milestone: 'started', on: '2019-04-20' })
  const start = (await historyOf(t, id)).find((event) => event.change.type === 'status')!
  await t.mutation(api.progress.logDate, { id, milestone: 'finished', on: '2019-05-04' })
  await t.mutation(api.progress.removeDate, { id, eventId: start._id })
  expect(await t.query(api.items.get, { id })).toMatchObject({ status: 'completed', completions: 1 })
  expect((await historyOf(t, id)).some((event) => event._id === start._id)).toBe(false)
})

test('only a start or a finish of this item can be removed', async () => {
  const { t, id } = await library()
  const added = (await historyOf(t, id))[0]!
  await expect(t.mutation(api.progress.removeDate, { id, eventId: added._id })).rejects.toThrow('Only a start or')
  const other = await t.mutation(api.items.create, { category: 'games', title: 'Celeste', status: 'completed' })
  const finish = (await historyOf(t, other.id)).find((event) => event.change.type === 'completed')!
  await expect(t.mutation(api.progress.removeDate, { id, eventId: finish._id })).rejects.toThrow('Only a start or')
})

test('a finish completes an item whose status was set before its local noon, and not one set after', async () => {
  for (const [hour, status] of [
    ['08:00', 'completed'],
    ['18:00', 'active'],
  ] as const) {
    vi.setSystemTime(Date.parse(`2019-05-04T${hour}:00+02:00`))
    const { t, id } = await library()
    await t.mutation(api.items.update, { id, change: { field: 'status', value: 'active' } })
    vi.setSystemTime(new Date('2026-12-10T12:00:00Z'))
    await t.mutation(api.progress.logDate, { id, milestone: 'finished', on: '2019-05-04' })
    expect(await t.query(api.items.get, { id })).toMatchObject({ status, completions: 1 })
  }
})

test.each([
  ['2019-05', MAY_2019],
  ['2019', YEAR_2019],
])('removing a finish known to %s takes its row out of Activity', async (on, period) => {
  const { t, id } = await library()
  await t.mutation(api.progress.logDate, { id, milestone: 'finished', on })
  expect(finishedOn(await t.query(api.activity.days, period))).toEqual([on])
  const finish = (await historyOf(t, id)).find((event) => event.change.type === 'completed')!
  await t.mutation(api.progress.removeDate, { id, eventId: finish._id })
  expect(await t.query(api.activity.days, period)).toEqual([])
  expect(await t.query(api.items.get, { id })).toMatchObject({ status: 'queued', completions: 0 })
})

test('removing the only start of a queued item puts it back in the queue', async () => {
  const { t, id } = await library()
  await t.mutation(api.progress.logDate, { id, milestone: 'started', on: '2019-04' })
  const start = (await historyOf(t, id)).find((event) => event.change.type === 'status')!
  await t.mutation(api.progress.removeDate, { id, eventId: start._id })
  expect(await t.query(api.items.get, { id })).toMatchObject({ status: 'queued' })
  expect((await historyOf(t, id)).map((event) => event.change.type)).toEqual(['added'])
  expect(await t.query(api.activity.days, { from: local('2019-04-01'), to: local('2019-05-01') })).toEqual([])
})

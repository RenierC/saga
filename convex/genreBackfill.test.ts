import type { FunctionArgs } from 'convex/server'
import { expect, test } from 'vitest'
import { api, internal } from './_generated/api'
import { backend } from './test.setup'
import { backfillPage } from './genreBackfill'
import type { ProviderDetails } from './providers/types'

const lookups: Record<string, ProviderDetails | null | Error> = {
  'cinemeta:tt1': { genres: ['Sci-Fi', 'Drama'] },
  'cinemeta:tt2': { genres: ['Horror'] },
  'kitsu:7': { description: 'No genres here' },
  'kitsu:8': new Error('Kitsu is down'),
  'kitsu:9': null,
}
const lookup = (provider: string, id: string) => {
  const found = lookups[`${provider}:${id}`]
  if (found === undefined) return undefined
  return found instanceof Error ? Promise.reject(found) : Promise.resolve(found)
}

async function seed(t: ReturnType<typeof backend>) {
  const add = (input: FunctionArgs<typeof api.items.create>) => t.mutation(api.items.create, input)
  const filled = await add({ category: 'movies', title: 'Arrival', source: { provider: 'cinemeta', id: 'tt1' } })
  const keeps = await add({
    category: 'movies',
    title: 'Solaris',
    source: { provider: 'cinemeta', id: 'tt2' },
  })
  await t.mutation(api.items.editDetails, {
    id: keeps.id,
    title: 'Solaris',
    year: null,
    description: null,
    genres: ['Drama'],
    details: { category: 'movies' },
  })
  await add({ category: 'anime', title: 'Plain', source: { provider: 'kitsu', id: '7' } })
  await add({ category: 'anime', title: 'Flaky', source: { provider: 'kitsu', id: '8' } })
  await add({ category: 'anime', title: 'Gone', source: { provider: 'kitsu', id: '9' } })
  await add({ category: 'games', title: 'Manual' })
  await add({ category: 'books', title: 'Odd', source: { provider: 'nowhere', id: '1' } })
  return { filled: filled.id, keeps: keeps.id }
}

async function run(t: ReturnType<typeof backend>) {
  return t.run((ctx) => backfillPage(ctx, lookup, null, 50))
}

test('fills only empty genres, reports why the rest stay empty, and a second run changes nothing', async () => {
  const t = backend()
  const { filled, keeps } = await seed(t)
  // Personal state the backfill must not touch.
  await t.mutation(api.items.update, { id: filled, change: { field: 'note', value: 'my notes' } })
  await t.mutation(api.items.update, { id: filled, change: { field: 'rating', value: 9 } })
  const before = await t.run((ctx) => ctx.db.get('items', filled))

  const first = await run(t)
  expect(first.done).toBe(true)
  const byTitle = Object.fromEntries(first.rows.map((row) => [row.title, row]))
  expect(byTitle.Arrival).toMatchObject({ before: false, after: true })
  expect(byTitle.Solaris).toMatchObject({ before: true, after: true })
  expect(byTitle.Plain).toMatchObject({ after: false, reason: 'the provider lists none' })
  expect(byTitle.Flaky).toMatchObject({ after: false, reason: 'lookup failed: Kitsu is down' })
  expect(byTitle.Gone).toMatchObject({ after: false, reason: 'the provider lists none' })
  expect(byTitle.Manual).toMatchObject({ after: false, reason: 'no provider source' })
  expect(byTitle.Odd?.reason).toBe('unknown provider "nowhere"')

  const after = await t.run((ctx) => ctx.db.get('items', filled))
  expect(after?.genres).toEqual(['Sci-Fi', 'Drama'])
  expect({ ...after, genres: [] }).toEqual({ ...before, genres: [] }) // nothing else changed
  expect((await t.run((ctx) => ctx.db.get('items', keeps)))?.genres).toEqual(['Drama'])

  const second = await run(t)
  expect(second.rows.filter((row) => !row.before && row.after)).toHaveLength(0)
  expect(second.rows.filter((row) => row.before)).toHaveLength(2)
})

test('pages through a library in bounded steps', async () => {
  const t = backend()
  await seed(t)
  const seen: string[] = []
  let cursor: string | null = null
  for (;;) {
    const page: Awaited<ReturnType<typeof backfillPage>> = await t.run((ctx) => backfillPage(ctx, lookup, cursor, 3))
    seen.push(...page.rows.map((row) => row.title))
    if (page.done) break
    cursor = page.cursor
  }
  expect(seen.sort()).toEqual(['Arrival', 'Flaky', 'Gone', 'Manual', 'Odd', 'Plain', 'Solaris'])
})

test('fillGenres never replaces genres that exist', async () => {
  const t = backend()
  const { keeps } = await seed(t)
  expect(await t.mutation(internal.items.fillGenres, { id: keeps, genres: ['Horror'] })).toBe(false)
  expect((await t.run((ctx) => ctx.db.get('items', keeps)))?.genres).toEqual(['Drama'])
})

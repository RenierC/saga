import { convexTest } from 'convex-test'
import { expect, test } from 'vitest'
import { makeFunctionReference } from 'convex/server'
import schema from './schema'
import { api, internal } from './_generated/api'

declare global { interface ImportMeta { glob(pattern: string): Record<string, () => Promise<any>> } }
const modules = Object.fromEntries(Object.entries(import.meta.glob('./**/*.{ts,js}')).filter(([path]) => !path.includes('.test.') && !path.endsWith('/vitest.config.ts')))
const capture = makeFunctionReference<'mutation'>('demoRestore:beginBaseline')
const captureNext = makeFunctionReference<'mutation'>('demoRestore:captureNext')
const start = makeFunctionReference<'mutation'>('demoRestore:start')
const advance = makeFunctionReference<'mutation'>('demoRestore:advance')
const fail = makeFunctionReference<'mutation'>('demoRestore:fail')
const status = makeFunctionReference<'query'>('demoRestore:status')

async function finish(t: ReturnType<typeof convexTest>, ref: typeof advance, generation: number) {
  for (let batch = 0; batch < 300; batch++) {
    if ((await t.mutation(ref, { generation })).done) return
  }
  throw new Error('Restore fixture did not finish within its bounded batch allowance')
}

test('five-category domain-created baseline survives interruption, failed recovery and repeated restore', async () => {
  const t = convexTest(schema, modules)
  await t.mutation(internal.runtime.setLibraryMode, { mode: 'demo' })
  const created = [
    await t.mutation(api.books.create, { title: 'Fixture Book', author: 'Test Author', retryKey: 'recovery-book', source: { provider: 'manual', id: '', summary: '' } }),
    await t.mutation(api.anime.create, { title: 'Fixture Anime', intentId: 'recovery-anime', year: null, totalEpisodes: 12 }),
    await t.mutation(api.movies.create, { title: 'Fixture Movie', intentId: 'recovery-movie' }),
    await t.mutation(api.series.create, { title: 'Fixture Series', intentId: 'recovery-series' }),
    await t.mutation(api.games.create, { title: 'Fixture Game', intentId: 'recovery-game' }),
  ]
  const baselineGeneration = await t.mutation(capture, {})
  await finish(t, captureNext, baselineGeneration)
  const baseline = await t.run(ctx => ctx.db.query('items').collect())
  expect(baseline.map(row => row.category).sort()).toEqual(['anime', 'books', 'games', 'movies', 'series'])
  await t.mutation(api.books.saveNote, { id: created[0]!.id, note: 'Discard this edit', expectedNote: '' })
  await t.mutation(api.movies.create, { title: 'Discard transient title', intentId: 'transient-before-reset' })
  const generation = await t.mutation(start, {})
  await t.mutation(advance, { generation })
  await expect(t.mutation(start, {})).rejects.toThrow(/active/i)
  await t.mutation(fail, { generation, error: 'Controlled fixture interruption' })
  expect(await t.query(status, {})).toMatchObject({ status: 'failed', baselineReady: true })
  await expect(t.mutation(api.books.saveRating, { id: created[0]!.id, rating: 9 })).rejects.toThrow(/paused/i)
  const retryGeneration = await t.mutation(start, {})
  expect(retryGeneration).toBeGreaterThan(generation)
  await finish(t, advance, retryGeneration)
  expect(await t.query(status, {})).toMatchObject({ status: 'ready', generation: retryGeneration })
  const restored = await t.run(ctx => ctx.db.query('items').collect())
  expect(restored).toHaveLength(5)
  expect(restored.map(row => row.category).sort()).toEqual(baseline.map(row => row.category).sort())
  expect(restored.find(row => row.category === 'books')?.note).toBe('')
  expect(restored.every(row => !created.some(old => old.id === row._id))).toBe(true)
  const repeatedGeneration = await t.mutation(start, {})
  await finish(t, advance, repeatedGeneration)
  const repeated = await t.run(ctx => ctx.db.query('items').collect())
  expect(repeated.map(row => ({ category: row.category, title: row.title, note: row.note })).sort((a,b) => a.category.localeCompare(b.category)))
    .toEqual(restored.map(row => ({ category: row.category, title: row.title, note: row.note })).sort((a,b) => a.category.localeCompare(b.category)))
})

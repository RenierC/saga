import { convexTest } from 'convex-test'
import { expect, test } from 'vitest'
import schema from './schema'
import { api, internal } from './_generated/api'

const modules = Object.fromEntries(Object.entries(import.meta.glob('./**/*.{ts,js}')).filter(([path]) => !path.includes('.test.') && !path.endsWith('/vitest.config.ts'))) as Record<string, () => Promise<any>>

test('count pages are bounded and reflect indexed inserts and deletes', async () => {
  const t = convexTest(schema, modules)
  await t.mutation(internal.runtime.setLibraryMode, { mode: 'personal' })
  const ids = await t.run(async ctx => {
    const result = []
    for (let i = 0; i < 201; i++) result.push(await ctx.db.insert('items', { category: 'books', title: `Book ${i}`, status: 'watchlist', rating: null, consumptionCount: null, revisit: null, note: '', source: null }))
    return result
  })
  const first = await t.query(api.runtime.categoryCountPage, { category: 'books', paginationOpts: { cursor: null, numItems: 200 } })
  expect(first.page).toEqual([200]); expect(first.isDone).toBe(false)
  const second = await t.query(api.runtime.categoryCountPage, { category: 'books', paginationOpts: { cursor: first.continueCursor, numItems: 200 } })
  expect(second.page).toEqual([1]); expect(second.isDone).toBe(true)
  await t.run(async ctx => { await ctx.db.delete(ids[0]) })
  const after = await t.query(api.runtime.categoryCountPage, { category: 'books', paginationOpts: { cursor: null, numItems: 200 } })
  expect(after.page).toEqual([200]); expect(after.isDone).toBe(true)
  expect((await t.query(api.runtime.categoryCountPage, { category: 'games', paginationOpts: { cursor: null, numItems: 200 } })).page).toEqual([0])
  await expect(t.query(api.runtime.categoryCountPage, { category: 'books', paginationOpts: { cursor: null, numItems: 201 } })).rejects.toThrow('Invalid count page size')
})

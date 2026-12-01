import { beforeEach, expect, test, vi } from 'vitest'
import { api } from './_generated/api'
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
  const events = (await t.query(api.activity.history, { itemId: id, paginationOpts: page })).page.map(event => event.change).reverse()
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

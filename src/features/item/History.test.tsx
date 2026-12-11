import { renderHook, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { api } from '@convex/_generated/api'
import { startBackend } from '@/test/backend'
import { useItemHistory } from './History'

vi.mock('convex/react', async () => (await import('@/test/backend')).convexReact)

it('loads the whole history, past the 100 events one server page holds, and says when it is all there', async () => {
  const t = startBackend()
  const { id } = await t.mutation(api.items.create, { category: 'movies', title: 'Arrival' })
  // Added, its status set to Completed, then 130 finishes: 132 events.
  for (let i = 0; i < 130; i++) await t.mutation(api.progress.logFinish, { id })
  const { result } = renderHook(() => useItemHistory(id))
  expect(result.current.settled).toBe(false)
  await waitFor(() => expect(result.current.settled).toBe(true))
  expect(result.current.rows).toHaveLength(132)
  expect(result.current.rows.at(-1)?.change).toEqual({ type: 'added' })
})

import { renderHook } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import type { Id } from '@convex/_generated/dataModel'
import { useItemHistory } from './History'

const paginated = vi.hoisted(() => ({ status: 'CanLoadMore', loadMore: vi.fn(), results: [] as unknown[] }))
vi.mock('convex/react', () => ({ usePaginatedQuery: () => paginated }))

beforeEach(() => {
  paginated.loadMore.mockReset()
})

it('keeps loading history in pages the server accepts (at most 100) until it is all there', () => {
  const { result, rerender } = renderHook(() => useItemHistory('item' as Id<'items'>))
  expect(paginated.loadMore).toHaveBeenCalledTimes(1)
  expect(paginated.loadMore.mock.calls[0]![0]).toBeLessThanOrEqual(100)
  expect(result.current.settled).toBe(false)
  paginated.status = 'Exhausted'
  rerender()
  expect(paginated.loadMore).toHaveBeenCalledTimes(1)
  expect(result.current.settled).toBe(true)
})

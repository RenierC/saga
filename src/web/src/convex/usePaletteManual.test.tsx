import { renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { usePaletteManual } from './usePaletteManual'

const create = vi.hoisted(() => vi.fn())
vi.mock('convex/react', () => ({ useMutation: () => create }))

describe('palette manual add', () => {
  it.each(['books', 'anime', 'movies', 'series', 'games'] as const)('creates a %s with its personal fields and cover', async category => {
    create.mockReset().mockResolvedValue({ id: 'saved', created: true })
    const { result } = renderHook(() => usePaletteManual())
    await expect(result.current({ category, title: 'Title', year: 2022, status: 'completed', notes: 'Personal note', coverImage: 'https://example.test/cover.jpg', submissionToken: category }))
      .resolves.toEqual({ item: { id: 'saved' } })
    expect(create).toHaveBeenCalledWith({ category, title: 'Title', year: 2022, status: 'completed', note: 'Personal note', coverUrl: 'https://example.test/cover.jpg' })
  })

  it('does not create twice when the same submission is retried', async () => {
    create.mockReset().mockResolvedValue({ id: 'saved', created: true })
    const { result } = renderHook(() => usePaletteManual())
    const payload = { category: 'games' as const, title: 'Celeste', submissionToken: 'retry' }
    await result.current(payload)
    await result.current(payload)
    expect(create).toHaveBeenCalledTimes(1)
  })

  it('rejects an unsafe cover URL before writing, then accepts a corrected draft', async () => {
    create.mockReset().mockResolvedValue({ id: 'saved', created: true })
    const { result } = renderHook(() => usePaletteManual())
    const payload = { category: 'books' as const, title: 'Correctable cover', submissionToken: 'preflight' }
    for (const coverImage of ['not a URL', 'http://example.test/cover.jpg', `https://example.test/${'a'.repeat(2000)}`]) {
      await expect(result.current({ ...payload, coverImage })).rejects.toThrow()
      expect(create).not.toHaveBeenCalled()
    }
    await expect(result.current({ ...payload, coverImage: 'https://example.test/cover.jpg' })).resolves.toEqual({ item: { id: 'saved' } })
    expect(create).toHaveBeenCalledTimes(1)
  })
})

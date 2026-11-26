import { renderHook } from '@testing-library/react'
import { getFunctionName } from 'convex/server'
import { describe, expect, it, vi } from 'vitest'
import { usePaletteManual } from './usePaletteManual'

const calls = vi.hoisted(() => new Map<string, ReturnType<typeof vi.fn>>())
vi.mock('convex/react', () => ({
  useAction: (ref: Parameters<typeof getFunctionName>[0]) => calls.get(getFunctionName(ref)),
  useMutation: (ref: Parameters<typeof getFunctionName>[0]) => calls.get(getFunctionName(ref)),
}))

describe('palette manual category writes', () => {
  it('passes personal fields into each category and retries a failed artwork attachment without creating twice', async () => {
    calls.clear()
    for (const name of ['books:create', 'anime:create', 'movies:create', 'series:create', 'games:create']) calls.set(name, vi.fn().mockResolvedValue({ id: 'saved', created: true }))
    for (const name of ['bookCovers:saveCustomIntent', 'bookCovers:saveRemoteIntent', 'animeCovers:saveCustom', 'animeCovers:replaceRemote', 'movieCovers:saveCustom', 'seriesCovers:saveCustom', 'gameCovers:saveCustom', 'movies:setArtwork', 'series:setArtwork', 'games:setArtwork']) calls.set(name, vi.fn().mockResolvedValue(null))
    const { result } = renderHook(() => usePaletteManual())
    for (const category of ['books', 'anime', 'movies', 'series', 'games'] as const) {
      await result.current({ category, title: 'Title', year: 2022, status: 'completed', notes: 'Personal note', submissionToken: category })
      expect(calls.get(`${category}:create`)).toHaveBeenCalledWith(expect.objectContaining({ title: 'Title', status: 'completed', note: 'Personal note', expectedGeneration: 0 }))
    }
    calls.get('movies:setArtwork')!.mockRejectedValueOnce(new Error('controlled cover failure'))
    const payload = { category: 'movies' as const, title: 'Artwork', year: 2021, status: 'paused' as const, notes: 'Mine', coverImage: 'https://example.test/cover.jpg', submissionToken: 'cover-retry' }
    await expect(result.current(payload)).rejects.toThrow('Item created')
    await expect(result.current(payload)).resolves.toEqual({ item: { id: 'saved' } })
    expect(calls.get('movies:create')).toHaveBeenCalledTimes(2)
    expect(calls.get('movies:setArtwork')!.mock.calls[0]).toEqual(calls.get('movies:setArtwork')!.mock.calls[1])
    const bookPayload = { ...payload, category: 'books' as const, submissionToken: 'book-cover-retry' }
    calls.get('bookCovers:saveRemoteIntent')!.mockRejectedValueOnce(new Error('controlled uncertain result'))
    await expect(result.current(bookPayload)).rejects.toThrow('Retry to finish')
    await expect(result.current(bookPayload)).resolves.toEqual({ item: { id: 'saved' } })
    expect(calls.get('bookCovers:saveRemoteIntent')!.mock.calls[0]).toEqual(calls.get('bookCovers:saveRemoteIntent')!.mock.calls[1])
  })

  it.each(['books', 'anime', 'movies', 'series', 'games'] as const)('rejects %s URL-policy errors before writes and accepts a corrected draft', async category => {
    calls.clear()
    calls.set(`${category}:create`, vi.fn().mockResolvedValue({ id: 'saved', created: true }))
    const coverAction = category === 'books' ? 'bookCovers:saveRemoteIntent' : category === 'anime' ? 'animeCovers:replaceRemote' : `${category}:setArtwork`
    calls.set(coverAction, vi.fn().mockResolvedValue(null))
    const { result } = renderHook(() => usePaletteManual())
    const payload = { category, title: 'Correctable cover', submissionToken: `preflight-${category}` }
    const rejected = ['not a URL', 'http://example.test/cover.jpg', `https://example.test/${'a'.repeat(2000)}`]
    if (category === 'books' || category === 'anime') rejected.push('https://example.test:8443/cover.jpg', 'https://example.test/cover.jpg#fragment')
    for (const coverImage of rejected) {
      await expect(result.current({ ...payload, coverImage })).rejects.toThrow()
      expect(calls.get(`${category}:create`)).not.toHaveBeenCalled()
      expect(calls.get(coverAction)).not.toHaveBeenCalled()
    }
    await expect(result.current({ ...payload, coverImage: 'https://example.test/cover.jpg' })).resolves.toEqual({ item: { id: 'saved' } })
    expect(calls.get(`${category}:create`)).toHaveBeenCalledTimes(1)
    expect(calls.get(coverAction)).toHaveBeenCalledTimes(1)
  })
})

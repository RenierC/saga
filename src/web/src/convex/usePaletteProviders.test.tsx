import { renderHook } from '@testing-library/react'
import { getFunctionName } from 'convex/server'
import { describe, expect, it, vi } from 'vitest'
import { usePaletteProviders } from './usePaletteProviders'
import type { ProviderSelection } from './paletteProviders'

const calls = vi.hoisted(() => new Map<string, ReturnType<typeof vi.fn>>())
const queryResults = vi.hoisted(() => new Map<string, unknown[]>())
vi.mock('convex/react', () => ({
  useQuery: (ref: Parameters<typeof getFunctionName>[0]) => queryResults.get(getFunctionName(ref)) ?? [],
  useAction: (ref: Parameters<typeof getFunctionName>[0]) => calls.get(getFunctionName(ref)),
  useMutation: (ref: Parameters<typeof getFunctionName>[0]) => calls.get(getFunctionName(ref)),
}))

const book: ProviderSelection = { category: 'books', provider: 'openlibrary', id: '/works/OL1W', title: 'Book', year: 1999, coverUrl: 'https://covers.example/1.jpg', url: 'https://openlibrary.org/works/OL1W', author: 'Author' }
const anime: ProviderSelection = { category: 'anime', provider: 'kitsu', id: '1', title: 'Anime', year: null, coverUrl: null, url: 'https://kitsu.io/anime/1', totalEpisodes: 12 }
const movie: ProviderSelection = { category: 'movies', provider: 'cinemeta', id: 'tt1234567', title: 'Movie', year: 2020, coverUrl: null, url: null }

describe('provider palette adapter', () => {
  it('adds the picked result with its source, cover and known details, and never adds personal notes', async () => {
    calls.clear()
    calls.set('items:create', vi.fn().mockResolvedValue({ id: 'saved', created: true }))
    const { result } = renderHook(() => usePaletteProviders([book, anime, movie]))
    for (const selected of [book, anime, movie]) await result.current.create(selected)
    const create = calls.get('items:create')!
    expect(create.mock.calls.map(call => call[0])).toEqual([
      { category: 'books', title: 'Book', year: 1999, source: { provider: 'openlibrary', id: '/works/OL1W', url: 'https://openlibrary.org/works/OL1W' }, coverUrl: 'https://covers.example/1.jpg', details: { category: 'books', author: 'Author' } },
      { category: 'anime', title: 'Anime', year: null, source: { provider: 'kitsu', id: '1', url: 'https://kitsu.io/anime/1' }, details: { category: 'anime', totalEpisodes: 12 } },
      { category: 'movies', title: 'Movie', year: 2020, source: { provider: 'cinemeta', id: 'tt1234567' } },
    ])
  })

  it('finds a result that is already in the library by its provider and id', () => {
    calls.clear()
    queryResults.set('items:bySource', [{ provider: 'cinemeta', id: 'tt1234567', itemId: 'existing' }])
    const { result } = renderHook(() => usePaletteProviders([movie]))
    expect(result.current.match(movie)).toBe('existing')
    expect(result.current.match({ ...movie, id: 'tt0000000' })).toBeUndefined()
    queryResults.clear()
  })
})

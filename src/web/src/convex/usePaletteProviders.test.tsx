import { renderHook } from '@testing-library/react'
import { getFunctionName } from 'convex/server'
import { describe, expect, it, vi } from 'vitest'
import { usePaletteProviders } from './usePaletteProviders'
import type { ProviderSelection } from './paletteProviders'
import { RestoreLifecycleProvider } from './restoreLifecycle'

const calls = vi.hoisted(() => new Map<string, ReturnType<typeof vi.fn>>())
const queryResults = vi.hoisted(() => new Map<string, unknown[]>())
vi.mock('convex/react', () => ({
  useQuery: (ref: Parameters<typeof getFunctionName>[0]) => queryResults.get(getFunctionName(ref)) ?? [],
  useAction: (ref: Parameters<typeof getFunctionName>[0]) => calls.get(getFunctionName(ref)),
  useMutation: (ref: Parameters<typeof getFunctionName>[0]) => calls.get(getFunctionName(ref)),
}))
const rows: ProviderSelection[] = [
  { category: 'books', row: { provider: 'openlibrary', id: '/works/OL1W', title: 'Book', author: 'Author', summary: 'Book summary', canonicalUrl: 'https://openlibrary.org/works/OL1W' } },
  { category: 'anime', row: { id: '1', title: 'Anime', year: null, canonicalUrl: 'https://kitsu.io/anime/1', details: { description: 'Anime summary', totalEpisodes: 12, animeType: null, airingStatus: null } } },
  { category: 'movies', row: { id: 'tt1234567', title: 'Movie', year: 2020 } },
  { category: 'series', row: { id: '2', title: 'Series', year: 2020, canonicalUrl: 'https://www.tvmaze.com/shows/2/show', details: { totalSeasons: null, totalEpisodes: null, network: null, showStatus: null, officialSite: null, tvmazeRating: null, description: 'Series summary', genres: [] } } },
  { category: 'games', row: { id: '3', title: 'Game', year: 2020, canonicalUrl: 'https://store.steampowered.com/app/3/', platform: null, description: 'Game summary', genres: [] } },
]

describe('generated provider palette adapter', () => {
  it('passes the selected identity and stable intent to the matching category mutation', async () => {
    calls.clear()
    for (const name of ['books:create', 'anime:create', 'movies:create', 'series:create', 'games:create', 'bookCovers:loadProvider']) calls.set(name, vi.fn().mockResolvedValue({ id: 'saved', created: false }))
    const { result } = renderHook(() => usePaletteProviders(rows))
    for (const selected of rows) {
      await result.current.create(selected, 'retry-token')
      await result.current.create(selected, 'retry-token')
      const mutation = calls.get(`${selected.category}:create`)!
      expect(mutation.mock.calls[0]).toEqual(mutation.mock.calls[1])
      const args = mutation.mock.calls[0][0]
      expect(args.intentId ?? args.retryKey).toBe('retry-token')
      expect(args.expectedGeneration).toBe(0)
      expect((args.provider ?? args.source).id).toBe(selected.row.id)
      expect(args.note).toBeUndefined()
    }
    expect(calls.get('books:create')!.mock.calls[0][0].source.summary).toBe('Book summary')
    expect(calls.get('games:create')!.mock.calls[0][0].provider.description).toBe('Game summary')
  })

  it('preserves the old generation in a queued provider create callback after the lifecycle epoch changes', async () => {
    calls.clear()
    for (const name of ['books:create', 'anime:create', 'movies:create', 'series:create', 'games:create', 'bookCovers:loadProvider']) calls.set(name, vi.fn().mockResolvedValue({ id: 'saved', created: false }))
    let generation = 4
    const wrapper = ({ children }: { children: React.ReactNode }) => <RestoreLifecycleProvider value={{ generation, status: 'ready', isBusy: false }}>{children}</RestoreLifecycleProvider>
    const { result, rerender } = renderHook(() => usePaletteProviders(rows), { wrapper })
    const queuedCreate = result.current.create
    generation = 5
    rerender()
    await queuedCreate(rows[0], 'old-intent')
    await result.current.create(rows[0], 'new-intent')
    const args = calls.get('books:create')!.mock.calls.map(([payload]) => payload)
    expect(args.map(payload => payload.expectedGeneration)).toEqual([4, 5])
  })

  it('routes search to the selected category and preserves empty results and failures', async () => {
    calls.clear()
    const names = ['books:providerSearch', 'animeProvider:search', 'movieProvider:search', 'seriesProvider:search', 'gameProvider:search']
    for (const name of names) calls.set(name, vi.fn().mockResolvedValue([]))
    const { result } = renderHook(() => usePaletteProviders([]))
    for (const category of ['books', 'anime', 'movies', 'series', 'games'] as const) expect(await result.current.search(category, 'query')).toEqual([])
    expect(calls.get('books:providerSearch')).toHaveBeenCalledWith({ query: 'query' })
    for (const name of names.slice(1)) expect(calls.get(name)).toHaveBeenCalledWith({ text: 'query' })
    calls.get('movieProvider:search')!.mockRejectedValueOnce(new Error('controlled provider failure'))
    await expect(result.current.search('movies', 'query')).rejects.toThrow('controlled provider failure')
  })

  it('matches source IDs in the selected category, not titles or another provider', () => {
    queryResults.clear()
    queryResults.set('books:providerMatches', [{ provider: 'other', id: '/works/OL1W', itemId: 'wrong' }, { provider: 'openlibrary', id: '/works/OL1W', itemId: 'book' }])
    queryResults.set('games:providerMatches', [{ id: '3', itemId: 'game' }])
    const { result } = renderHook(() => usePaletteProviders(rows))
    expect(result.current.match(rows[0])).toBe('book')
    expect(result.current.match(rows[4])).toBe('game')
    expect(result.current.match(rows[1])).toBeUndefined()
    queryResults.clear()
  })

})

import { act, renderHook, waitFor } from '@testing-library/react'
import { type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createLibraryRuntime, LibraryRuntimeProvider } from './libraryRuntime'
import { useEnrichItem, useItem } from './queryhooks'
import { selectMetadataIdentity, useDetailMetadata } from './detailMetadata'

const providerId = { source: 'omdb', externalId: 'tt1234567' }
const identity = (externalId: typeof providerId | null = providerId, details: Record<string, unknown> | null = null, coverImage: string | null = null) => ({ category: 'movies', itemId: 'movie-1', details, externalIds: externalId ? [externalId] : [], coverImage })

function harness(initial = identity(), initialResult: unknown = new Error('provider failed')) {
  const runtime = createLibraryRuntime('personal')
  runtime.queryClient.setDefaultOptions({ queries: { retry: false }, mutations: { retry: false } })
  const calls: string[] = []
  let enrichResult = initialResult
  runtime.api.enrichItem = vi.fn((id: string) => {
    calls.push(id)
    if (enrichResult instanceof Error) return Promise.reject(enrichResult)
    return typeof enrichResult === 'function'
      ? (enrichResult as () => Promise<unknown>)()
      : Promise.resolve(enrichResult)
  }) as typeof runtime.api.enrichItem
  runtime.api.getItem = vi.fn(async (id: string) => ({ item: { id, title: 'authoritative title', notes: 'saved note', rating: 5 }, details: { plot: 'stored plot' }, externalIds: [] })) as unknown as typeof runtime.api.getItem
  runtime.api.createItem = vi.fn() as unknown as typeof runtime.api.createItem
  const wrapper = ({ children }: { children: ReactNode }) => <LibraryRuntimeProvider runtime={runtime}>{children}</LibraryRuntimeProvider>
  const hook = renderHook(({ input }) => {
    useItem(input.itemId)
    return useDetailMetadata(input)
  }, { initialProps: { input: initial }, wrapper })
  return { ...hook, runtime, calls, setResult: (result: unknown) => { enrichResult = result }, setInput: (input: typeof initial) => hook.rerender({ input }) }
}

afterEach(() => vi.restoreAllMocks())

describe('metadata identity selection', () => {
  it('uses the first supported nonblank identity in input order', () => {
    const ids = [
      { source: 'other', externalId: 'ignored' },
      { source: 'omdb', externalId: '  ' },
      { source: 'cinemeta', externalId: 'tt-second' },
      { source: 'imdb', externalId: 'tt-third' },
    ]
    expect(selectMetadataIdentity('movies', ids)).toBe(ids[2])
    expect(selectMetadataIdentity('books', ids)).toBeUndefined()
    expect(selectMetadataIdentity('unknown', ids)).toBeUndefined()
  })

  it.each([['anime', 'kitsu'], ['series', 'tvmaze'], ['books', 'openlibrary'], ['games', 'steam']] as const)(
    'selects the supported %s identity', (category, source) => {
      const id = { source, externalId: 'id' }
      expect(selectMetadataIdentity(category, [id])).toBe(id)
    },
  )
})

describe('detail metadata lifecycle', () => {
  it('inherits runtime mutation retry unless series explicitly disables it', async () => {
    const runtime = createLibraryRuntime('personal')
    const enrich = vi.spyOn(runtime.api, 'enrichItem')
    enrich.mockRejectedValueOnce(new Error('temporary')).mockResolvedValueOnce({ enriched: true, details: { author: 'Recovered' } } as never)
    const wrapper = ({ children }: { children: ReactNode }) => <LibraryRuntimeProvider runtime={runtime}>{children}</LibraryRuntimeProvider>
    const book = renderHook(() => useEnrichItem(), { wrapper })
    let result: unknown
    await act(async () => { result = await book.result.current.mutateAsync({ id: 'book-retry' }) })
    expect(result).toMatchObject({ enriched: true })
    expect(enrich).toHaveBeenCalledTimes(2)
    book.unmount()
    enrich.mockReset().mockRejectedValue(new Error('temporary'))
    const series = renderHook(() => useEnrichItem({ retry: false }), { wrapper })
    await act(async () => { await expect(series.result.current.mutateAsync({ id: 'series-no-retry' })).rejects.toThrow('temporary') })
    expect(enrich).toHaveBeenCalledTimes(1)
    series.unmount()
  })
  it('attempts a missing TVmaze synopsis once per visit and permits retry after failure', async () => {
    const h = harness({ ...identity({ source: 'tvmaze', externalId: '90123' }, { totalSeasons: 1, totalEpisodes: 8, network: 'Network', showStatus: 'Ended', description: null }), category: 'series', itemId: 'series-1' })
    await waitFor(() => expect(h.result.current.unavailable).toBe(true))
    expect(h.calls).toEqual(['series-1'])
    h.setResult({ skipped: true, reason: 'description_unavailable' })
    await act(async () => { await h.result.current.retry() })
    expect(h.calls).toEqual(['series-1', 'series-1'])
    expect(h.result.current.unavailable).toBe(false)
    h.unmount()
  })
  it('does not auto-enrich without provider identity', async () => {
    const h = harness(identity(null))
    await act(async () => {})
    expect(h.calls).toEqual([])
    expect(h.runtime.api.createItem).not.toHaveBeenCalled()
    expect(h.result.current.unavailable).toBe(false)
  })

  it('auto-enriches partial and all-empty movie details, then permits an explicit retry', async () => {
    const partial = harness(identity(providerId, { plot: 'already present' }))
    await waitFor(() => expect(partial.result.current.unavailable).toBe(true))
    expect(partial.calls).toEqual(['movie-1'])
    partial.setResult({ enriched: true, details: { plot: 'still partial' } })
    await act(async () => { await partial.result.current.retry() })
    expect(partial.calls).toEqual(['movie-1', 'movie-1'])

    const empty = harness(identity(providerId, { runtime: null, director: '', plot: undefined, genres: '[]', imdbRating: null }))
    await waitFor(() => expect(empty.result.current.unavailable).toBe(true))
    expect(empty.calls).toEqual(['movie-1'])
    partial.unmount()
    empty.unmount()
  })

  it('auto-enriches a legacy Steam item with only platform details', async () => {
    const legacySteamItem = harness({ ...identity({ source: 'steam', externalId: '1145360' }, { platform: 'windows, mac' }), category: 'games', itemId: 'legacy-game' })
    await waitFor(() => expect(legacySteamItem.calls).toEqual(['legacy-game']))
    legacySteamItem.unmount()
  })

  it.each([
    ['anilist', 'anime'],
    ['rawg', 'games'],
  ] as const)('does not auto-enrich unsupported legacy %s identities', async (source, category) => {
    const h = harness({ ...identity({ source, externalId: 'legacy-7' }, null), category, itemId: `legacy-${source}` })
    await act(async () => {})
    expect(h.calls).toEqual([])
    h.unmount()
  })

  it('treats confirmed nullable anime facts as complete but retries unresolved legacy sparse anime', async () => {
    const confirmed = harness({ ...identity({ source: 'kitsu', externalId: '90002' }, { animeMetadataChecked: true, description: null, studio: null, animeType: 'TV', totalEpisodes: 12 }), category: 'anime' })
    await act(async () => {})
    expect(confirmed.calls).toEqual([])
    confirmed.unmount()

    const unchecked = harness({ ...identity({ source: 'kitsu', externalId: '90003' }, { description: null, studio: null, animeType: 'TV', totalEpisodes: 12 }), category: 'anime', itemId: 'unchecked-anime' })
    await waitFor(() => expect(unchecked.calls).toEqual(['unchecked-anime']))
    unchecked.unmount()
  })

  it('does not auto-enrich a game whose description check is already recorded', async () => {
    const checkedEmptySummary = harness({ ...identity({ source: 'steam', externalId: '1145360' }, { platform: 'windows, mac', descriptionChecked: true, genresChecked: true, steamPortraitChecked: true }, 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1145360/header.jpg'), category: 'games', itemId: 'checked-game' })
    await act(async () => {})
    expect(checkedEmptySummary.calls).toEqual([])
    checkedEmptySummary.unmount()
  })

  it.each(['games', 'series'] as const)('enriches %s when genres have not been checked', async category => {
    const details = category === 'games'
      ? { descriptionChecked: true, steamPortraitChecked: true }
      : { totalSeasons: 2, totalEpisodes: 20, network: 'Network', showStatus: 'Ended', description: 'Description' }
    const h = harness({ ...identity({ source: category === 'games' ? 'steam' : 'tvmaze', externalId: '123' }, details, 'https://covers.example/curated.jpg'), category, itemId: 'unchecked-genres' })
    await waitFor(() => expect(h.calls).toEqual(['unchecked-genres']))
    h.unmount()
  })

  it('repairs a complete legacy Steam summary only when the selected Steam header is still displayed', async () => {
    const header = 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1145360/header.jpg'
    const complete = { platform: 'windows', description: 'Saved summary', descriptionChecked: true, genresChecked: true, steamPortraitChecked: false }
    const eligible = harness({ ...identity({ source: 'steam', externalId: '1145360' }, complete, header), category: 'games', itemId: 'legacy-complete' }, { enriched: true, details: { steamPortraitChecked: true } })
    await waitFor(() => expect(eligible.calls).toEqual(['legacy-complete']))
    eligible.unmount()

    for (const [id, source, cover, checked] of [
      ['checked', 'steam', header, true],
      ['curated', 'steam', 'https://covers.example/curated.jpg', false],
      ['local', 'steam', 'local-cover://one', false],
      ['rawg', 'rawg', header, false],
    ] as const) {
      const h = harness({ ...identity({ source, externalId: '1145360' }, { ...complete, steamPortraitChecked: checked }, cover), category: 'games', itemId: id })
      await act(async () => {})
      expect(h.calls).toEqual([])
      h.unmount()
    }

    const blankCover = harness({ ...identity({ source: 'steam', externalId: '1145360' }, complete, null), category: 'games', itemId: 'legacy-blank-cover' })
    await waitFor(() => expect(blankCover.calls).toEqual(['legacy-blank-cover']))
    blankCover.unmount()
  })

  it.each([
    ['books', { author: 'A', totalPages: 0, publisher: 'P', publishedYear: 2024 }],
    ['movies', { runtime: 0, director: 'D', plot: 'P', genres: ['drama'], imdbRating: 0 }],
    ['series', { totalSeasons: 0, totalEpisodes: 0, network: 'N', showStatus: false }],
    ['anime', { animeMetadataChecked: true, description: 'D', studio: null, animeType: 'TV', totalEpisodes: 0 }],
    ['games', { platform: 'PC', description: 'Summary text' }],
  ] as const)('does not auto-enrich complete %s details (including zero/false)', async (category, details) => {
    const input = { ...identity(providerId, details), category }
    const h = harness(input)
    await act(async () => {})
    expect(h.calls).toEqual([])
    h.unmount()
  })

  it('shows retry feedback after provider failure and retries only the same item', async () => {
    const h = harness()
    await waitFor(() => expect(h.result.current.unavailable).toBe(true))
    expect(h.calls).toEqual(['movie-1'])
    h.setResult({ enriched: true, details: { plot: 'fresh' } })
    await act(async () => { await h.result.current.retry() })
    expect(h.calls).toEqual(['movie-1', 'movie-1'])
    expect(h.runtime.api.getItem).toHaveBeenCalledWith('movie-1')
  })

  it('refetches authoritative item instead of merging incoming provider fields', async () => {
    const h = harness()
    await waitFor(() => expect(h.runtime.queryClient.getQueryData(['item', 'movie-1'])).toMatchObject({
      item: { title: 'authoritative title', notes: 'saved note', rating: 5 },
      details: { plot: 'stored plot' },
    }))
    expect(h.runtime.api.getItem).toHaveBeenCalledWith('movie-1')
  })

  it('ignores an old item completion after route changes and attempts the new item once', async () => {
    let finishOld!: (value: unknown) => void
    const h = harness(identity(), () => new Promise(resolve => { finishOld = resolve }))
    await waitFor(() => expect(h.calls).toEqual(['movie-1']))
    h.setResult(new Error('new item provider failed'))
    h.setInput({ ...identity(), itemId: 'movie-2' })
    await waitFor(() => expect(h.result.current.unavailable).toBe(true))
    await act(async () => { finishOld({ enriched: true, details: { plot: 'stale' } }) })
    expect(h.result.current.unavailable).toBe(true)
    expect(h.calls.filter(id => id === 'movie-2')).toHaveLength(1)
  })

  it('reports empty enriched results as unavailable rather than a successful update', async () => {
    const h = harness()
    h.setResult({ enriched: true, details: {} })
    h.setInput({ ...identity(), itemId: 'movie-2' })
    await waitFor(() => expect(h.result.current.unavailable).toBe(true))
    expect(vi.mocked(h.runtime.api.getItem).mock.calls.filter(([id]) => id === 'movie-2')).toHaveLength(1)
  })

  it('treats no_metadata as unavailable and allows a same-item retry', async () => {
    const h = harness()
    h.setResult({ enriched: false, skipped: true, reason: 'no_metadata' })
    h.setInput({ ...identity(), itemId: 'movie-2' })
    await waitFor(() => expect(h.result.current.unavailable).toBe(true))
    h.setResult({ enriched: true, details: { plot: 'now found' } })
    await act(async () => { await h.result.current.retry() })
    expect(h.calls.filter(id => id === 'movie-2')).toHaveLength(2)
    expect(h.runtime.api.getItem).toHaveBeenCalledWith('movie-2')
  })

  it('refetches an active Activity overview after enrichment', async () => {
    const runtime = createLibraryRuntime('demo')
    let genres: string[] = []
    const load = vi.fn(async () => [...genres])
    runtime.api.enrichItem = vi.fn(async () => { genres = ['Adventure']; return { enriched: true, details: { genres } } }) as typeof runtime.api.enrichItem
    const wrapper = ({ children }: { children: ReactNode }) => <LibraryRuntimeProvider runtime={runtime}>{children}</LibraryRuntimeProvider>
    const { result } = renderHook(() => ({
      overview: useQuery({ queryKey: ['items', 'activityOverview', 'journal', {}], queryFn: load }),
      enrich: useEnrichItem(),
    }), { wrapper })
    await waitFor(() => expect(result.current.overview.data).toEqual([]))
    await act(async () => { await result.current.enrich.mutateAsync({ id: 'game-1' }) })
    await waitFor(() => expect(result.current.overview.data).toEqual(['Adventure']))
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('keeps the mutation and cache invalidation bound to its initiating library', async () => {
    const demo = createLibraryRuntime('demo')
    const personal = createLibraryRuntime('personal')
    demo.queryClient.setQueryData(['item', 'movie-1'], { item: { id: 'movie-1' } })
    demo.queryClient.setQueryData(['items', 'activityOverview', 'journal', {}], { pages: [] })
    personal.queryClient.setQueryData(['items', 'activityOverview', 'journal', {}], { pages: [] })
    let finish!: (value: { enriched: boolean; details: Record<string, unknown> }) => void
    demo.api.enrichItem = vi.fn(() => new Promise(resolve => { finish = resolve })) as typeof demo.api.enrichItem
    personal.api.enrichItem = vi.fn(async () => ({ enriched: true, details: { plot: 'wrong library' } })) as typeof personal.api.enrichItem
    let runtime = demo
    const wrapper = ({ children }: { children: ReactNode }) => <LibraryRuntimeProvider runtime={runtime}>{children}</LibraryRuntimeProvider>
    const { result, rerender } = renderHook(() => useEnrichItem(), { wrapper })
    let pending!: Promise<unknown>
    act(() => { pending = result.current.mutateAsync({ id: 'movie-1' }) })
    await waitFor(() => expect(demo.api.enrichItem).toHaveBeenCalledWith('movie-1'))
    runtime = personal
    rerender()
    await act(async () => { finish({ enriched: true, details: { plot: 'stored' } }); await pending })
    expect(demo.api.enrichItem).toHaveBeenCalledWith('movie-1')
    expect(personal.api.enrichItem).not.toHaveBeenCalled()
    expect(demo.queryClient.getQueryState(['item', 'movie-1'])?.isInvalidated).toBe(true)
    expect(demo.queryClient.getQueryState(['items', 'activityOverview', 'journal', {}])?.isInvalidated).toBe(true)
    expect(personal.queryClient.getQueryState(['items', 'activityOverview', 'journal', {}])?.isInvalidated).toBe(false)
  })
})

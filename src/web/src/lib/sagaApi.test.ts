import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSagaApi } from './sagaApi'

const jsonResponse = (status: number) => new Response('{}', {
  status,
  headers: { 'content-type': 'application/json' },
})

const responseStatus = (url: string, method: string) => {
  if (method === 'POST' && /items$/.test(url)) return 201
  if (method === 'POST' && /details$/.test(url)) return 201
  if (method === 'POST' && /batch$/.test(url)) return 201
  return 200
}

afterEach(() => vi.unstubAllGlobals())

describe('createSagaApi library binding', () => {
  it('keeps concurrent clients and representative transports bound to their library', async () => {
    const requests: Array<{ url: string; method: string }> = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      requests.push({ url, method })
      return jsonResponse(responseStatus(url, method))
    }))

    const demo = createSagaApi('demo')
    const personal = createSagaApi('personal')

    await demo.listItems()
    await personal.createItem({ category: 'anime', title: 'Demo test' })
    await demo.updateItem('item-1', { year: 2020 })
    await personal.getItem('item-2')
    await demo.updateSeriesProgress('item-3', { season: 1, episode: 2 })
    await personal.resolveExternal({ q: 'title' })
    await demo.getCoverAlternates('item-5')
    await demo.searchItems({ q: 'title' })
    await personal.saveMovieDetails('item-4', { director: 'Test Director' })

    expect(requests.map(({ url }) => new URL(url).pathname)).toEqual([
      '/api/libraries/demo/items',
      '/api/libraries/personal/items',
      '/api/libraries/demo/items/item-1',
      '/api/libraries/personal/items/item-2',
      '/api/libraries/demo/items/item-3/series-progress',
      '/api/libraries/personal/resolve',
      '/api/libraries/demo/items/item-5/cover-alternates',
      '/api/libraries/demo/search',
      '/api/libraries/personal/items/item-4/movie-details',
    ])
    expect(demo.apiBase).toBe('/api/libraries/demo')
    expect(personal.apiBase).toBe('/api/libraries/personal')
  })

  it('surfaces resolver HTTP failures instead of treating them as empty results', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(503)))
    await expect(createSagaApi('demo').resolveExternal({ q: 'offline' })).rejects.toThrow('HTTP 503')
  })

  it('keeps deferred resolver requests and their AbortSignal on the original instance', async () => {
    let finishRequest!: (response: Response) => void
    let receivedSignal: AbortSignal | undefined
    const requestedUrls: string[] = []
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      requestedUrls.push(String(input))
      receivedSignal = init?.signal ?? undefined
      return new Promise<Response>((resolve) => { finishRequest = resolve })
    }))

    const demo = createSagaApi('demo')
    const controller = new AbortController()
    const pending = demo.resolveExternal({ q: 'deferred' }, controller.signal)
    const personal = createSagaApi('personal')
    expect(personal.apiBase).toBe('/api/libraries/personal')
    finishRequest(jsonResponse(200))
    await pending
    const retry = demo.resolveExternal({ q: 'retry' }, controller.signal)
    finishRequest(jsonResponse(200))
    await retry

    expect(receivedSignal).toBe(controller.signal)
    expect(requestedUrls.map((url) => new URL(url).pathname)).toEqual([
      '/api/libraries/demo/resolve',
      '/api/libraries/demo/resolve',
    ])
    expect(personal.apiBase).toBe('/api/libraries/personal')
  })

  it('sends the captured submission token on retries to the original library endpoint', async () => {
    const requests: Array<{ path: string; key: string | null }> = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      requests.push({
        path: new URL(String(input)).pathname,
        key: new Headers(init?.headers).get('idempotency-key'),
      })
      return jsonResponse(201)
    }))

    const initiatingApi = createSagaApi('demo')
    const originalSubmission = { category: 'movies' as const, title: 'Dune', providerIdentity: { source: 'omdb' as const, externalId: 'tt15239678', canonicalUrl: null } }
    await initiatingApi.createItem(originalSubmission, 'submission-token-1')
    createSagaApi('personal')
    await initiatingApi.createItem(originalSubmission, 'submission-token-1')

    expect(requests).toEqual([
      { path: '/api/libraries/demo/items', key: 'submission-token-1' },
      { path: '/api/libraries/demo/items', key: 'submission-token-1' },
    ])
  })

  it('rejects invalid library values before constructing a request', () => {
    expect(() => createSagaApi('other' as never)).toThrow('Invalid library')
  })

  it('retains the factory transport surface without fixed legacy exports', async () => {
    const requests: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      requests.push(new URL(url).pathname)
      return jsonResponse(responseStatus(url, init?.method ?? 'GET'))
    }))
    const api = createSagaApi('demo')
    const expectedMethods = [
      'listItems', 'getItem', 'createItem', 'updateItem', 'deleteItem', 'getTags',
      'addExternalId', 'getExternalIds', 'getCoverAlternates', 'enrichItem',
      'updateSeriesProgress', 'updateBookProgress', 'updateAnimeProgress',
      'saveMovieDetails', 'saveBookDetails', 'saveSeriesDetails',
      'saveAnimeDetails', 'saveGameDetails', 'patchAnimeDetails',
      'tvMazeEpisodes', 'tvMazeSearch', 'tvMazeSearchEpisodes',
      'steamLookup', 'searchItems', 'resolveExternal',
    ]
    expect(expectedMethods.every((name) => typeof api[name as keyof typeof api] === 'function')).toBe(true)

    await api.getTags()
    expect(requests).toEqual(['/api/libraries/demo/tags'])
    expect(Object.keys(await import('./sagaApi'))).toEqual(['createSagaApi'])
  })
})

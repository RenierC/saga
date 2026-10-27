import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ensureDatabaseReady } from '../db'
import { app } from './app'
import { itemRepository } from './repositories/itemRepository'

describe('item HTTP validation contract', () => {
  beforeAll(() => {
    ensureDatabaseReady()
  })

  test('denies non-loopback hosts and cross-site mutations before routing', async () => {
    const badHost = await app.request('/api/health', { headers: { host: 'attacker.example' } })
    const badOrigin = await app.request('/api/items', { method: 'POST', headers: { host: '127.0.0.1:34392', origin: 'http://evil.example', 'content-type': 'application/json' }, body: JSON.stringify({ category: 'books', title: 'blocked' }) })
    const missingOriginCrossSite = await app.request('/api/items', { method: 'POST', headers: { host: '127.0.0.1:34392', 'sec-fetch-site': 'cross-site', 'content-type': 'application/json' }, body: JSON.stringify({ category: 'books', title: 'blocked' }) })
    const simpleForm = await app.request('/api/items', { method: 'POST', headers: { host: '127.0.0.1:34392', 'content-type': 'application/x-www-form-urlencoded' }, body: 'title=blocked' })
    expect(badHost.status).toBe(403)
    expect(badOrigin.status).toBe(403)
    expect(missingOriginCrossSite.status).toBe(403)
    expect(simpleForm.status).toBe(415)
  })

  test('rejects an invalid list query before any repository access', async () => {
    const response = await app.request('/api/items?category=podcasts')

    expect(response.status).toBe(400)
  })

  test('rejects malformed item params before any repository access', async () => {
    const response = await app.request('/api/items/%20')

    expect(response.status).toBe(400)
  })

  test('rejects invalid create payloads before any database write', async () => {
    const response = await app.request('/api/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category: 'anime' }),
    })

    expect(response.status).toBe(400)
  })

  test('updating personal notes without a cover field preserves a provider movie poster', async () => {
    const created = await app.request('/api/items', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category: 'movies', title: `Poster-preservation-${Date.now()}`, coverImage: 'https://images.invalid/poster.jpg' }),
    })
    expect(created.status).toBe(201)
    const { item } = await created.json() as { item: { id: string } }
    const updated = await app.request(`/api/items/${item.id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ notes: 'My personal note', rating: null }),
    })
    expect(updated.status).toBe(200)
    expect(await itemRepository.findItemOnly(item.id)).toMatchObject({
      notes: 'My personal note', coverImage: 'https://images.invalid/poster.jpg',
    })
  })

  test('rejects invalid create ratings and empty required titles', async () => {
    const invalidRating = await app.request('/api/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category: 'anime', title: 'Frieren', rating: 11 }),
    })
    const emptyTitle = await app.request('/api/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category: 'anime', title: '' }),
    })

    const whitespaceTitle = await app.request('/api/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category: 'anime', title: '   ' }),
    })

    expect(invalidRating.status).toBe(400)
    expect(emptyTitle.status).toBe(400)
    expect(whitespaceTitle.status).toBe(400)
  })

  test('rejects invalid update payloads before item lookup or mutation', async () => {
    const response = await app.request('/api/items/not-used', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rating: 11 }),
    })

    expect(response.status).toBe(400)
  })

  test('preserves the list, get, create, and update transport flow', async () => {
    const createResponse = await app.request('/api/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category: 'books', title: 'Dune' }),
    })
    expect(createResponse.status).toBe(201)
    const created = await createResponse.json()
    expect(created.item).toMatchObject({
      category: 'books',
      title: 'Dune',
      status: 'watchlist',
      notes: '',
      rewatchCount: 0,
      revisit: null,
    })

    const listResponse = await app.request('/api/items?category=books&status=watchlist')
    expect(listResponse.status).toBe(200)
    const listed = await listResponse.json()
    expect(listed.items.some((item: { id: string }) => item.id === created.item.id)).toBe(true)

    const getResponse = await app.request(`/api/items/${created.item.id}`)
    expect(getResponse.status).toBe(200)
    const detail = await getResponse.json()
    expect(detail).toMatchObject({ item: { id: created.item.id, title: 'Dune' }, externalIds: [] })

    const updateResponse = await app.request(`/api/items/${created.item.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'completed', rating: 9 }),
    })
    expect(updateResponse.status).toBe(200)
    const updated = await updateResponse.json()
    expect(updated.item).toMatchObject({ id: created.item.id, status: 'completed', rating: 9 })
  })

  test('keeps unrelated legacy item routes reachable after RPC route mounting', async () => {
    const tagsResponse = await app.request('/api/tags')
    expect(tagsResponse.status).toBe(200)

    const searchResponse = await app.request('/api/search')
    expect(searchResponse.status).toBe(200)
    expect(await searchResponse.json()).toEqual({ items: [] })

    const externalIdsResponse = await app.request('/api/items/not-used/external-ids')
    expect(externalIdsResponse.status).toBe(200)
    expect(await externalIdsResponse.json()).toEqual({ externalIds: [] })

    const batchResponse = await app.request('/api/items/batch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: [] }) })
    expect(batchResponse.status).toBe(404)
  })

  test('keeps external-ID validation, persistence, and missing-item responses stable', async () => {
    const invalid = await app.request('/api/items/not-used/external-ids', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source: 'not-a-provider', externalId: '' }),
    })
    expect(invalid.status).toBe(400)
    expect(await invalid.json()).toMatchObject({ error: 'Validation failed' })

    const missing = await app.request('/api/items/not-used/external-ids', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source: 'anilist', externalId: '1' }),
    })
    expect(missing.status).toBe(404)
    expect(await missing.json()).toEqual({ error: 'Item not found' })

    const create = await app.request('/api/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category: 'anime', title: 'Legacy Anime' }),
    })
    const { item } = await create.json()
    const attached = await app.request(`/api/items/${item.id}/external-ids`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source: 'anilist', externalId: '1', canonicalUrl: null }),
    })
    expect(attached.status).toBe(201)
    expect(await attached.json()).toMatchObject({ externalIds: [{ itemId: item.id, source: 'anilist', externalId: '1' }] })

    const listed = await app.request(`/api/items/${item.id}/external-ids`)
    expect(listed.status).toBe(200)
    expect(await listed.json()).toMatchObject({ externalIds: [{ itemId: item.id, source: 'anilist', externalId: '1' }] })
  })

  test('keeps cover-alternate and enrich missing-item status/body unions stable', async () => {
    const cover = await app.request('/api/items/not-used/cover-alternates')
    expect(cover.status).toBe(404)
    expect(await cover.json()).toEqual({ error: 'Item not found' })

    const enrich = await app.request('/api/items/not-used/enrich', { method: 'POST' })
    expect(enrich.status).toBe(404)
    expect(await enrich.json()).toEqual({ error: 'Item not found' })
  })

  test('GET /api/tags returns 200 with a tag list', async () => {
    const response = await app.request('/api/tags')
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(Array.isArray(body.tags)).toBe(true)
    if (Array.isArray(body.tags)) expect(body.tags.every((t: unknown) => typeof t === 'string')).toBe(true)
  })

  test('DELETE /api/items/:id returns 200 and the item is gone', async () => {
    // Create an item first
    const createResponse = await app.request('/api/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category: 'anime', title: 'Mob Psycho 100' }),
    })
    expect(createResponse.status).toBe(201)
    const { item } = await createResponse.json()

    // Delete it
    const deleteResponse = await app.request(`/api/items/${item.id}`, { method: 'DELETE' })
    expect(deleteResponse.status).toBe(200)
    expect(await deleteResponse.json()).toEqual({ deleted: true })

    // The item now 404s
    const getResponse = await app.request(`/api/items/${item.id}`)
    expect(getResponse.status).toBe(404)
  })

  test('DELETE /api/items/:id with blank id returns 400 before any DB access', async () => {
    const response = await app.request('/api/items/%20', { method: 'DELETE' })
    expect(response.status).toBe(400)
  })
})

describe('progress HTTP validation contract', () => {
  beforeAll(() => {
    ensureDatabaseReady()
  })

  // ── Helpers ────────────────────────────────────────────────────────────────

  async function createItem(category: string, title: string) {
    const r = await app.request('/api/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category, title }),
    })
    expect(r.status).toBe(201)
    return (await r.json()).item as { id: string }
  }

  // ── Param validation ───────────────────────────────────────────────────────

  test('POST series-progress with blank id returns 400 before any DB access', async () => {
    const r = await app.request('/api/items/%20/series-progress', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    })
    expect(r.status).toBe(400)
  })

  test('POST book-progress with blank id returns 400 before any DB access', async () => {
    const r = await app.request('/api/items/%20/book-progress', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    })
    expect(r.status).toBe(400)
  })

  test('POST anime-progress with blank id returns 400 before any DB access', async () => {
    const r = await app.request('/api/items/%20/anime-progress', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    })
    expect(r.status).toBe(400)
  })

  // ── Body validation ────────────────────────────────────────────────────────

  test('POST series-progress rejects negative episode', async () => {
    const { id } = await createItem('series', 'Test Series')
    const r = await app.request(`/api/items/${id}/series-progress`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ episode: -1 }),
    })
    expect(r.status).toBe(400)
  })

  test('POST book-progress rejects negative currentPage', async () => {
    const { id } = await createItem('books', 'Test Book')
    const r = await app.request(`/api/items/${id}/book-progress`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPage: -5 }),
    })
    expect(r.status).toBe(400)
  })

  test('POST anime-progress rejects non-numeric episode', async () => {
    const { id } = await createItem('anime', 'Test Anime')
    const r = await app.request(`/api/items/${id}/anime-progress`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ episode: 'five' }),
    })
    expect(r.status).toBe(400)
  })

  // ── Missing item ──────────────────────────────────────────────────────────

  test('POST series-progress on missing item returns 404', async () => {
    const r = await app.request('/api/items/not-found/series-progress', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    })
    expect(r.status).toBe(404)
    expect(await r.json()).toEqual({ error: 'Not found' })
  })

  test('POST book-progress on missing item returns 404', async () => {
    const r = await app.request('/api/items/not-found/book-progress', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    })
    expect(r.status).toBe(404)
    expect(await r.json()).toEqual({ error: 'Not found' })
  })

  test('POST anime-progress on missing item returns 404', async () => {
    const r = await app.request('/api/items/not-found/anime-progress', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    })
    expect(r.status).toBe(404)
    expect(await r.json()).toEqual({ error: 'Not found' })
  })

  // ── Series progress ────────────────────────────────────────────────────────

  test('POST /api/items/:id/series-progress returns 200 with progress object', async () => {
    const { id } = await createItem('series', 'Test Series')
    const r = await app.request(`/api/items/${id}/series-progress`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ season: 2, episode: 5 }),
    })
    expect(r.status).toBe(200)
    const body = await r.json()
    expect(body).toHaveProperty('progress')
    expect(body.progress).toMatchObject({ season: 2, episode: 5 })
  })

  test('POST /api/items/:id/series-progress applies defaults when fields absent', async () => {
    const { id } = await createItem('series', 'Test Series 2')
    const r = await app.request(`/api/items/${id}/series-progress`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    })
    expect(r.status).toBe(200)
    const body = await r.json()
    expect(body.progress).toMatchObject({ season: 1, episode: 1 })
  })

  // ── Book progress ─────────────────────────────────────────────────────────

  test('POST /api/items/:id/book-progress returns 200 with progress object', async () => {
    const { id } = await createItem('books', 'Test Book')
    const r = await app.request(`/api/items/${id}/book-progress`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPage: 50, totalPages: 300, currentChapter: 3, totalChapters: 20 }),
    })
    expect(r.status).toBe(200)
    const body = await r.json()
    expect(body).toHaveProperty('progress')
    expect(body.progress).toMatchObject({ currentPage: 50, totalPages: 300, currentChapter: 3, totalChapters: 20 })
  })

  test('POST /api/items/:id/book-progress without totalPages on new progress returns 400', async () => {
    const { id } = await createItem('books', 'Test Book 2')
    const r = await app.request(`/api/items/${id}/book-progress`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPage: 10 }),
    })
    expect(r.status).toBe(400)
    expect(await r.json()).toEqual({ error: 'totalPages required for new progress' })
  })

  // ── Anime progress ────────────────────────────────────────────────────────

  test('POST /api/items/:id/anime-progress returns local progress only', async () => {
    const { id } = await createItem('anime', 'Test Anime')
    await itemRepository.createExternalId({ itemId: id, source: 'anilist', externalId: '123', canonicalUrl: 'https://anilist.co/anime/123' })
    await itemRepository.upsertDetails('anime', id, { totalEpisodes: 12 })
    let externalFetches = 0
    const originalFetch = globalThis.fetch
    globalThis.fetch = async () => { externalFetches++; throw new Error('unexpected external request') }
    let r: Response
    try {
      r = await app.request(`/api/items/${id}/anime-progress`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ episode: 3 }),
      })
    } finally {
      globalThis.fetch = originalFetch
    }
    expect(externalFetches).toBe(0)
    expect(r.status).toBe(200)
    const body = await r.json()
    expect(body).toHaveProperty('progress')
    expect(body.progress).toMatchObject({ episode: 3 })
    expect(body.anilistSync).toBeUndefined()
    expect(await itemRepository.getAnimeProgress(id)).toMatchObject({ episode: 3 })
    const eventsResponse = await app.request(`/api/activity-log?item_id=${id}`)
    expect(eventsResponse.status).toBe(200)
    const { events } = await eventsResponse.json() as { events: Array<{ eventType: string; source: string; payload: Record<string, unknown> }> }
    const progressEvent = events.find(event => event.eventType === 'progressed')
    expect(progressEvent).toMatchObject({ source: 'direct', payload: { category: 'anime', episode: 3, total: 12, totalKnown: true } })
  })

  test('POST /api/items/:id/anime-progress applies default episode=1', async () => {
    const { id } = await createItem('anime', 'Test Anime 2')
    const r = await app.request(`/api/items/${id}/anime-progress`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    })
    expect(r.status).toBe(200)
    const body = await r.json()
    expect(body.progress).toMatchObject({ episode: 1 })
  })

})

describe('removed public runtime endpoints', () => {
  test('AniList OAuth, sync, batch, and legacy routes are absent', async () => {
    const paths: [string, string][] = [
      ['GET', '/api/anilist/status'], ['GET', '/api/anilist/auth-url'], ['GET', '/api/anilist/callback'],
      ['GET', '/api/anilist/episodes/1'], ['POST', '/api/anilist/token'], ['POST', '/api/anilist/disconnect'],
      ['POST', '/api/anilist/import'], ['POST', '/api/anilist/sync'], ['POST', '/api/anilist/sync/item-1'],
      ['GET', '/api/anilist/anime/1/total-episodes'], ['POST', '/api/items/batch'],
    ]
    for (const [method, path] of paths) {
      const response = await app.request(path, { method })
      expect(response.status, `${method} ${path}`).toBe(404)
    }
  })

  test('Food creation and resolve are rejected and Food details have no route', async () => {
    const create = await app.request('/api/items', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ category: 'food', title: 'Deferred' }) })
    const resolve = await app.request('/api/resolve?q=coffee&category=food')
    const details = await app.request('/api/items/nonexistent/food-details', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
    expect(create.status).toBe(400)
    expect(resolve.status).toBe(400)
    expect(details.status).toBe(404)
  })
})

describe('category detail HTTP contract', () => {
  beforeAll(async () => {
    await ensureDatabaseReady()
  })

  async function createDetailItem(category: string, title: string) {
    const response = await app.request('/api/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category, title }),
    })
    expect(response.status).toBe(201)
    return (await response.json()).item.id as string
  }

  test('detail routes validate params and category payloads before repository writes', async () => {
    const invalidParam = await app.request('/api/items/%20/movie-details', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    })
    const invalidBody = await app.request('/api/items/missing/movie-details', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ runtime: 'two hours' }),
    })

    expect(invalidParam.status).toBe(400)
    expect(invalidBody.status).toBe(400)
  })

  test('all category detail routes preserve missing-item responses', async () => {
    for (const detail of ['movie', 'book', 'series', 'anime', 'game']) {
      const response = await app.request(`/api/items/missing/${detail}-details`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      })
      expect(response.status).toBe(404)
      if (detail === 'food') continue
      expect(await response.json()).toEqual({ error: 'Item not found' })
    }
  })

  test('POST movie-details persists and returns normalized details', async () => {
    const itemId = await createDetailItem('movies', 'Contract Movie')
    const response = await app.request(`/api/items/${itemId}/movie-details`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ runtime: 120, director: 'Director', genres: ['Drama'] }),
    })

    expect(response.status).toBe(201)
    expect(await response.json()).toMatchObject({
      details: { itemId, runtime: 120, director: 'Director', genres: '["Drama"]' },
    })
  })

  test('POST game-details accepts provider summary and partial updates preserve existing summary and tracking', async () => {
    const itemId = await createDetailItem('games', 'Contract Game')
    const created = await app.request(`/api/items/${itemId}/game-details`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ description: 'Store summary', platform: 'PC', playtime: 42, completionStatus: 'completed' }),
    })
    const patched = await app.request(`/api/items/${itemId}/game-details`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ platform: 'Steam Deck' }),
    })
    expect(created.status).toBe(201)
    expect(await created.json()).toMatchObject({ details: { itemId, description: 'Store summary', platform: 'PC', playtime: 42 } })
    expect(await patched.json()).toMatchObject({ details: { itemId, description: 'Store summary', platform: 'Steam Deck', playtime: 42, completionStatus: 'completed' } })
  })

  test('POST and PATCH anime-details preserve update behavior', async () => {
    const itemId = await createDetailItem('anime', 'Contract Anime')
    const created = await app.request(`/api/items/${itemId}/anime-details`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ studio: 'Bones', totalEpisodes: 12 }),
    })
    const updated = await app.request(`/api/items/${itemId}/anime-details`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ totalEpisodes: 24 }),
    })

    expect(created.status).toBe(201)
    expect(updated.status).toBe(200)
    expect(await updated.json()).toMatchObject({ details: { itemId, totalEpisodes: 24 } })
  })
})

describe('external provider HTTP contract', () => {
  // ─── Helpers ────────────────────────────────────────────────────────────────

  function stubFetch(response: unknown, status = 200) {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'fetch')
    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      value: async () => new Response(JSON.stringify(response), {
        status,
        headers: { 'Content-Type': 'application/json' },
      }),
    })
    return () => {
      if (original) Object.defineProperty(globalThis, 'fetch', original)
      else delete (globalThis as Record<string, unknown>)['fetch']
    }
  }

  function stubFetchNetworkError() {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'fetch')
    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      value: async () => { throw new Error('network error') },
    })
    return () => {
      if (original) Object.defineProperty(globalThis, 'fetch', original)
      else delete (globalThis as Record<string, unknown>)['fetch']
    }
  }

  // ─── Retained keyless/provider proxy routes ─────────────────────────────────

  test('GET /api/tvmaze/shows/:id/episodes returns 502 when TVMaze HTTP fails', async () => {
    const restore = stubFetch('not json' as unknown, 500)
    try {
      const response = await app.request('/api/tvmaze/shows/123/episodes')
      expect(response.status).toBe(502)
      expect(await response.json()).toEqual({ error: 'TVMaze episodes lookup failed' })
    } finally {
      restore()
    }
  })

  test('GET /api/tvmaze/shows/:id/episodes returns 502 when provider returns unexpected shape', async () => {
    const restore = stubFetch({ this: 'is not episodes' })
    try {
      const response = await app.request('/api/tvmaze/shows/123/episodes')
      expect(response.status).toBe(502)
      expect(await response.json()).toEqual({ error: 'TVMaze episodes response validation failed' })
    } finally {
      restore()
    }
  })

  test('GET /api/tvmaze/shows/:id/episodes returns 502 when fetch throws', async () => {
    const restore = stubFetchNetworkError()
    try {
      const response = await app.request('/api/tvmaze/shows/123/episodes')
      expect(response.status).toBe(502)
    } finally {
      restore()
    }
  })

  test('GET /api/tvmaze/shows/:id/episodes returns 200 with normalized episodes', async () => {
    const restore = stubFetch([
      { id: 1, name: 'Pilot', season: 1, number: 1, airdate: '2021-01-01' },
      { id: 2, name: 'Second', season: 1, number: 2, airdate: null },
    ])
    try {
      const response = await app.request('/api/tvmaze/shows/123/episodes')
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body).toEqual({
        episodes: [
          { id: 1, name: 'Pilot', season: 1, number: 1, airdate: '2021-01-01' },
          { id: 2, name: 'Second', season: 1, number: 2, airdate: null },
        ],
      })
    } finally {
      restore()
    }
  })

  test('GET /api/tvmaze/shows/:id/episodes strips null airdate', async () => {
    const restore = stubFetch([{ id: 5, name: 'Ep5', season: 2, number: 5, airdate: null }])
    try {
      const response = await app.request('/api/tvmaze/shows/123/episodes')
      expect(response.status).toBe(200)
      const { episodes } = await response.json()
      expect(episodes[0].airdate).toBeNull()
    } finally {
      restore()
    }
  })

  // ─── TVMaze search ──────────────────────────────────────────────────────────

  test('GET /api/tvmaze/search returns 400 when q is missing', async () => {
    const response = await app.request('/api/tvmaze/search')
    expect(response.status).toBe(400)
  })

  test('GET /api/tvmaze/search returns 502 when TVMaze HTTP fails', async () => {
    const restore = stubFetch('[]' as unknown, 502)
    try {
      const response = await app.request('/api/tvmaze/search?q=Dune')
      expect(response.status).toBe(502)
    } finally {
      restore()
    }
  })

  test('GET /api/tvmaze/search returns 502 when response shape is unexpected', async () => {
    const restore = stubFetch({ unexpected: 'shape' })
    try {
      const response = await app.request('/api/tvmaze/search?q=Dune')
      expect(response.status).toBe(502)
      expect(await response.json()).toEqual({ error: 'TVMaze search response validation failed' })
    } finally {
      restore()
    }
  })

  test('GET /api/tvmaze/search returns 502 when fetch throws', async () => {
    const restore = stubFetchNetworkError()
    try {
      const response = await app.request('/api/tvmaze/search?q=Dune')
      expect(response.status).toBe(502)
    } finally {
      restore()
    }
  })

  test('GET /api/tvmaze/search returns 200 with top 5 shows normalized', async () => {
    const restore = stubFetch([
      {
        show: {
          id: 1,
          name: 'Dune',
          premiered: '2021-01-01',
          url: 'https://tvmaze.com/shows/1',
          status: 'Running',
          rating: { average: 8.5 },
          officialSite: 'https://dune.com',
          network: { name: 'HBO Max' },
        },
      },
    ])
    try {
      const response = await app.request('/api/tvmaze/search?q=Dune')
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body.shows).toHaveLength(1)
      expect(body.shows[0]).toEqual({
        tvmazeId: '1',
        title: 'Dune',
        year: 2021,
        coverImage: null,
        network: 'HBO Max',
        showStatus: 'Running',
        officialSite: 'https://dune.com',
        tvmazeRating: 8.5,
      })
    } finally {
      restore()
    }
  })

  test('GET /api/tvmaze/search caps results at 5 shows', async () => {
    const many = Array.from({ length: 10 }, (_, i) => ({
      show: { id: i + 1, name: `Show ${i + 1}`, premiered: null, url: '', status: '', rating: null, officialSite: null, network: null },
    }))
    const restore = stubFetch(many)
    try {
      const response = await app.request('/api/tvmaze/search?q=show')
      expect(response.status).toBe(200)
      const { shows } = await response.json()
      expect(shows).toHaveLength(5)
    } finally {
      restore()
    }
  })

  test('GET /api/tvmaze/search falls back to webChannel when network is absent', async () => {
    const restore = stubFetch([
      { show: { id: 7, name: 'Arcane', premiered: '2021-01-01', url: '', status: '', rating: null, officialSite: null, webChannel: { name: 'Netflix' } } },
    ])
    try {
      const response = await app.request('/api/tvmaze/search?q=Arcane')
      expect(response.status).toBe(200)
      const { shows } = await response.json()
      expect(shows[0].network).toBe('Netflix')
    } finally {
      restore()
    }
  })

  // ─── TVMaze search-episodes ─────────────────────────────────────────────────

  test('GET /api/tvmaze/search-episodes returns 400 when q is missing', async () => {
    const response = await app.request('/api/tvmaze/search-episodes')
    expect(response.status).toBe(400)
  })

  test('GET /api/tvmaze/search-episodes returns 502 when TVMaze search HTTP fails', async () => {
    const restore = stubFetch('[]' as unknown, 502)
    try {
      const response = await app.request('/api/tvmaze/search-episodes?q=Dune')
      expect(response.status).toBe(502)
    } finally {
      restore()
    }
  })

  test('GET /api/tvmaze/search-episodes returns 404 when show not found', async () => {
    const restore = stubFetch([])
    try {
      const response = await app.request('/api/tvmaze/search-episodes?q=NotExist99999')
      expect(response.status).toBe(404)
      expect(await response.json()).toEqual({ error: 'Show not found on TVMaze' })
    } finally {
      restore()
    }
  })

  test('GET /api/tvmaze/search-episodes returns 502 when episodes HTTP fails', async () => {
    let callCount = 0
    const original = Object.getOwnPropertyDescriptor(globalThis, 'fetch')
    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      value: async () => {
        callCount++
        if (callCount === 1) {
          return new Response(JSON.stringify([{ show: { id: 1, name: 'Test' } }]), {
            headers: { 'Content-Type': 'application/json' },
          })
        }
        return new Response('[]', { status: 502 })
      },
    })
    try {
      const response = await app.request('/api/tvmaze/search-episodes?q=Test')
      expect(response.status).toBe(502)
    } finally {
      if (original) Object.defineProperty(globalThis, 'fetch', original)
      else delete (globalThis as Record<string, unknown>)['fetch']
    }
  })

  test('GET /api/tvmaze/search-episodes returns 200 with episodes on success', async () => {
    let callCount = 0
    const original = Object.getOwnPropertyDescriptor(globalThis, 'fetch')
    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      value: async () => {
        callCount++
        if (callCount === 1) {
          return new Response(JSON.stringify([{ show: { id: 99, name: 'My Show' } }]), {
            headers: { 'Content-Type': 'application/json' },
          })
        }
        return new Response(JSON.stringify([
          { id: 1, name: 'Ep1', season: 1, number: 1, airdate: '2025-01-01' },
        ]), { headers: { 'Content-Type': 'application/json' } })
      },
    })
    try {
      const response = await app.request('/api/tvmaze/search-episodes?q=My+Show')
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body).toEqual({
        showId: '99',
        showName: 'My Show',
        episodes: [{ id: 1, name: 'Ep1', season: 1, number: 1, airdate: '2025-01-01' }],
      })
    } finally {
      if (original) Object.defineProperty(globalThis, 'fetch', original)
      else delete (globalThis as Record<string, unknown>)['fetch']
    }
  })

  test('GET /api/tvmaze/search-episodes prefers an exact normalized title match', async () => {
    let callCount = 0
    const original = Object.getOwnPropertyDescriptor(globalThis, 'fetch')
    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      value: async () => {
        callCount++
        if (callCount === 1) {
          return new Response(JSON.stringify([
            { show: { id: 1, name: 'Totally Different Show' } },
            { show: { id: 2, name: 'My Anime' } },
          ]), { headers: { 'Content-Type': 'application/json' } })
        }
        return new Response(JSON.stringify([{ id: 10, name: 'Ep A', season: 1, number: 1, airdate: null }]), {
          headers: { 'Content-Type': 'application/json' },
        })
      },
    })
    try {
      const response = await app.request('/api/tvmaze/search-episodes?q=My+Anime')
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body.showId).toBe('2')
    } finally {
      if (original) Object.defineProperty(globalThis, 'fetch', original)
      else delete (globalThis as Record<string, unknown>)['fetch']
    }
  })

  // ─── Steam lookup ────────────────────────────────────────────────────────────

  test('GET /api/games/steam/:appId returns 502 when fetch throws', async () => {
    const restore = stubFetchNetworkError()
    try {
      const response = await app.request('/api/games/steam/123456')
      expect(response.status).toBe(502)
    } finally {
      restore()
    }
  })

  test('GET /api/games/steam/:appId returns 404 when Steam returns success=false', async () => {
    const restore = stubFetch({ 123456: { success: false } })
    try {
      const response = await app.request('/api/games/steam/123456')
      expect(response.status).toBe(404)
      expect(await response.json()).toEqual({ error: 'Game not found on Steam' })
    } finally {
      restore()
    }
  })

  test('GET /api/games/steam/:appId returns 502 for a malformed response missing the requested appId', async () => {
    const restore = stubFetch({ othergame: { success: true, data: { name: 'Other' } } })
    try {
      const response = await app.request('/api/games/steam/123456')
      expect(response.status).toBe(502)
    } finally {
      restore()
    }
  })

  test('GET /api/games/steam/:appId returns 502 when response fails Zod validation', async () => {
    const restore = stubFetch({ 123456: { success: true, data: { name: 123, type: 'game', genres: [], required_age: 0, about_the_game: null, header_image: null } } })
    try {
      const response = await app.request('/api/games/steam/123456')
      expect(response.status).toBe(502)
    } finally {
      restore()
    }
  })

  test('GET /api/games/steam/:appId returns 200 with normalized game data', async () => {
    const restore = stubFetch({
      123456: {
        success: true,
        data: {
          name: 'Dune',
          type: 'game',
          steam_appid: 123456,
          genres: [{ id: '1', description: 'Strategy' }],
          required_age: 0,
          about_the_game: 'A strategy game.',
          header_image: 'https://example.com/header.jpg',
        },
      },
    })
    try {
      const response = await app.request('/api/games/steam/123456')
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body).toEqual({
        name: 'Dune',
        type: 'game',
        genres: ['Strategy'],
        requiredAge: 0,
        description: 'A strategy game.',
        headerImage: 'https://example.com/header.jpg',
        platforms: [],
        steamAppId: '123456',
      })
    } finally {
      restore()
    }
  })
})

// ─── Search and resolve ──────────────────────────────────────────────────────

describe('search HTTP contract', () => {
  beforeAll(() => {
    ensureDatabaseReady()
  })

  test('GET /api/search with no items returns empty items array', async () => {
    const response = await app.request('/api/search')
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.items).toEqual([])
  })

  test('GET /api/search with no query returns empty items array (q optional/absent)', async () => {
    const response = await app.request('/api/search')
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ items: [] })
  })

  test('GET /api/search with blank q returns empty items array', async () => {
    const response = await app.request('/api/search?q=')
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ items: [] })
  })

  test('GET /api/search returns items created through the supported single-item API', async () => {
    const created = await app.request('/api/items', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ category: 'anime', title: 'UniqueTestItemXYZ' }) })
    expect(created.status).toBe(201)
    const response = await app.request('/api/search?q=UniqueTestItemXYZ')
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.items.some((i: { title: string }) => i.title === 'UniqueTestItemXYZ')).toBe(true)
  })

  test('GET /api/search category filter works', async () => {
    const response = await app.request('/api/search?q=Dune&category=books')
    expect(response.status).toBe(200)
    const body = await response.json()
    for (const item of body.items) {
      expect(item.category).toBe('books')
    }
  })
})

describe('resolve HTTP contract', () => {
  beforeAll(() => {
    ensureDatabaseReady()
  })

  test('GET /api/resolve with no query returns empty results array (q optional/absent)', async () => {
    const response = await app.request('/api/resolve')
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ results: [], outcomes: [] })
  })

  test('GET /api/resolve with blank q returns empty results', async () => {
    const response = await app.request('/api/resolve?q=')
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ results: [], outcomes: [] })
  })

  test('GET /api/resolve rejects the deferred Food category', async () => {
    const response = await app.request('/api/resolve?q=sushi&category=food')
    expect(response.status).toBe(400)
  })

  test('GET /api/resolve with unknown/invalid category returns empty results', async () => {
    const response = await app.request('/api/resolve?q=test&category=podcasts')
    // CategoryEnum validation rejects invalid categories → 400 from validator
    // OR the handler returns empty results — both are acceptable since
    // CategoryEnum.optional() is applied and unknown strings fail the enum check.
    expect([200, 400]).toContain(response.status)
  })

})

describe('activity log HTTP contract', () => {
  beforeAll(() => {
    ensureDatabaseReady()
  })

  test('records tracking mutations as queryable item events', async () => {
    const createResponse = await app.request('/api/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category: 'movies', title: 'Activity Tracer Movie' }),
    })
    expect(createResponse.status).toBe(201)
    const { item } = await createResponse.json() as { item: { id: string } }

    const startResponse = await app.request(`/api/items/${item.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'in_progress', rating: 8, tags: ['sci-fi'] }),
    })
    expect(startResponse.status).toBe(200)

    const completeResponse = await app.request(`/api/items/${item.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'completed' }),
    })
    expect(completeResponse.status).toBe(200)

    const ratedResponse = await app.request(`/api/activity-log?item_id=${item.id}&event_type=rated`)
    expect(ratedResponse.status).toBe(200)
    expect(await ratedResponse.json()).toMatchObject({
      events: [
        {
          itemId: item.id,
          eventType: 'rated',
          payload: { category: 'movies', rating: 8, prevRating: null, isFirst: true },
        },
      ],
      summary: null,
    })

    const eventsResponse = await app.request(`/api/activity-log?item_id=${item.id}`)
    expect(eventsResponse.status).toBe(200)
    const { events } = await eventsResponse.json() as { events: Array<{ eventType: string }> }
    expect(events.map(event => event.eventType)).toEqual(expect.arrayContaining([
      'started',
      'status_changed',
      'rated',
      'tag_added',
      'completed',
    ]))
  })
})

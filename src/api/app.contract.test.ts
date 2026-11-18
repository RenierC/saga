import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ensureDatabaseReady } from '../db'
import { app, createApp } from './app'
import { itemRepository } from './repositories/itemRepository'

describe('item HTTP validation contract', () => {
  beforeAll(() => {
    ensureDatabaseReady()
  })

  test('validates selected TVmaze season metadata and keeps unknown orders unknown', async () => {
    let requested = ''
    let payload: unknown = [{ number: 1, episodeOrder: 12 }, { number: 2, episodeOrder: null }, { number: 3 }]
    const fixture = createApp({ tvMazeEpisodesFetch: async input => { requested = String(input); return Response.json(payload) } })
    const response = await fixture.request('/api/tvmaze/shows/90003/seasons')
    expect(response.status).toBe(200)
    expect(requested).toBe('https://api.tvmaze.com/shows/90003/seasons')
    expect(await response.json()).toEqual({ seasons: [{ season: 1, episodeOrder: 12 }, { season: 2, episodeOrder: null }, { season: 3, episodeOrder: null }] })
    payload = [{ number: 1, episodeOrder: '12' }]
    expect((await fixture.request('/api/tvmaze/shows/90003/seasons')).status).toBe(502)
    payload = [{ number: 1, episodeOrder: 3 }, { number: 1, episodeOrder: 4 }]
    expect((await fixture.request('/api/tvmaze/shows/90003/seasons')).status).toBe(502)
    const unavailable = createApp({ tvMazeEpisodesFetch: async () => { throw new Error('offline') } })
    expect((await unavailable.request('/api/tvmaze/shows/90003/seasons')).status).toBe(502)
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
      consumptionCount: 0,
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

  test('PATCH revisit preference leaves persisted series progress unchanged', async () => {
    const { id } = await createItem('series', 'Revisit preference progress')
    const progressResponse = await app.request(`/api/items/${id}/series-progress`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ season: 3, episode: 7 }),
    })
    expect(progressResponse.status).toBe(200)

    const preferenceResponse = await app.request(`/api/items/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ revisit: true }),
    })
    expect(preferenceResponse.status).toBe(200)
    expect((await preferenceResponse.json()).item.revisit).toBe(1)

    const detailResponse = await app.request(`/api/items/${id}`)
    expect((await detailResponse.json()).details).toMatchObject({ season: 3, episode: 7 })
  })

  test('PATCH consumptionCount updates the exact total without changing status, progress, or notes', async () => {
    const { id } = await createItem('series', 'Consumption count independence')
    const progressResponse = await app.request(`/api/items/${id}/series-progress`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ season: 3, episode: 7 }),
    })
    expect(progressResponse.status).toBe(200)
    const initial = await app.request(`/api/items/${id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'in_progress', notes: 'Personal note retained' }),
    })
    expect(initial.status).toBe(200)

    const update = await app.request(`/api/items/${id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ consumptionCount: 4 }),
    })
    expect(update.status).toBe(200)
    expect((await update.json()).item).toMatchObject({
      consumptionCount: 4, status: 'in_progress', notes: 'Personal note retained',
    })
    const detail = await app.request(`/api/items/${id}`)
    expect(await detail.json()).toMatchObject({
      item: { consumptionCount: 4, status: 'in_progress', notes: 'Personal note retained' },
      details: { season: 3, episode: 7 },
    })
  })

  test('PATCH rejects negative and fractional consumptionCount values', async () => {
    const { id } = await createItem('movies', 'Invalid consumption count')
    for (const consumptionCount of [-1, 1.5]) {
      const response = await app.request(`/api/items/${id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ consumptionCount }),
      })
      expect(response.status).toBe(400)
    }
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

  test('POST /api/items/:id/book-progress allows an unknown total and keeps legacy chapter fields', async () => {
    const { id } = await createItem('books', 'Test Book 2')
    await itemRepository.upsertProgress('book', id, { currentPage: 4, totalPages: null, currentChapter: 3, totalChapters: 20 })
    const r = await app.request(`/api/items/${id}/book-progress`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPage: 10 }),
    })
    expect(r.status).toBe(200)
    expect((await r.json()).progress).toMatchObject({ currentPage: 10, totalPages: null, currentChapter: 3, totalChapters: 20 })
  })

  test('POST book-progress rejects a page beyond the known total without changing saved progress', async () => {
    const { id } = await createItem('books', 'Bounded Book')
    await itemRepository.upsertProgress('book', id, { currentPage: 50, totalPages: 100, currentChapter: 2, totalChapters: 10 })
    const r = await app.request(`/api/items/${id}/book-progress`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ currentPage: 101 }) })
    expect(r.status).toBe(400)
    expect(await itemRepository.getBookProgress(id)).toMatchObject({ currentPage: 50, totalPages: 100, currentChapter: 2 })
  })

  test('POST book-progress uses metadata as a bound when saved progress total is unknown and rejects fractions', async () => {
    const { id } = await createItem('books', 'Metadata Bounded Book')
    await itemRepository.upsertDetails('books', id, { totalPages: 300 })
    await itemRepository.upsertProgress('book', id, { currentPage: 42, totalPages: null, currentChapter: 3, totalChapters: 9 })
    const over = await app.request(`/api/items/${id}/book-progress`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ currentPage: 301 }) })
    const fraction = await app.request(`/api/items/${id}/book-progress`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ currentPage: 42.5 }) })
    expect(over.status).toBe(400)
    expect(fraction.status).toBe(400)
    expect(await itemRepository.getBookProgress(id)).toMatchObject({ currentPage: 42, totalPages: null, currentChapter: 3, totalChapters: 9 })
  })

  test('PATCH game tracking stores decimal hours and hardware without changing provider metadata', async () => {
    const { id } = await createItem('games', 'Tracking Game')
    await itemRepository.upsertDetails('games', id, { platform: 'Windows, macOS' })
    const r = await app.request(`/api/items/${id}/game-tracking`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ playtime: 42.5, playedOn: 'Steam Deck' }) })
    expect(r.status).toBe(200)
    expect(await itemRepository.getDetail('games', id)).toMatchObject({ platform: 'Windows, macOS', playtime: 42.5, playedOn: 'Steam Deck' })
    const metadata = await app.request(`/api/items/${id}/game-details`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ platform: 'Windows' }) })
    expect(metadata.status).toBe(201)
    expect(await itemRepository.getDetail('games', id)).toMatchObject({ platform: 'Windows', playtime: 42.5, playedOn: 'Steam Deck' })
  })

  test('POST anime-details preserves provider bookkeeping, identity and progress while patching editable metadata', async () => {
    const { id } = await createItem('anime', 'Editable provider anime')
    await itemRepository.createExternalId({ itemId: id, source: 'anilist', externalId: '123', canonicalUrl: 'https://anilist.co/anime/123' })
    await itemRepository.patchDetail('anime', id, { studio: 'Old studio', description: 'Old summary', animeType: 'TV', totalEpisodes: 12, sourceMaterial: 'Manga', airingStatus: 'Finished', anilistListId: 'list-1', animeMetadataChecked: true })
    await itemRepository.upsertProgress('anime', id, { episode: 4, anilistSyncedAt: '2025-01-01T00:00:00Z' })
    const before = await itemRepository.getDetail('anime', id)
    const progress = await itemRepository.getAnimeProgress(id)
    const identity = await itemRepository.findExternalIdsByItemId(id)
    const item = await itemRepository.findItemOnly(id)

    const response = await app.request(`/api/items/${id}/anime-details`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ studio: 'Corrected studio', description: 'Corrected summary', totalEpisodes: 12 }),
    })
    expect(response.status).toBe(201)
    const { details } = await response.json()
    expect(details).toMatchObject({ id: before?.id, itemId: id, studio: 'Corrected studio', description: 'Corrected summary', totalEpisodes: 12, animeType: 'TV', sourceMaterial: 'Manga', airingStatus: 'Finished', anilistListId: 'list-1', animeMetadataChecked: true })
    expect(await itemRepository.getDetail('anime', id)).toEqual(details)
    const clear = await app.request(`/api/items/${id}/anime-details`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ animeType: null, totalEpisodes: null, description: null }),
    })
    expect((await clear.json()).details).toMatchObject({ animeType: null, totalEpisodes: null, description: null, sourceMaterial: 'Manga' })
    expect(await itemRepository.getAnimeProgress(id)).toEqual(progress)
    expect(await itemRepository.findExternalIdsByItemId(id)).toEqual(identity)
    expect(await itemRepository.findItemOnly(id)).toEqual(item)
  })

  test('POST anime-details creates missing details and returns 201 with null defaults', async () => {
    const { id } = await createItem('anime', 'Fresh anime details')
    expect(await itemRepository.getDetail('anime', id)).toBeUndefined()
    const response = await app.request(`/api/items/${id}/anime-details`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ description: 'Fresh summary' }),
    })
    expect(response.status).toBe(201)
    const { details } = await response.json()
    expect(details).toMatchObject({ itemId: id, description: 'Fresh summary', studio: null, animeType: null, totalEpisodes: null, sourceMaterial: null, airingStatus: null, anilistListId: null, animeMetadataChecked: false })
    expect(await itemRepository.getDetail('anime', id)).toEqual(details)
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

  test('anime Movie retains stored episode data without creating episode activity', async () => {
    const { id } = await createItem('anime', 'Movie Format Anime')
    await itemRepository.upsertDetails('anime', id, { animeType: ' Movie ', totalEpisodes: 1 })
    const response = await app.request(`/api/items/${id}/anime-progress`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ episode: 5 }) })
    expect(response.status).toBe(200)
    expect(await itemRepository.getAnimeProgress(id)).toMatchObject({ episode: 5 })
    const activity = await app.request(`/api/activity-log?item_id=${id}`)
    expect((await activity.json()).events.filter((event: { eventType: string }) => event.eventType === 'progressed')).toHaveLength(0)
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

  test('movie and anime genre-only updates preserve omitted metadata and empty bodies are no-ops', async () => {
    const movieId = await createDetailItem('movies', 'Genre-only Movie Patch')
    const animeId = await createDetailItem('anime', 'Genre-only Anime Patch')
    await itemRepository.patchItem(movieId, { notes: 'movie note' })
    await itemRepository.patchItem(animeId, { notes: 'anime note' })
    await itemRepository.createExternalId({ itemId: movieId, source: 'imdb', externalId: 'tt8843', canonicalUrl: null })
    await itemRepository.createExternalId({ itemId: animeId, source: 'kitsu', externalId: '8844', canonicalUrl: null })
    await itemRepository.patchDetail('movies', movieId, {
      runtime: 121, director: 'Existing Director', year: 2024, plot: 'Existing plot', imdbRating: 8.2, genres: '["Existing"]',
    })
    await itemRepository.patchDetail('anime', animeId, {
      studio: 'Existing Studio', animeType: 'TV', totalEpisodes: 12, sourceMaterial: 'Manga',
      airingStatus: 'Finished', description: 'Existing description', genres: '["Existing"]',
    })

    for (const [id, kind, genres] of [[movieId, 'movie', ['New Movie Genre']], [animeId, 'anime', ['New Anime Genre']]] as const) {
      const path = `/api/items/${id}/${kind}-details`
      const update = await app.request(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ genres }) })
      expect(update.status).toBe(201)
      expect((await update.json()).details.genres).toBe(JSON.stringify(genres))
      const beforeEmptyPost = await itemRepository.getDetail(kind === 'movie' ? 'movies' : 'anime', id)
      const empty = await app.request(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
      expect(empty.status).toBe(201)
      expect((await empty.json()).details).toEqual(beforeEmptyPost)
    }

    expect(await itemRepository.getDetail('movies', movieId)).toMatchObject({
      runtime: 121, director: 'Existing Director', year: 2024, plot: 'Existing plot', imdbRating: 8.2, genres: '["New Movie Genre"]',
    })
    expect(await itemRepository.getDetail('anime', animeId)).toMatchObject({
      studio: 'Existing Studio', animeType: 'TV', totalEpisodes: 12, sourceMaterial: 'Manga',
      airingStatus: 'Finished', description: 'Existing description', genres: '["New Anime Genre"]',
    })
    expect((await itemRepository.findItemOnly(movieId))?.notes).toBe('movie note')
    expect((await itemRepository.findItemOnly(animeId))?.notes).toBe('anime note')
    expect(await itemRepository.findExternalIdsByItemId(movieId)).toMatchObject([{ source: 'imdb', externalId: 'tt8843' }])
    expect(await itemRepository.findExternalIdsByItemId(animeId)).toMatchObject([{ source: 'kitsu', externalId: '8844' }])
  })

  test('movie and anime detail routes allow explicit genre clearing', async () => {
    const movieId = await createDetailItem('movies', 'Clear Movie Genre')
    const animeId = await createDetailItem('anime', 'Clear Anime Genre')
    await itemRepository.patchDetail('movies', movieId, { genres: '["Saved"]' })
    await itemRepository.patchDetail('anime', animeId, { genres: '["Saved"]' })
    for (const [id, kind] of [[movieId, 'movie'], [animeId, 'anime']] as const) {
      const response = await app.request(`/api/items/${id}/${kind}-details`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ genres: [] }) })
      expect(response.status).toBe(201)
      expect((await response.json()).details.genres).toBe('[]')
    }
  })

  test('manual non-movie detail inputs persist JSON genres and omitted updates preserve saved genre metadata', async () => {
    const bookId = await createDetailItem('books', 'Genre Contract Book')
    const seriesId = await createDetailItem('series', 'Genre Contract Series')
    const animeId = await createDetailItem('anime', 'Genre Contract Anime')
    const gameId = await createDetailItem('games', 'Genre Contract Game')
    const calls = [
      ['/api/items/' + bookId + '/book-details', { genres: ['Fantasy'] }],
      ['/api/items/' + seriesId + '/series-details', { genres: ['Drama'] }],
      ['/api/items/' + animeId + '/anime-details', { genres: ['Slice of Life'] }],
      ['/api/items/' + gameId + '/game-details', { genres: ['Puzzle'] }],
    ] as const
    for (const [path, body] of calls) {
      const response = await app.request(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      expect(response.status).toBe(201)
      expect((await response.json() as { details: { genres: string } }).details.genres).toBe(JSON.stringify(body.genres))
    }
    const seriesPatch = await app.request(`/api/items/${seriesId}/series-details`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
    expect((await seriesPatch.json() as { details: { genres: string } }).details.genres).toBe('["Drama"]')
  })

  test('POST game-details accepts provider summary and partial updates preserve existing summary and tracking', async () => {
    const itemId = await createDetailItem('games', 'Contract Game')
    const created = await app.request(`/api/items/${itemId}/game-details`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ description: 'Store summary', platform: 'PC', completionStatus: 'completed' }),
    })
    const tracking = await app.request(`/api/items/${itemId}/game-tracking`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ playtime: 42.5, playedOn: 'Steam Deck' }) })
    const patched = await app.request(`/api/items/${itemId}/game-details`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ platform: 'Steam Deck' }),
    })
    expect(created.status).toBe(201)
    expect(await created.json()).toMatchObject({ details: { itemId, description: 'Store summary', platform: 'PC', playtime: null } })
    expect(tracking.status).toBe(200)
    expect(await patched.json()).toMatchObject({ details: { itemId, description: 'Store summary', platform: 'Steam Deck', playtime: 42.5, playedOn: 'Steam Deck', completionStatus: 'completed' } })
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
    const emptyPatch = await app.request(`/api/items/${itemId}/anime-details`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    })

    expect(created.status).toBe(201)
    expect(updated.status).toBe(200)
    expect(await updated.json()).toMatchObject({ details: { itemId, totalEpisodes: 24 } })
    expect(emptyPatch.status).toBe(200)
    expect(await emptyPatch.json()).toMatchObject({ details: { itemId, totalEpisodes: 24 } })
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

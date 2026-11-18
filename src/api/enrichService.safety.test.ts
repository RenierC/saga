import { beforeAll, describe, expect, test } from 'bun:test'
import { KitsuService } from './services/kitsuService'
import type { ResolverResult } from '@saga/shared/types'
import { CinemetaService } from './services/cinemetaService'

Bun.env.SAGA_DB_PATH ??= ':memory:'
const { ensureDatabaseReady } = await import('../db')
const { itemRepository } = await import('./repositories/itemRepository')
const { EnrichService } = await import('./services/enrichService')

let sequence = 0
async function item(category: 'books' | 'movies' | 'games' | 'anime' | 'series', title: string, identity?: { source: string; externalId: string; canonicalUrl: string | null }, fields: Record<string, unknown> = {}) {
  const created = await itemRepository.create({
    category, title, status: 'in_progress', notes: 'my notes', rating: 4,
    tags: ['kept'], year: 2001, coverImage: 'user-cover', ...fields,
    ...(identity ? { providerIdentity: identity } : {}),
  } as never)
  return { ...created, _testKey: ++sequence }
}

describe('real EnrichService safety regressions', () => {
  beforeAll(() => ensureDatabaseReady())


  test('selected later Kitsu candidate keeps exact provenance and preserves curated item data through enrichment and reload', async () => {
    const fixture = (id: string, canonicalTitle: string) => ({
      id, type: 'anime', attributes: { canonicalTitle, startDate: '2001-04-01', synopsis: `Synopsis for ${id}`, episodeCount: id === '42' ? 12 : 24, showType: 'TV', status: 'finished', posterImage: { small: `https://images.test/${id}.jpg` } },
    })
    const kitsu = new KitsuService({ fetch: async input => String(input).includes('/anime?')
      ? Response.json({ data: [fixture('41', 'First title'), fixture('42', 'Selected title')] })
      : Response.json({ data: fixture('42', 'Selected title') }, { headers: { 'cache-control': 'max-age=0, private, must-revalidate' } }) })
    const candidates: ResolverResult[] = await kitsu.searchByTitle('query')
    const selected = candidates[1]
    const created = await item('anime', 'User curated anime title', { source: selected.source, externalId: selected.externalId, canonicalUrl: selected.canonicalUrl }, { year: 2010, coverImage: 'curated-cover' })
    const service = new EnrichService({ kitsuService: kitsu })
    const result = await service.enrichItem(created.id)
    const reloaded = await itemRepository.findById(created.id)
    const ids = await itemRepository.findExternalIdsByItemId(created.id)
    expect(selected.externalId).toBe('42')
    expect(result).toMatchObject({ enriched: true, details: { totalEpisodes: 12, animeType: 'TV', airingStatus: 'finished' } })
    expect(reloaded?.item).toMatchObject({ title: 'User curated anime title', notes: 'my notes', year: 2010, coverImage: 'curated-cover', status: 'in_progress', rating: 4 })
    expect(reloaded?.details).toMatchObject({ totalEpisodes: 12, description: 'Synopsis for 42' })
    expect(ids).toMatchObject([{ source: 'kitsu', externalId: '42', canonicalUrl: 'https://kitsu.io/anime/42' }])
  })

  test('legacy AniList identity is never looked up as Kitsu during enrichment', async () => {
    let calls = 0
    const created = await item('anime', `Legacy anime ${++sequence}`, { source: 'anilist', externalId: '42', canonicalUrl: 'https://anilist.co/anime/42' })
    const result = await new EnrichService({ kitsuService: { fetchAnimeById: async () => { calls++; return null } } }).enrichItem(created.id)
    expect(result).toEqual({ skipped: true, reason: 'no_provider_identity' })
    expect(calls).toBe(0)
    expect(await itemRepository.findExternalIdsByItemId(created.id)).toMatchObject([{ source: 'anilist', externalId: '42', canonicalUrl: 'https://anilist.co/anime/42' }])
  })

  test('confirmed sparse Kitsu metadata is persisted as checked and does not refetch on repeat enrichment', async () => {
    const created = await item('anime', `Sparse Kitsu ${++sequence}`, { source: 'kitsu', externalId: '90201', canonicalUrl: 'https://kitsu.io/anime/90201' }, { year: 1998 })
    let calls = 0
    const service = new EnrichService({ kitsuService: { fetchAnimeById: async () => {
      calls++
      return { year: 1998, animeType: 'TV', totalEpisodes: 26, description: 'Cowboy fixture description', airingStatus: 'finished' }
    } } })
    expect(await service.enrichItem(created.id)).toMatchObject({ enriched: true })
    expect(await itemRepository.getDetail('anime', created.id)).toMatchObject({ animeMetadataChecked: true, animeType: 'TV', totalEpisodes: 26 })
    expect(await service.enrichItem(created.id)).toEqual({ skipped: true, reason: 'already_enriched' })
    expect(calls).toBe(1)
  })

  test('transient Kitsu failure does not mark sparse metadata resolved and later recovery retries', async () => {
    const created = await item('anime', `Kitsu recovery ${++sequence}`, { source: 'kitsu', externalId: '90202', canonicalUrl: 'https://kitsu.io/anime/90202' })
    let calls = 0
    const service = new EnrichService({ kitsuService: { fetchAnimeById: async () => {
      calls++
      if (calls === 1) throw new Error('temporary')
      return { animeType: 'TV', totalEpisodes: null, description: null, airingStatus: 'finished' }
    } } })
    expect(await service.enrichItem(created.id)).toMatchObject({ error: 'Enrich failed' })
    expect((await itemRepository.getDetail('anime', created.id) as Record<string, unknown> | undefined)?.animeMetadataChecked).not.toBe(true)
    expect(await service.enrichItem(created.id)).toMatchObject({ enriched: true })
    expect(await itemRepository.getDetail('anime', created.id)).toMatchObject({ animeMetadataChecked: true })
    expect(calls).toBe(2)
  })

  test('legacy RAWG identity is never sent to the Steam enrichment adapter', async () => {
    let calls = 0
    const created = await item('games', `Legacy RAWG ${++sequence}`, { source: 'rawg', externalId: '77', canonicalUrl: 'https://rawg.io/games/77' })
    const result = await new EnrichService({ steamStoreService: { fetchGameById: async () => { calls++; return null } } }).enrichItem(created.id)
    expect(result).toEqual({ skipped: true, reason: 'no_provider_identity' })
    expect(calls).toBe(0)
    expect(await itemRepository.findExternalIdsByItemId(created.id)).toMatchObject([{ source: 'rawg', externalId: '77', canonicalUrl: 'https://rawg.io/games/77' }])
  })

  test('manual and malformed legacy TVMaze identities never infer a title match', async () => {
    let fetches = 0
    const service = new EnrichService({ tvMazeFetch: async () => { fetches++; throw new Error('unexpected lookup') } })
    for (const externalId of [null, '', '  ', '../search/shows', '0']) {
      const created = await item('series', `No inferred identity ${++sequence}`)
      await itemRepository.patchDetail('series', created.id, { description: 'Manual synopsis', genres: '["Drama"]' })
      if (externalId !== null) await itemRepository.createExternalId({ itemId: created.id, source: 'tvmaze', externalId, canonicalUrl: null })
      expect(await service.enrichItem(created.id)).toEqual({ skipped: true, reason: 'no_provider_identity' })
      expect(await itemRepository.getDetail('series', created.id)).toMatchObject({ description: 'Manual synopsis', genres: '["Drama"]' })
      expect(await itemRepository.findExternalIdsByItemId(created.id)).toHaveLength(externalId === null ? 0 : 1)
    }
    expect(fetches).toBe(0)
  })

  test('TVMaze enrichment uses the injected deterministic HTTP fixture', async () => {
    const created = await item('series', `Fixture series ${++sequence}`, { source: 'tvmaze', externalId: '90003', canonicalUrl: 'https://www.tvmaze.com/shows/90003/fixture' }, { year: 1998 })
    const requested: string[] = []
    const service = new EnrichService({ tvMazeFetch: async input => {
      const url = String(input)
      requested.push(url)
      return Response.json({ premiered: '1998-04-01', image: { original: 'https://images.invalid/fixture.jpg' }, network: { name: 'Fixture Network' }, status: 'Ended' })
    } })
    expect(await service.enrichItem(created.id)).toMatchObject({ enriched: true, category: 'series' })
    expect(requested).toEqual(['https://api.tvmaze.com/shows/90003'])
    const enriched = await itemRepository.getSeriesDetail(created.id)
    expect(enriched).toMatchObject({ network: 'Fixture Network', showStatus: 'Ended' })
    expect(enriched?.totalSeasons).toBeNull()
    expect(enriched?.totalEpisodes).toBeNull()
  })

  test('TVMaze repairs a missing synopsis on a complete-looking selected show, and retries failure', async () => {
    const created = await item('series', `Synopsis fixture ${++sequence}`, { source: 'tvmaze', externalId: '90123', canonicalUrl: null })
    await itemRepository.patchDetail('series', created.id, { network: 'Kept', showStatus: 'Ended' })
    let calls = 0
    const service = new EnrichService({ tvMazeFetch: async input => {
      expect(String(input)).toBe('https://api.tvmaze.com/shows/90123')
      if (++calls === 1) throw new Error('offline')
      return Response.json({ summary: '<p>Fictional <b>voyage</b> &amp; return.</p>', network: { name: 'Other' }, status: 'Ended' })
    } })
    expect(await service.enrichItem(created.id)).toMatchObject({ error: 'Enrich failed' })
    expect(await service.enrichItem(created.id)).toMatchObject({ enriched: true })
    expect((await itemRepository.findById(created.id))?.details).toMatchObject({ description: 'Fictional voyage & return.', network: 'Kept' })
    expect((await itemRepository.findById(created.id))?.item.notes).toBe('my notes')
    expect(await service.enrichItem(created.id)).toMatchObject({ skipped: true })
    expect(calls).toBe(2)
  })

  test('TVMaze preserves a curated synopsis and handles an unavailable summary', async () => {
    const curated = await item('series', `Curated series ${++sequence}`, { source: 'tvmaze', externalId: '90124', canonicalUrl: null })
    await itemRepository.patchDetail('series', curated.id, { description: 'Curated text' })
    const service = new EnrichService({ tvMazeFetch: async () => Response.json({ summary: '<p>Provider text</p>', network: { name: 'Network' }, status: 'Ended' }) })
    await service.enrichItem(curated.id)
    expect((await itemRepository.getSeriesDetail(curated.id))?.description).toBe('Curated text')
    const empty = await item('series', `Empty synopsis ${++sequence}`, { source: 'tvmaze', externalId: '90125', canonicalUrl: null })
    await itemRepository.patchDetail('series', empty.id, { network: 'Network', showStatus: 'Ended' })
    const noSummary = new EnrichService({ tvMazeFetch: async () => Response.json({ summary: null, network: { name: 'Network' }, status: 'Ended' }) })
    expect(await noSummary.enrichItem(empty.id)).toMatchObject({ skipped: true, reason: 'description_unavailable' })
    expect((await itemRepository.getSeriesDetail(empty.id))?.description).toBeNull()
  })

  test('manual/providerless item skips without searching or binding an identity', async () => {
    let calls = 0
    const service = new EnrichService({ openLibraryService: {
      searchByTitle: async () => { calls++; return [] },
      fetchWorkDetails: async () => { calls++; return { author: null, totalPages: null, publisher: null } },
    } })
    const created = await item('books', `Manual-${++sequence}`)
    const result = await service.enrichItem(created.id)
    expect(result).toEqual({ skipped: true, reason: 'no_provider_identity' })
    expect(calls).toBe(0)
    expect(await itemRepository.findExternalIdsByItemId(created.id)).toHaveLength(0)
  })

  test('selected book identity is exact; other title hit is never substituted and existing fields survive', async () => {
    let workIdFetched = ''
    const service = new EnrichService({ openLibraryService: {
      searchByTitle: async () => [
        { source: 'openlibrary', externalId: '/works/A', canonicalUrl: 'https://wrong/A', title: 'Candidate A', year: 1999, coverImage: 'wrong-cover', details: { author: 'Wrong author', totalPages: 111, publisher: 'Wrong pub' } },
        { source: 'openlibrary', externalId: '/works/B', canonicalUrl: 'https://selected/B', title: 'Candidate B', year: 2020, coverImage: 'selected-cover', details: { author: 'Selected author', totalPages: 222, publisher: 'Selected pub' } },
      ] as never,
      fetchWorkDetails: async (id: string) => { workIdFetched = id; return { author: 'Selected author', totalPages: 222, publisher: 'Selected pub' } },
    } })
    const created = await item('books', `User title ${++sequence}`, { source: 'openlibrary', externalId: '/works/B', canonicalUrl: 'https://selected/B' })
    await itemRepository.patchDetail('books', created.id, { author: 'Existing author', description: 'Keep description' })
    const result = await service.enrichItem(created.id)
    const stored = await itemRepository.findItemOnly(created.id)
    const detail = await itemRepository.getDetail('books', created.id)
    expect(workIdFetched).toBe('/works/B')
    expect(result).toMatchObject({ enriched: true, details: { workId: '/works/B' } })
    expect(stored).toMatchObject({ title: created.title, year: 2001, coverImage: 'user-cover', notes: 'my notes', status: 'in_progress', rating: 4 })
    expect(detail).toMatchObject({ author: 'Existing author', description: 'Keep description', totalPages: 222, publisher: 'Selected pub' })
    expect(await itemRepository.findExternalIdsByItemId(created.id)).toMatchObject([{ source: 'openlibrary', externalId: '/works/B', canonicalUrl: 'https://selected/B' }])
    expect(await service.enrichItem(created.id)).toEqual({ skipped: true, reason: 'already_enriched' })
    const afterRetry = await itemRepository.findItemOnly(created.id)
    expect(afterRetry).toMatchObject({ title: created.title, year: 2001, coverImage: 'user-cover', notes: 'my notes', status: 'in_progress', rating: 4 })
  })

  test('partial details remain enrichable and missing detail fields are filled', async () => {
    const service = new EnrichService({ openLibraryService: {
      searchByTitle: async () => [{ source: 'openlibrary', externalId: '/works/C', canonicalUrl: 'https://openlibrary.org/works/C', title: 'C', year: 2022, coverImage: 'provider-cover', details: { author: 'A', totalPages: 0, publisher: 'P' } }] as never,
      fetchWorkDetails: async () => ({ author: null, totalPages: null, publisher: null }),
    } })
    const created = await item('books', `Partial ${++sequence}`, { source: 'openlibrary', externalId: '/works/C', canonicalUrl: 'https://chosen/C' })
    await itemRepository.patchDetail('books', created.id, { author: 'Existing author' })
    const result = await service.enrichItem(created.id)
    expect(result).toMatchObject({ enriched: true })
    expect(await itemRepository.getDetail('books', created.id)).toMatchObject({ author: 'Existing author', totalPages: 0, publisher: 'P' })
  })

  test('provider failures return sanitized errors; truly empty data is skipped, not enriched', async () => {
    const failed = await item('books', `Failure ${++sequence}`, { source: 'openlibrary', externalId: '/works/err', canonicalUrl: 'https://exact/err' })
    const failedService = new EnrichService({ openLibraryService: {
      searchByTitle: async () => { throw new Error('private key secret and upstream body') },
      fetchWorkDetails: async () => ({ author: null, totalPages: null, publisher: null }),
    } })
    const failureResult = await failedService.enrichItem(failed.id)
    expect(failureResult).toMatchObject({ error: 'Enrich failed' })
    expect(JSON.stringify(failureResult)).not.toContain('private key')
    const retryService = new EnrichService({ openLibraryService: {
      searchByTitle: async () => [{ source: 'openlibrary', externalId: '/works/err', canonicalUrl: 'https://wrong/err', title: 'Other', year: null, coverImage: null, details: { author: 'Retry author', totalPages: 180, publisher: 'Retry pub' } }] as never,
      fetchWorkDetails: async (id: string) => ({ author: `Author for ${id}`, totalPages: 181, publisher: 'Retry pub' }),
    } })
    expect(await retryService.enrichItem(failed.id)).toMatchObject({ enriched: true })
    expect(await itemRepository.getDetail('books', failed.id)).toMatchObject({ author: `Author for /works/err`, totalPages: 181 })

    const empty = await item('books', `Empty ${++sequence}`, { source: 'openlibrary', externalId: '/works/empty', canonicalUrl: 'https://exact/empty' })
    const emptyService = new EnrichService({ openLibraryService: {
      searchByTitle: async () => [],
      fetchWorkDetails: async () => ({ author: null, totalPages: null, publisher: null }),
    } })
    expect(await emptyService.enrichItem(empty.id)).toEqual({ skipped: true, reason: 'no_metadata' })
  })

  test('movie enrichment uses the selected IMDb ID exactly with no API key, preserving user data and metadata', async () => {
    let requestedUrl = ''
    const created = await item('movies', `Movie title ${++sequence}`, { source: 'omdb', externalId: 'tt0012345', canonicalUrl: 'https://chosen/movie' })
    const adapter = new CinemetaService(async input => {
      requestedUrl = String(input)
      return Response.json({ meta: { id: 'tt0012345', type: 'movie', name: 'Other canonical title', releaseInfo: '1997', poster: 'https://images.invalid/provider.jpg',
        runtime: 'approximately 100 minutes later', director: ['Director'], description: 'Provider plot', genres: ['Drama'], imdbRating: null }
      })
    })
    const service = new EnrichService({ cinemetaService: adapter })
    const result = await service.enrichItem(created.id)
    expect(requestedUrl).toBe('https://v3-cinemeta.strem.io/meta/movie/tt0012345.json')
    expect(result).toMatchObject({ enriched: true })
    expect(await itemRepository.findItemOnly(created.id)).toMatchObject({ title: created.title, year: 2001, coverImage: 'user-cover', notes: 'my notes', status: 'in_progress', rating: 4 })
    expect(await itemRepository.getDetail('movies', created.id)).toMatchObject({ director: 'Director', plot: 'Provider plot', runtime: null, year: 1997, imdbRating: null })
    expect(await itemRepository.findExternalIdsByItemId(created.id)).toMatchObject([{ source: 'omdb', externalId: 'tt0012345' }])
  })

  test('new Cinemeta identities enrich from releaseInfo without coercing malformed rating or runtime', async () => {
    const created = await item('movies', `Cinemeta metadata ${++sequence}`, { source: 'cinemeta', externalId: 'tt0012346', canonicalUrl: 'https://www.imdb.com/title/tt0012346/' })
    const service = new EnrichService({ cinemetaService: { getMovieById: async () => ({
      id: 'tt0012346', type: 'movie', name: 'Fixture', releaseInfo: '1984–2021', year: 1984,
      runtime: 'about 120 minutes', imdbRating: 'not rated', genres: [], description: 'Fixture metadata.',
    }) } })
    expect(await service.enrichItem(created.id)).toMatchObject({ enriched: true })
    expect(await itemRepository.getDetail('movies', created.id)).toMatchObject({ year: null, runtime: null, imdbRating: null })
  })

  test('providerless manual movies never invoke Cinemeta enrichment', async () => {
    let calls = 0
    const created = await item('movies', `Manual movie ${++sequence}`)
    const service = new EnrichService({ cinemetaService: { getMovieById: async () => {
      calls++
      throw new Error('must not be called')
    } } })
    expect(await service.enrichItem(created.id)).toEqual({ skipped: true, reason: 'no_provider_identity' })
    expect(calls).toBe(0)
  })

  test('selected Steam app fills a missing provider description even when platform exists, preserving curated item data', async () => {
    const appId = '1145360'
    const canonicalUrl = `https://store.steampowered.com/app/${appId}`
    const created = await item('games', `Chosen Hades ${++sequence}`, { source: 'steam', externalId: appId, canonicalUrl }, { year: 2001, coverImage: 'custom-cover' })
    await itemRepository.patchDetail('games', created.id, { platform: 'existing platform', playtime: 42.5, playedOn: 'Fixture Deck', completionStatus: 'completed', achievementsUrl: '' })
    let requestedId = ''
    const service = new EnrichService({ steamStoreService: {
      fetchGameById: async id => {
        requestedId = id
        return { type: 'game', steam_appid: Number(appId), name: 'Hades', header_image: 'https://cdn.invalid/hades.jpg', short_description: 'Provider summary', release_date: { date: 'Sep 17, 2020' }, genres: [], platforms: { windows: true, mac: false, linux: true } }
      },
    } })
    expect(await itemRepository.findExternalIdsByItemId(created.id)).toMatchObject([{ source: 'steam', externalId: appId, canonicalUrl }])
    expect(await service.enrichItem(created.id)).toMatchObject({ enriched: true, category: 'games', details: { description: 'Provider summary' } })
    expect(requestedId).toBe(appId)
    expect(await itemRepository.getDetail('games', created.id)).toMatchObject({ description: 'Provider summary', platform: 'existing platform', playtime: 42.5, playedOn: 'Fixture Deck', completionStatus: 'completed', achievementsUrl: '' })
    expect(await itemRepository.findItemOnly(created.id)).toMatchObject({ id: created.id, title: created.title, year: 2001, coverImage: 'custom-cover', notes: 'my notes', status: 'in_progress', rating: 4 })
    expect(await itemRepository.findExternalIdsByItemId(created.id)).toMatchObject([{ source: 'steam', externalId: appId, canonicalUrl }])
    expect(await service.enrichItem(created.id)).toEqual({ skipped: true, reason: 'already_enriched' })
  })

  test('verified Steam portrait upgrades the selected unchanged header despite a provider asset revision query', async () => {
    const appId = '504230'
    const header = 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/504230/header.jpg'
    const portrait = 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/504230/library_600x900.jpg'
    const created = await item('games', `Celeste selected portrait ${++sequence}`, { source: 'steam', externalId: appId, canonicalUrl: `https://store.steampowered.com/app/${appId}` }, { coverImage: header })
    await itemRepository.patchDetail('games', created.id, { platform: 'windows', description: 'Curated description', descriptionChecked: true, playtime: 42.5, playedOn: 'Fixture Deck', completionStatus: 'completed' })
    let detailsCalls = 0, portraitCalls = 0
    const service = new EnrichService({ steamStoreService: {
      fetchGameById: async () => { detailsCalls++; return { type: 'game', steam_appid: Number(appId), name: 'Celeste', header_image: `${header}?t=123`, short_description: 'Provider summary', platforms: { windows: true } } },
      fetchPortraitById: async id => { portraitCalls++; expect(id).toBe(appId); return { url: portrait, width: 300, height: 450 } },
    } })
    expect(await service.enrichItem(created.id)).toMatchObject({ enriched: true })
    expect(await itemRepository.findItemOnly(created.id)).toMatchObject({ coverImage: portrait, year: 2001, notes: 'my notes', status: 'in_progress' })
    expect(await itemRepository.getDetail('games', created.id)).toMatchObject({ platform: 'windows', description: 'Curated description', descriptionChecked: true, playtime: 42.5, playedOn: 'Fixture Deck', completionStatus: 'completed' })
    expect([detailsCalls, portraitCalls]).toEqual([1, 1])
  })

  test('portrait outage falls back to Steam header and a concurrent curated cover defeats upgrade', async () => {
    const appId = '620'
    const header = 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/620/header.jpg'
    const created = await item('games', `Portal fallback ${++sequence}`, { source: 'steam', externalId: appId, canonicalUrl: `https://store.steampowered.com/app/${appId}` }, { year: null, coverImage: null })
    let fallbackPortraitCalls = 0
    const fallback = new EnrichService({ steamStoreService: {
      fetchGameById: async () => ({ type: 'game', steam_appid: 620, name: 'Portal', header_image: header, short_description: 'Summary', platforms: { windows: true } }),
      fetchPortraitById: async () => { fallbackPortraitCalls++; return null },
    } })
    await fallback.enrichItem(created.id)
    expect(await itemRepository.findItemOnly(created.id)).toMatchObject({ coverImage: header })
    expect(await itemRepository.getDetail('games', created.id)).toMatchObject({ steamPortraitChecked: true })
    expect(await fallback.enrichItem(created.id)).toEqual({ skipped: true, reason: 'already_enriched' })
    expect(fallbackPortraitCalls).toBe(1)

    const appIdRace = '1145360'
    const headerRace = 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1145360/header.jpg'
    const raceItem = await item('games', `Hades race ${++sequence}`, { source: 'steam', externalId: appIdRace, canonicalUrl: `https://store.steampowered.com/app/${appIdRace}` }, { coverImage: headerRace })
    await itemRepository.patchDetail('games', raceItem.id, { platform: 'windows', description: 'Complete', descriptionChecked: true })
    const originalUpgrade = itemRepository.upgradeSteamHeaderCover.bind(itemRepository)
    itemRepository.upgradeSteamHeaderCover = async (id, expectedHeader, portraitUrl) => {
      await itemRepository.patchItem(id, { coverImage: 'curated-during-cas' })
      return originalUpgrade(id, expectedHeader, portraitUrl)
    }
    const race = new EnrichService({ steamStoreService: {
      fetchGameById: async () => ({ type: 'game', steam_appid: 1145360, name: 'Hades', header_image: headerRace, short_description: 'Summary', platforms: { windows: true } }),
      fetchPortraitById: async () => ({ url: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1145360/library_600x900.jpg', width: 300, height: 450 }),
    } })
    await race.enrichItem(raceItem.id)
    itemRepository.upgradeSteamHeaderCover = originalUpgrade
    expect(await itemRepository.findItemOnly(raceItem.id)).toMatchObject({ coverImage: 'curated-during-cas' })
  })

  test('transient portrait failure leaves the portrait unchecked and retries on the same selected item', async () => {
    const appId = '620'
    const header = `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appId}/header.jpg`
    const portrait = `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appId}/library_600x900.jpg`
    const created = await item('games', `Portrait recovery ${++sequence}`, { source: 'steam', externalId: appId, canonicalUrl: `https://store.steampowered.com/app/${appId}` }, { coverImage: header })
    let portraitCalls = 0
    const service = new EnrichService({ steamStoreService: {
      fetchGameById: async () => ({ type: 'game', steam_appid: 620, name: 'Portal', header_image: header, short_description: 'Summary', platforms: { windows: true } }),
      fetchPortraitById: async () => {
        portraitCalls++
        if (portraitCalls === 1) throw new Error('temporary portrait outage')
        return { url: portrait, width: 300, height: 450 }
      },
    } })
    await service.enrichItem(created.id)
    expect(await itemRepository.getDetail('games', created.id)).toMatchObject({ description: 'Summary', platform: 'windows', steamPortraitChecked: false })
    await service.enrichItem(created.id)
    expect(await itemRepository.findItemOnly(created.id)).toMatchObject({ coverImage: portrait })
    expect(await itemRepository.getDetail('games', created.id)).toMatchObject({ steamPortraitChecked: true })
    expect(portraitCalls).toBe(2)
  })

  test('a deterministic Steam stub without portrait support never falls through to live fetch', async () => {
    const appId = '620'
    const created = await item('games', `Portrait stub ${++sequence}`, { source: 'steam', externalId: appId, canonicalUrl: `https://store.steampowered.com/app/${appId}` }, { coverImage: null })
    const service = new EnrichService({ steamStoreService: {
      fetchGameById: async () => ({ type: 'game', steam_appid: 620, name: 'Portal', header_image: `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appId}/header.jpg`, short_description: 'Summary', platforms: { windows: true } }),
    } })
    await service.enrichItem(created.id)
    expect(await itemRepository.getDetail('games', created.id)).toMatchObject({ steamPortraitChecked: false })
  })

  test('does not overwrite a curated game summary with the Steam store summary', async () => {
    const created = await item('games', `Curated game summary ${++sequence}`, { source: 'steam', externalId: '1145360', canonicalUrl: 'https://store.steampowered.com/app/1145360' }, { year: 2001, coverImage: 'custom-cover' })
    await itemRepository.patchDetail('games', created.id, { description: 'My own game summary' })
    let requestedId = ''
    const service = new EnrichService({ steamStoreService: { fetchGameById: async id => {
      requestedId = id
      return { type: 'game', steam_appid: 1145360, name: 'Hades', short_description: 'Steam summary', platforms: { windows: true } }
    } } })
    expect(await service.enrichItem(created.id)).toMatchObject({ enriched: true })
    expect(requestedId).toBe('1145360')
    expect(await itemRepository.getDetail('games', created.id)).toMatchObject({ description: 'My own game summary', platform: 'windows', descriptionChecked: true })
    expect(await itemRepository.findItemOnly(created.id)).toMatchObject({ title: created.title, year: 2001, coverImage: 'custom-cover', notes: 'my notes' })
  })

  test('Steam about HTML is safely converted to text only when short summary is empty', async () => {
    const created = await item('games', `Steam fallback ${++sequence}`, { source: 'steam', externalId: '1145360', canonicalUrl: 'https://store.steampowered.com/app/1145360' }, { year: null, coverImage: null })
    const service = new EnrichService({ steamStoreService: { fetchGameById: async () => ({
      type: 'game', steam_appid: 1145360, name: 'Hades', short_description: '  ',
      about_the_game: '<p>Fight &amp; survive.</p><script>unsafe()</script><br>Then win.',
      release_date: { date: '2020' }, platforms: { windows: true },
    }) } })
    expect(await service.enrichItem(created.id)).toMatchObject({ enriched: true })
    expect(await itemRepository.getDetail('games', created.id)).toMatchObject({ description: 'Fight & survive. Then win.' })
  })

  test('Steam summary stays absent when provider gives no usable description', async () => {
    const created = await item('games', `Steam sparse ${++sequence}`, { source: 'steam', externalId: '1145360', canonicalUrl: 'https://store.steampowered.com/app/1145360' }, { year: null, coverImage: null })
    const service = new EnrichService({ steamStoreService: {
      fetchGameById: async () => ({ type: 'game', steam_appid: 1145360, name: 'Hades', platforms: { windows: true } }),
      fetchPortraitById: async () => null,
    } })
    expect(await service.enrichItem(created.id)).toMatchObject({ enriched: true, partial: true, reason: 'description_unavailable' })
    expect(((await itemRepository.getDetail('games', created.id)) as Record<string, unknown> | undefined)?.description).toBeNull()
    expect(await service.enrichItem(created.id)).toEqual({ skipped: true, reason: 'already_enriched' })
  })

  test('Steam identity round-trips and selected app enrichment fills missing fields only', async () => {
    const appId = '1145360'
    const canonicalUrl = `https://store.steampowered.com/app/${appId}`
    const created = await item('games', `Chosen Hades ${++sequence}`, { source: 'steam', externalId: appId, canonicalUrl }, { year: null, coverImage: null })
    await itemRepository.patchDetail('games', created.id, { playtime: 0, completionStatus: 'completed', achievementsUrl: '' })
    let requestedId = ''
    const service = new EnrichService({ steamStoreService: {
      fetchGameById: async id => {
        requestedId = id
        return { type: 'game', steam_appid: Number(appId), name: 'Hades', header_image: 'https://cdn.invalid/hades.jpg', short_description: 'Provider description', release_date: { date: 'Sep 17, 2020' }, genres: [], platforms: { windows: true, mac: false, linux: true } }
      },
    } })
    expect(await itemRepository.findExternalIdsByItemId(created.id)).toMatchObject([{ source: 'steam', externalId: appId, canonicalUrl }])
    expect(await service.enrichItem(created.id)).toMatchObject({ enriched: true, category: 'games', details: { platform: 'windows, linux', description: 'Provider description', descriptionChecked: true } })
    expect(requestedId).toBe(appId)
    expect(await itemRepository.getDetail('games', created.id)).toMatchObject({ platform: 'windows, linux', playtime: 0, completionStatus: 'completed', achievementsUrl: '' })
    expect(await itemRepository.findItemOnly(created.id)).toMatchObject({ id: created.id, title: created.title, year: 2020, coverImage: 'https://cdn.invalid/hades.jpg', notes: 'my notes', status: 'in_progress' })
    expect(await itemRepository.findExternalIdsByItemId(created.id)).toMatchObject([{ source: 'steam', externalId: appId, canonicalUrl }])
  })

  test('invalid Steam selected ID fails without title fallback or changing the item', async () => {
    const created = await item('games', `Bad Steam identity ${++sequence}`, { source: 'steam', externalId: '001', canonicalUrl: 'https://store.steampowered.com/app/001' }, { year: null, coverImage: null })
    let requested = ''
    const service = new EnrichService({ steamStoreService: { fetchGameById: async id => { requested = id; throw new Error('Invalid Steam app ID') } } })
    expect(await service.enrichItem(created.id)).toMatchObject({ error: 'Enrich failed' })
    expect(requested).toBe('001')
    expect(await itemRepository.findItemOnly(created.id)).toMatchObject({ title: created.title, year: null, coverImage: null, notes: 'my notes' })
    expect(await itemRepository.findExternalIdsByItemId(created.id)).toMatchObject([{ source: 'steam', externalId: '001' }])
  })


})

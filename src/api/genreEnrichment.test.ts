import { describe, expect, test } from 'bun:test'
Bun.env.SAGA_DB_PATH ??= ':memory:'
const { ensureDatabaseReady } = await import('../db')
const { itemRepository } = await import('./repositories/itemRepository')
const { EnrichService } = await import('./services/enrichService')
const { app } = await import('./app')

describe('genre metadata enrichment', () => {
  test('persists verified TVMaze genres without replacing series details or personal notes', async () => {
    ensureDatabaseReady()
    const created = await itemRepository.create({
      category: 'series', title: 'Genre fixture', status: 'in_progress', notes: 'personal note',
      providerIdentity: { source: 'tvmaze', externalId: '7731', canonicalUrl: null },
    } as never)
    const service = new EnrichService({ tvMazeFetch: async () => Response.json({
      genres: ['Drama', 'Science-Fiction', 'Drama'], network: { name: 'Fixture Network' }, status: 'Ended',
      summary: '<p>Provider synopsis</p>',
    }) })

    expect(await service.enrichItem(created.id)).toMatchObject({ enriched: true })
    expect(await itemRepository.getDetail('series', created.id)).toMatchObject({
      genres: '["Drama","Science Fiction"]', network: 'Fixture Network', description: 'Provider synopsis',
    })
    expect((await itemRepository.findItemOnly(created.id))?.notes).toBe('personal note')
  })

  test('persists Steam genres while preserving selected identity and existing nonempty metadata', async () => {
    ensureDatabaseReady()
    const created = await itemRepository.create({
      category: 'games', title: 'Genre game fixture', status: 'in_progress', notes: 'game note',
      providerIdentity: { source: 'steam', externalId: '7732', canonicalUrl: 'https://store.steampowered.com/app/7732' },
    } as never)
    const service = new EnrichService({ steamStoreService: { fetchGameById: async () => ({
      type: 'game', steam_appid: 7732, name: 'Steam fixture', genres: [{ description: 'RPG' }, { description: 'rpg' }, { description: 'Adventure' }],
    } as never) } })

    expect(await service.enrichItem(created.id)).toMatchObject({ enriched: true })
    expect(await itemRepository.getDetail('games', created.id)).toMatchObject({ genres: '["RPG","Adventure"]' })
    expect((await itemRepository.findItemOnly(created.id))?.notes).toBe('game note')
    expect(await itemRepository.findExternalIdsByItemId(created.id)).toMatchObject([{ source: 'steam', externalId: '7732' }])
  })

  test('keeps saved genre labels when a verified provider response has no genres', async () => {
    ensureDatabaseReady()
    const created = await itemRepository.create({
      category: 'series', title: 'Curated genre fixture', status: 'in_progress', notes: 'keep me',
      providerIdentity: { source: 'tvmaze', externalId: '7734', canonicalUrl: null },
    } as never)
    await itemRepository.patchDetail('series', created.id, { genres: '["Manual label"]', description: 'Saved synopsis' })
    const service = new EnrichService({ tvMazeFetch: async () => Response.json({ genres: [], network: { name: 'Known network' }, status: 'Ended' }) })

    await service.enrichItem(created.id)
    expect(await itemRepository.getDetail('series', created.id)).toMatchObject({ genres: '["Manual label"]', description: 'Saved synopsis' })
    expect((await itemRepository.findItemOnly(created.id))?.notes).toBe('keep me')
  })

  test('enriches missing genres for otherwise complete selected-provider series and games', async () => {
    ensureDatabaseReady()
    const series = await itemRepository.create({
      category: 'series', title: 'Complete series missing genres', status: 'watchlist', notes: 'series note',
      providerIdentity: { source: 'tvmaze', externalId: '8841', canonicalUrl: 'https://tvmaze.com/shows/8841' },
    } as never)
    const game = await itemRepository.create({
      category: 'games', title: 'Complete game missing genres', status: 'watchlist', notes: 'game note',
      providerIdentity: { source: 'steam', externalId: '8842', canonicalUrl: 'https://store.steampowered.com/app/8842' },
    } as never)
    await itemRepository.patchDetail('series', series.id, {
      network: 'Saved network', showStatus: 'Ended', description: 'Saved series synopsis', genres: '[]',
    })
    await itemRepository.patchDetail('games', game.id, {
      platform: 'PC', description: 'Saved game synopsis', descriptionChecked: true, genres: '[]',
    })
    const service = new EnrichService({
      tvMazeFetch: async input => {
        expect(String(input)).toBe('https://api.tvmaze.com/shows/8841')
        return Response.json({ genres: ['Drama'], network: { name: 'Provider network' }, status: 'Running', summary: '<p>Provider series synopsis</p>' })
      },
      steamStoreService: { fetchGameById: async id => {
        expect(id).toBe('8842')
        return { type: 'game', steam_appid: 8842, name: 'Provider game', genres: [{ description: 'Strategy' }] } as never
      } },
    })

    expect(await service.enrichItem(series.id)).toMatchObject({ enriched: true, category: 'series' })
    expect(await service.enrichItem(game.id)).toMatchObject({ enriched: true, category: 'games' })
    expect(await itemRepository.getDetail('series', series.id)).toMatchObject({
      genres: '["Drama"]', network: 'Saved network', showStatus: 'Ended', description: 'Saved series synopsis',
    })
    expect(await itemRepository.getDetail('games', game.id)).toMatchObject({
      genres: '["Strategy"]', platform: 'PC', description: 'Saved game synopsis',
    })
    expect((await itemRepository.findItemOnly(series.id))?.notes).toBe('series note')
    expect((await itemRepository.findItemOnly(game.id))?.notes).toBe('game note')
    expect(await itemRepository.findExternalIdsByItemId(series.id)).toMatchObject([{ source: 'tvmaze', externalId: '8841' }])
    expect(await itemRepository.findExternalIdsByItemId(game.id)).toMatchObject([{ source: 'steam', externalId: '8842' }])
  })

  test('retries transient genre lookups, records verified empty results, and honors manual clears', async () => {
    ensureDatabaseReady()
    for (const [category, source, externalId, route] of [
      ['movies', 'imdb', 'tt1234001', 'movie'], ['series', 'tvmaze', '8851', 'series'], ['games', 'steam', '8852', 'game'],
    ] as const) {
      const created = await itemRepository.create({ category, title: `Genre retry ${category}`, status: 'watchlist', notes: 'kept',
        providerIdentity: { source, externalId, canonicalUrl: null } } as never)
      const complete = category === 'movies'
        ? { runtime: 100, director: 'Director', plot: 'Plot', imdbRating: 8 }
        : category === 'series' ? { network: 'Network', showStatus: 'Ended', description: 'Synopsis' }
          : { platform: 'PC', description: 'Synopsis', descriptionChecked: true, steamPortraitChecked: true, playtime: 12.5, playedOn: 'Deck' }
      await itemRepository.patchDetail(category, created.id, complete)
      let calls = 0
      const lookup = () => { if (++calls === 1) throw new Error('offline') }
      const service = new EnrichService({
        cinemetaService: { getMovieById: async () => { lookup(); return { genres: [] } as never } },
        tvMazeFetch: async () => { lookup(); return Response.json({ genres: [] }) },
        steamStoreService: { fetchGameById: async () => { lookup(); return { genres: [] } as never } },
      })
      expect(await service.enrichItem(created.id)).toMatchObject({ error: 'Enrich failed' })
      expect((await itemRepository.getDetail(category, created.id) as Record<string, unknown>).genresChecked).toBe(false)
      await service.enrichItem(created.id)
      expect(await itemRepository.getDetail(category, created.id)).toMatchObject({ genres: '[]', genresChecked: true, ...complete })
      expect(await service.enrichItem(created.id)).toMatchObject({ skipped: true, reason: 'already_enriched' })
      expect(calls).toBe(2)
      const response = await app.request(`/api/items/${created.id}/${route}-details`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ genres: [] }),
      })
      expect(response.status).toBe(201)
      // Force another lookup for an unrelated missing field; a deliberate clear must survive.
      await itemRepository.patchDetail(category, created.id, category === 'movies' ? { plot: null } : category === 'series' ? { description: null } : { platform: null })
      const nonempty = new EnrichService({
        cinemetaService: { getMovieById: async () => ({ genres: ['Drama'], description: 'Provider' } as never) },
        tvMazeFetch: async () => Response.json({ genres: ['Drama'], summary: 'Provider' }),
        steamStoreService: { fetchGameById: async () => ({ genres: [{ description: 'RPG' }], platforms: { windows: true } } as never) },
      })
      await nonempty.enrichItem(created.id)
      expect(await itemRepository.getDetail(category, created.id)).toMatchObject({ genres: '[]', genresChecked: true })
      expect((await itemRepository.findItemOnly(created.id))?.notes).toBe('kept')
    }
  })

  test('leaves unsupported Kitsu genre metadata unknown rather than inferring it', async () => {
    ensureDatabaseReady()
    const created = await itemRepository.create({
      category: 'anime', title: 'Unknown genre fixture', status: 'watchlist', notes: '',
      providerIdentity: { source: 'kitsu', externalId: '7733', canonicalUrl: 'https://kitsu.io/anime/7733' },
    } as never)
    const service = new EnrichService({ kitsuService: { fetchAnimeById: async () => ({ description: 'Known synopsis' }) } })

    await service.enrichItem(created.id)
    expect(await itemRepository.getDetail('anime', created.id)).toMatchObject({ genres: '[]' })
  })
})

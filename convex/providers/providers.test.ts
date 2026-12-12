// Parser behaviour on recorded API responses (`__fixtures__/`). No network.
import { describe, expect, test } from 'vitest'
import { createCinemeta } from './cinemeta'
import { createKitsu } from './kitsu'
import { createOpenLibrary } from './openLibrary'
import { createSteam } from './steam'
import { createTvmaze } from './tvmaze'
import { createWikidata } from './wikidata'
import { mergeGames, searchGames } from './games'
import { alignEpisodes, animeGuide, mergeGuide } from './animeGuide'
import { failures, fakeFetch, fixture, json } from './fixtures'
import type { Fetcher, Guide, Hit, KitsuEntry, Provider } from './types'

describe.each<[string, (fetcher?: Fetcher) => Provider]>([
  ['Cinemeta', createCinemeta],
  ['TVmaze', createTvmaze],
  ['Kitsu', createKitsu],
  ['Steam', createSteam],
  ['Wikidata', createWikidata],
  ['Open Library', createOpenLibrary],
])('%s failures', (_name, make) => {
  test('redirects, oversized bodies, HTTP errors and network errors fail instead of looking like "no results"', async () => {
    await expect(make(async () => failures.redirect()).search('x')).rejects.toThrow('redirects are not allowed')
    await expect(make(async () => failures.oversizedStream()).search('x')).rejects.toThrow('size limit')
    await expect(make(async () => failures.down()).search('x')).rejects.toThrow('HTTP 503')
    await expect(
      make(async () => {
        throw new Error('offline')
      }).search('x'),
    ).rejects.toThrow('could not be reached')
  })
  test('a blank search makes no request', async () => {
    const { fetcher, urls } = fakeFetch({})
    expect(await make(fetcher).search('   ')).toEqual([])
    expect(urls).toEqual([])
  })
})

describe('Cinemeta (movies)', () => {
  test('search maps each result to an IMDb-identified hit with year and poster', async () => {
    const { fetcher, urls } = fakeFetch({ '/catalog/movie/top/search=': fixture('cinemeta-search.json') })
    const hits = await createCinemeta(fetcher).search(' arrival ')
    expect(urls[0]).toBe('https://v3-cinemeta.strem.io/catalog/movie/top/search=arrival.json')
    expect(hits[0]).toEqual({
      provider: 'cinemeta',
      id: 'tt2543164',
      title: 'Arrival',
      year: 2016,
      coverUrl: expect.stringMatching(/^https:/),
      url: 'https://www.imdb.com/title/tt2543164/',
    })
  })
  test('lookup fills year, plot, genres, runtime, director and the IMDb rating', async () => {
    const { fetcher } = fakeFetch({ '/meta/movie/tt2543164.json': fixture('cinemeta-meta.json') })
    const found = await createCinemeta(fetcher).lookup('tt2543164')
    expect(found).toMatchObject({
      year: 2016,
      details: { category: 'movies', runtime: 116, director: expect.any(String) },
      providerRating: { label: 'IMDb', value: 7.9 },
    })
    expect(found?.genres?.length).toBeGreaterThan(0)
  })
  test('lookup refuses an unsupported id before any request, and a different movie than asked for', async () => {
    const { fetcher, urls } = fakeFetch({ '/meta/movie/tt0000001.json': fixture('cinemeta-meta.json') })
    await expect(createCinemeta(fetcher).lookup('../etc')).rejects.toThrow('Invalid IMDb movie ID')
    expect(urls).toEqual([])
    await expect(createCinemeta(fetcher).lookup('tt0000001')).rejects.toThrow('identity mismatch')
  })
  test('sparse or malformed fields are dropped rather than stored', async () => {
    const meta = (extra: object) => json({ meta: { id: 'tt0000001', type: 'movie', name: 'Odd', ...extra } })
    const lookup = async (extra: object) => createCinemeta(async () => meta(extra)).lookup('tt0000001')
    expect(
      await lookup({
        runtime: 'about two hours',
        imdbRating: '11',
        releaseInfo: '2016–2019',
        poster: 'http://insecure.example/p.jpg',
      }),
    ).toEqual({ url: 'https://www.imdb.com/title/tt0000001/', details: { category: 'movies' } })
    expect((await lookup({ genres: ['Sci-Fi', 'science fiction', 'Drama'], director: ['A', 'B'] }))?.genres).toEqual([
      'Sci-Fi',
      'Drama',
    ])
  })
  test('an invalid candidate fails the whole search', async () => {
    const { fetcher } = fakeFetch({ '/catalog': { metas: [{ id: 'bad', type: 'movie', name: 'x' }] } })
    await expect(createCinemeta(fetcher).search('x')).rejects.toThrow('invalid movie candidate')
  })
})

describe('TVmaze (series)', () => {
  test('search keeps the numeric id and the tvmaze.com show link', async () => {
    const { fetcher, urls } = fakeFetch({ '/search/shows': fixture('tvmaze-search.json') })
    const [hit] = await createTvmaze(fetcher).search('Severance')
    expect(urls[0]).toBe('https://api.tvmaze.com/search/shows?q=Severance')
    expect(hit).toMatchObject({
      provider: 'tvmaze',
      id: '44933',
      title: 'Severance',
      year: 2022,
      url: expect.stringMatching(/^https:\/\/www\.tvmaze\.com\/shows\/44933\//),
    })
  })
  test('genres are trimmed, de-duplicated and spelled like the other providers', async () => {
    const show = fixture('tvmaze-show.json') as Record<string, unknown>
    const found = await createTvmaze(async () =>
      json({ ...show, genres: [' Science-Fiction ', 'Drama', 'drama', ''] }),
    ).lookup('44933')
    expect(found?.genres).toEqual(['Sci-Fi', 'Drama'])
  })
  test('lookup normalises description text and reads the TVmaze rating', async () => {
    const { fetcher } = fakeFetch({ '/shows/44933': fixture('tvmaze-show.json') })
    const found = await createTvmaze(fetcher).lookup('44933')
    expect(found?.details).toMatchObject({ category: 'series', network: expect.any(String) })
    expect(found?.description).not.toMatch(/[<>]/)
    expect(found?.providerRating?.label).toBe('TVmaze')
  })
  test('a show that no longer exists is null; a different show or a forged link is an error', async () => {
    expect(await createTvmaze(async () => new Response(null, { status: 404 })).lookup('42')).toBeNull()
    const show = fixture('tvmaze-show.json') as Record<string, unknown>
    await expect(createTvmaze(async () => json({ ...show, id: 43 })).lookup('44933')).rejects.toThrow('identity')
    for (const url of [
      'https://evil.example/shows/44933/x',
      'https://www.tvmaze.com/shows/44933/x?next=1',
      'https://www.tvmaze.com:444/shows/44933/x',
    ]) {
      await expect(createTvmaze(async () => json([{ show: { ...show, url } }])).search('x')).rejects.toThrow(
        'canonical URL',
      )
    }
  })
  test('guide keeps episode names by season and number, and ignores season 0', async () => {
    const { fetcher, urls } = fakeFetch({
      '/seasons': fixture('tvmaze-seasons.json'),
      '/episodes': fixture('tvmaze-episodes.json'),
    })
    const guide = await createTvmaze(fetcher).guide('44933')
    expect(urls.sort()).toEqual([
      'https://api.tvmaze.com/shows/44933/episodes',
      'https://api.tvmaze.com/shows/44933/seasons',
    ])
    expect(guide.episodes[0]).toMatchObject({ season: 1, number: 1, name: expect.any(String) })
    expect(guide.seasons.every((row) => row.season > 0)).toBe(true)
  })
  test('guide survives one failing half but not both', async () => {
    const half = createTvmaze(async (url) =>
      url.endsWith('/seasons') ? failures.down() : json(fixture('tvmaze-episodes.json')),
    )
    expect((await half.guide('44933')).seasons).toEqual([])
    await expect(createTvmaze(async () => failures.down()).guide('44933')).rejects.toThrow('could not be loaded')
    await expect(half.guide('../../bad')).rejects.toThrow('Invalid TVmaze show ID')
  })
  test("a TheTVDB lookup reads the show id from TVmaze's redirect without following it", async () => {
    const answer = (status: number, location?: string) =>
      createTvmaze(async () => new Response(null, { status, headers: location ? { location } : {} })).showForTvdb(
        '267440',
      )
    expect(await answer(301, 'https://api.tvmaze.com/shows/919')).toBe('919')
    expect(await answer(404)).toBeNull()
    await expect(answer(301, 'https://evil.example/shows/919')).rejects.toThrow('lookup failed')
    await expect(answer(503)).rejects.toThrow('lookup failed')
    await expect(createTvmaze(fakeFetch({}).fetcher).showForTvdb('1/2')).rejects.toThrow('Invalid TheTVDB ID')
  })
})

describe('Kitsu (anime)', () => {
  test('search maps identity, year, cover and the episode count (zero is kept)', async () => {
    const { fetcher, urls } = fakeFetch({ '/anime?': fixture('kitsu-search.json') })
    const hits = await createKitsu(fetcher).search(' cowboy bebop ')
    expect(urls[0]).toContain('filter%5Btext%5D=cowboy+bebop')
    expect(hits[0]).toMatchObject({
      provider: 'kitsu',
      id: '1',
      title: 'Cowboy Bebop',
      year: 1998,
      url: 'https://kitsu.io/anime/1',
      totalEpisodes: 26,
    })
    const zero = (fixture('kitsu-anime.json') as { data: { attributes: object } }).data
    const [movie] = await createKitsu(async () =>
      json({ data: [{ ...zero, attributes: { ...zero.attributes, episodeCount: 0 } }] }),
    ).search('x')
    expect(movie?.totalEpisodes).toBe(0)
  })
  test('lookup turns the percentage rating into 0–10, and drops missing or impossible ratings', async () => {
    const anime = (fixture('kitsu-anime.json') as { data: { attributes: object } }).data
    const rated = (averageRating: unknown) =>
      createKitsu(async () =>
        json({ data: { ...anime, id: '1', attributes: { ...anime.attributes, averageRating } } }),
      ).lookup('1')
    expect((await rated('82.5'))?.providerRating).toEqual({ label: 'Kitsu', value: 8.3 })
    expect((await rated(null))?.providerRating).toBeUndefined()
    expect((await rated('250'))?.providerRating).toBeUndefined()
  })
  test("lookup reads Kitsu's genre list, and a failing genre request only costs the genres", async () => {
    const routes = { '/anime/1/genres': fixture('kitsu-genres.json'), '/anime/1': fixture('kitsu-anime.json') }
    expect((await createKitsu(fakeFetch(routes).fetcher).lookup('1'))?.genres).toEqual([
      'Action',
      'Adventure',
      'Comedy',
      'Drama',
      'Sci-Fi',
    ])
    const flaky = fakeFetch({ ...routes, '/anime/1/genres': failures.down })
    const found = await createKitsu(flaky.fetcher).lookup('1')
    expect(found).toMatchObject({ description: expect.any(String) })
    expect(found).not.toHaveProperty('genres')
  })
  test('a newer title with no genre list gets its real-genre categories, most used first', async () => {
    const routes = {
      '/anime/42765/genres': { data: [] },
      '/anime/42765/categories': fixture('kitsu-categories.json'),
      '/anime/42765': {
        data: { ...(fixture('kitsu-anime.json') as { data: object }).data, id: '42765' },
      },
    }
    expect((await createKitsu(fakeFetch(routes).fetcher).lookup('42765'))?.genres).toEqual([
      'Fantasy',
      'Action',
      'School',
      'Supernatural',
    ])
  })
  test('lookup rejects another anime than the one asked for, and unsafe ids', async () => {
    const { fetcher } = fakeFetch({ '/anime/2': fixture('kitsu-anime.json') })
    await expect(createKitsu(fetcher).lookup('2')).rejects.toThrow('identity mismatch')
    await expect(createKitsu(fetcher).lookup('../1')).rejects.toThrow('Invalid Kitsu anime ID')
  })
  test('a cover that is not https is not used', async () => {
    const anime = (fixture('kitsu-anime.json') as { data: { attributes: object } }).data
    const [hit] = await createKitsu(async () =>
      json({
        data: [{ ...anime, attributes: { ...anime.attributes, posterImage: { original: 'http://example.com/a' } } }],
      }),
    ).search('x')
    expect(hit?.coverUrl).toBeNull()
  })
  test('an entry carries its dates, episode count and TheTVDB series and season from the mappings', async () => {
    const { fetcher, urls } = fakeFetch({ '/anime/8671': fixture('kitsu-entry.json') })
    expect(await createKitsu(fetcher).entry('8671')).toEqual({
      titles: ['Attack on Titan Season 2', 'Shingeki no Kyojin Season 2'],
      startDate: '2017-04-01',
      endDate: '2017-06-17',
      episodeCount: 12,
      tvdb: { series: '267440', season: 2 },
      prequels: ['7442'],
    })
    expect(urls[0]).toContain('include=mappings')
    const bare = fixture('kitsu-entry.json') as { included: unknown }
    bare.included = [{ type: 'mappings', attributes: { externalSite: 'thetvdb/series', externalId: '267440' } }]
    expect((await createKitsu(async () => json(bare)).entry('8671'))?.tvdb).toEqual({ series: '267440', season: null })
  })
  test('episodes read every page of 20 up to the count, at most 500, with English names first', async () => {
    const pages = (count: number) => {
      const offsets: number[] = []
      const fetcher: Fetcher = async (url) => {
        const offset = Number(new URL(url).searchParams.get('page[offset]'))
        offsets.push(offset)
        const data = Array.from({ length: Math.max(0, Math.min(20, count - offset)) }, (_, i) => ({
          id: String(offset + i),
          type: 'episodes',
          attributes: { number: offset + i + 1, canonicalTitle: `Romaji ${offset + i + 1}`, titles: {} },
        }))
        return json({ data, meta: { count } })
      }
      return { kitsu: createKitsu(fetcher), offsets }
    }
    const short = pages(45)
    const episodes = await short.kitsu.episodes('1')
    expect(short.offsets.sort((a, b) => a - b)).toEqual([0, 20, 40])
    expect(episodes.map((row) => row.number)).toEqual(Array.from({ length: 45 }, (_, i) => i + 1))
    const long = pages(1100)
    expect((await long.kitsu.episodes('1')).length).toBe(500)
    expect(long.offsets.length).toBe(25)
    const [first] = await createKitsu(async () => json(fixture('kitsu-episodes.json'))).episodes('8671')
    expect(first).toEqual({ number: 1, name: 'Beast Titan', airdate: '2017-04-01' })
  })
})

describe('Anime guide (TVmaze and Kitsu)', () => {
  const show = () => fixture('tvmaze-anime-episodes.json') as Guide['episodes']
  const entry = (extra: Partial<KitsuEntry> = {}): KitsuEntry => ({
    titles: ['Attack on Titan Season 2'],
    startDate: '2017-04-01',
    endDate: '2017-06-17',
    episodeCount: 12,
    tvdb: { series: '267440', season: 2 },
    prequels: [],
    ...extra,
  })
  const names = (episodes: Guide['episodes']) => episodes.map((row) => row.name)

  test('a Kitsu season is the TVmaze episodes from the one that aired on its start date, numbered from 1', () => {
    const season2 = alignEpisodes(entry(), show())
    expect(season2).toHaveLength(12)
    expect(season2[0]).toEqual({ season: 1, number: 1, name: 'Beast Titan', airdate: '2017-04-01' })
    expect(season2[11]?.name).toBe('Scream')
  })
  test('a second cour starts mid-season, a day off across time zones', () => {
    const part2 = alignEpisodes(
      entry({
        startDate: '2019-04-29',
        endDate: '2019-07-01',
        episodeCount: 10,
        tvdb: { series: '267440', season: 3 },
      }),
      show(),
    )
    expect(part2[0]).toMatchObject({ number: 1, name: 'The Town Where Everything Began' })
    expect(part2).toHaveLength(10)
  })
  test('no guide beats a wrong one: no episode on the start date, or a run that ends on another day', () => {
    expect(alignEpisodes(entry({ startDate: '2017-03-20' }), show())).toEqual([])
    expect(alignEpisodes(entry({ episodeCount: 13 }), show())).toEqual([])
    expect(alignEpisodes(entry({ startDate: null }), show())).toEqual([])
  })
  test('a finished entry TVmaze has fewer episodes of gets none of them; an airing one gets what is listed', () => {
    const throughSeason2 = show().filter((row) => row.season <= 2)
    expect(alignEpisodes(entry({ episodeCount: 13 }), throughSeason2)).toEqual([])
    expect(alignEpisodes(entry({ episodeCount: 13, endDate: null }), throughSeason2)).toHaveLength(12)
  })
  test('an airing entry with no count runs to the end of its season', () => {
    const airing = alignEpisodes(entry({ episodeCount: null, endDate: null }), show())
    expect(airing).toHaveLength(12)
  })
  test('a season released all at once passes on its own: exactly one TVmaze season, though the end date differs', () => {
    const allAtOnce = show().map((row) => (row.season === 2 ? { ...row, airdate: '2017-04-01' } : row))
    expect(alignEpisodes(entry({ endDate: '2017-05-01' }), allAtOnce)).toHaveLength(12)
  })
  test("per episode TVmaze's name wins, Kitsu fills empty, stand-in or Japanese-script names, and unnamed episodes are left out", () => {
    const merged = mergeGuide(
      [
        { season: 1, number: 1, name: 'From TVmaze', airdate: '2020-01-01' },
        { season: 1, number: 2, name: 'TBA' },
        { season: 1, number: 3, name: '' },
        { season: 1, number: 5, name: 'コレマデ×ト×コレカラ' },
        { season: 1, number: 6, name: '寄生獣' },
      ],
      [
        { number: 1, name: 'From Kitsu', airdate: '2019-12-31' },
        { number: 2, name: 'Kitsu only', airdate: '2020-01-08' },
        { number: 3, name: 'Episode 3', airdate: null },
        { number: 4, name: null, airdate: null },
        { number: 5, name: 'Until Now × And × From Now', airdate: null },
      ],
    )
    expect(merged).toEqual({
      seasons: [],
      episodes: [
        { season: 1, number: 1, name: 'From TVmaze', airdate: '2020-01-01' },
        { season: 1, number: 2, name: 'Kitsu only', airdate: '2020-01-08' },
        { season: 1, number: 5, name: 'Until Now × And × From Now' },
        { season: 1, number: 6, name: '寄生獣' },
      ],
    })
  })
  test("a Kitsu anime gets TVmaze's names through its TheTVDB id, and Kitsu's episodes only when names are missing", async () => {
    const routes = {
      '/anime/8671/episodes': fixture('kitsu-episodes.json'),
      '/anime/8671': fixture('kitsu-entry.json'),
      '/lookup/shows?thetvdb=267440': () =>
        new Response(null, { status: 301, headers: { location: 'https://api.tvmaze.com/shows/919' } }),
      '/shows/919/episodes': fixture('tvmaze-anime-episodes.json'),
    }
    const kitsu = fakeFetch(routes)
    const tvmaze = fakeFetch(routes)
    const guide = await animeGuide('8671', { kitsu: createKitsu(kitsu.fetcher), tvmaze: createTvmaze(tvmaze.fetcher) })
    expect(names(guide.episodes).slice(0, 2)).toEqual(['Beast Titan', "I'm Home"])
    expect(guide.episodes).toHaveLength(12)
    expect(kitsu.urls.some((url) => url.includes('/episodes'))).toBe(false)
  })
  test("TVmaze failing or not knowing the show leaves Kitsu's names; nothing at all is an empty guide", async () => {
    const kitsu = createKitsu(
      fakeFetch({ '/anime/8671/episodes': fixture('kitsu-episodes.json'), '/anime/8671': fixture('kitsu-entry.json') })
        .fetcher,
    )
    const down = await animeGuide('8671', { kitsu, tvmaze: createTvmaze(async () => failures.down()) })
    expect(names(down.episodes)[0]).toBe('Beast Titan')
    const unknown = await animeGuide('8671', { kitsu, tvmaze: createTvmaze(fakeFetch({}).fetcher) })
    expect(unknown.episodes).toHaveLength(12)
    const gone = await animeGuide('8671', {
      kitsu: createKitsu(fakeFetch({}).fetcher),
      tvmaze: createTvmaze(fakeFetch({}).fetcher),
    })
    expect(gone).toEqual({ seasons: [], episodes: [] })
  })
  test('a sequel Kitsu maps to nothing finds the show through its prequels, and still needs its own start date there', async () => {
    // Kitsu entry `id`: the recorded Season 2 (TheTVDB-mapped) without `prequels`, else unmapped with those prequels.
    const entryBody = (id: string, prequels?: string[], startDate = '2017-04-01') => {
      const body = fixture('kitsu-entry.json') as { data: { id: string; attributes: object }; included: unknown[] }
      body.data = { ...body.data, id, attributes: { ...body.data.attributes, startDate } }
      if (prequels)
        body.included = prequels.map((prequel) => ({
          type: 'mediaRelationships',
          attributes: { role: 'prequel' },
          relationships: { destination: { data: { type: 'anime', id: prequel } } },
        }))
      return body
    }
    const guide = async (sequelStart: string) => {
      const { fetcher } = fakeFetch({
        '/anime/3/episodes': { data: [], meta: { count: 0 } },
        // A recut (4) that leads nowhere comes first; the walk still reaches 2 and then 1.
        '/anime/3?': entryBody('3', ['4', '2'], sequelStart),
        '/anime/4?': entryBody('4', []),
        '/anime/2?': entryBody('2', ['1']),
        '/anime/1?': entryBody('1'),
        '/lookup/shows?thetvdb=267440': () =>
          new Response(null, { status: 301, headers: { location: 'https://api.tvmaze.com/shows/919' } }),
        '/shows/919/episodes': fixture('tvmaze-anime-episodes.json'),
        '/search/shows': [],
      })
      return animeGuide('3', { kitsu: createKitsu(fetcher), tvmaze: createTvmaze(fetcher) })
    }
    expect(names((await guide('2017-04-01')).episodes)[0]).toBe('Beast Titan')
    expect((await guide('2017-03-15')).episodes).toEqual([])
  })
  test('without a TheTVDB id only one search hit with the same title and year is used', async () => {
    const bare = fixture('kitsu-entry.json') as { included: unknown }
    bare.included = []
    const kitsu = createKitsu(
      fakeFetch({ '/anime/8671/episodes': { data: [], meta: { count: 0 } }, '/anime/8671': bare }).fetcher,
    )
    const hit = (name: string, premiered: string) => ({
      show: { id: 919, name, premiered, url: `https://www.tvmaze.com/shows/919/x` },
    })
    const search = (results: unknown[]) =>
      createTvmaze(
        fakeFetch({ '/search/shows': results, '/shows/919/episodes': fixture('tvmaze-anime-episodes.json') }).fetcher,
      )
    const guide = (results: unknown[]) => animeGuide('8671', { kitsu, tvmaze: search(results) })
    expect((await guide([hit('Attack on Titan: Season 2', '2017-04-01')])).episodes).toHaveLength(12)
    expect((await guide([hit('Attack on Titan', '2017-04-01')])).episodes).toEqual([])
    expect((await guide([hit('Attack on Titan Season 2', '2016-04-01')])).episodes).toEqual([])
  })
})

describe('Steam (games)', () => {
  const details = fixture('steam-details.json') as Record<string, { success: boolean; data: Record<string, unknown> }>
  // Answers appdetails from the recording for Hades, "not found" for other apps, and no vertical art.
  const store =
    (portrait: () => Response = () => new Response(null, { status: 404 })): Fetcher =>
    async (url) => {
      if (url.includes('library_600x900')) return portrait()
      if (url.includes('storesearch')) return json(fixture('steam-search.json'))
      const id = new URL(url).searchParams.get('appids')!
      return json(details[id] ? { [id]: details[id] } : { [id]: { success: false } })
    }
  const jpeg = (width: number, height: number) => () =>
    new Response(
      new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0, 7, 8, height >> 8, height & 255, width >> 8, width & 255, 1, 17, 0]),
      { headers: { 'content-type': 'image/jpeg' } },
    )

  test('search returns real games only, with the store link, year and the wide header as the fallback cover', async () => {
    const hits = await createSteam(store()).search('hades')
    expect(hits).toHaveLength(1)
    expect(hits[0]).toMatchObject({
      provider: 'steam',
      id: '1145360',
      title: 'Hades',
      year: 2020,
      url: 'https://store.steampowered.com/app/1145360/',
    })
    expect(hits[0]?.coverUrl).toContain('header')
  })
  test('search prefers Steam vertical art when it exists, and ignores landscape images', async () => {
    expect((await createSteam(store(jpeg(600, 900))).search('hades'))[0]?.coverUrl).toBe(
      'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1145360/library_600x900.jpg',
    )
    expect((await createSteam(store(jpeg(900, 600))).search('hades'))[0]?.coverUrl).toContain('header')
  })
  test('a soundtrack or other non-game app is skipped without losing the games around it', async () => {
    const music = { success: true, data: { type: 'music', steam_appid: 1145350, name: 'Hades II OST' } }
    const fetcher: Fetcher = async (url) =>
      url.includes('storesearch')
        ? json(fixture('steam-search.json'))
        : url.includes('library_600x900')
          ? new Response(null, { status: 404 })
          : (() => {
              const id = new URL(url).searchParams.get('appids')!
              return json(
                id === '1145350' ? { [id]: music } : details[id] ? { [id]: details[id] } : { [id]: { success: false } },
              )
            })()
    expect((await createSteam(fetcher).search('hades')).map((hit) => hit.id)).toEqual(['1145360'])
    expect(await createSteam(async () => json({ 1145350: music })).lookup('1145350')).toBeNull()
  })
  test('lookup fills year, description, genres and platform; an app that is gone is null', async () => {
    const found = await createSteam(store()).lookup('1145360')
    expect(found).toMatchObject({
      year: 2020,
      details: { category: 'games', platform: expect.stringContaining('windows') },
    })
    expect(found?.genres?.length).toBeGreaterThan(0)
    expect(await createSteam(store()).lookup('999')).toBeNull()
  })
  test('Steam genres use the shared names, and store flags are not genres', async () => {
    const data = { ...details['1145360']!.data }
    const genres = ['Indie', 'Role-Playing', 'Free To Play', 'Early Access', 'Action'].map((description) => ({
      description,
    }))
    const found = await createSteam(async () => json({ 1145360: { success: true, data: { ...data, genres } } })).lookup(
      '1145360',
    )
    expect(found?.genres).toEqual(['RPG', 'Action'])
  })
  test('lookup refuses bad ids and an answer for a different app', async () => {
    await expect(createSteam(store()).lookup('../../bad')).rejects.toThrow('Invalid Steam app ID')
    const wrong = { 1145360: { success: true, data: { ...details['1145360']!.data, steam_appid: 99999 } } }
    await expect(createSteam(async () => json(wrong)).lookup('1145360')).rejects.toThrow('identity')
  })
  test('a failed portrait lookup falls back to the header instead of failing the search', async () => {
    expect(
      (await createSteam(store(() => new Response(null, { status: 503 }))).search('hades'))[0]?.coverUrl,
    ).toContain('header')
  })
  test('malformed search and detail payloads are errors, not empty results', async () => {
    await expect(createSteam(async () => json({ items: [{ id: 'x' }] })).search('x')).rejects.toThrow(
      'invalid game candidate',
    )
    await expect(
      createSteam(async (url) =>
        url.includes('storesearch') ? json(fixture('steam-search.json')) : json({ nope: true }),
      ).search('x'),
    ).rejects.toThrow('invalid game details')
  })
})

describe('Open Library (books)', () => {
  test('search maps work id, author, year and a large cover', async () => {
    const { fetcher, urls } = fakeFetch({ 'search.json': fixture('openlibrary-search.json') })
    const [hit] = await createOpenLibrary(fetcher).search(' left hand of darkness ')
    const url = new URL(urls[0]!)
    expect(url.searchParams.get('q')).toBe('left hand of darkness')
    expect(url.searchParams.get('limit')).toBe('10')
    expect(hit).toEqual({
      provider: 'openlibrary',
      id: '/works/OL59800W',
      title: 'The Left Hand of Darkness',
      year: 1969,
      author: 'Ursula K. Le Guin',
      coverUrl: 'https://covers.openlibrary.org/b/id/10618463-L.jpg',
      url: 'https://openlibrary.org/works/OL59800W',
    })
  })
  test('every spelling of a work key becomes one canonical id; other keys are refused', async () => {
    const search = (key: string) => createOpenLibrary(async () => json({ docs: [{ key, title: 'T' }] })).search('t')
    for (const key of ['OL123W', 'works/OL123W', '/works/OL123W'])
      expect((await search(key))[0]?.id).toBe('/works/OL123W')
    for (const key of ['/books/OL123M', 'works/OL123W/extra', 'OLabcW', '//works/OL123W'])
      await expect(search(key)).rejects.toThrow('invalid work identifier')
  })
  test('missing optional fields are fine; a bad cover id or an overlong query is an error', async () => {
    const [bare] = await createOpenLibrary(async () => json({ docs: [{ key: 'OL1W', title: 'Bare' }] })).search('bare')
    expect(bare).toMatchObject({ year: null, coverUrl: null })
    expect(bare).not.toHaveProperty('author')
    await expect(
      createOpenLibrary(async () => json({ docs: [{ key: 'OL1W', title: 'T', cover_i: -4 }] })).search('t'),
    ).rejects.toThrow('invalid cover')
    await expect(createOpenLibrary(async () => json({ docs: [] })).search('x'.repeat(121))).rejects.toThrow(
      '120 characters',
    )
  })
  test('search keeps a sane median page count and drops an odd one', async () => {
    const search = async (pages: unknown) =>
      (
        await createOpenLibrary(async () =>
          json({ docs: [{ key: 'OL1W', title: 'T', number_of_pages_median: pages }] }),
        ).search('t')
      )[0]
    expect(await search(496)).toMatchObject({ totalPages: 496 })
    for (const odd of [0, -3, 12.5, 90_000, '300', null]) expect(await search(odd)).not.toHaveProperty('totalPages')
  })
  test('lookup reads the description, whether a string or { value }, without markdown links or the source footer', async () => {
    const work = (description: unknown) => json({ key: '/works/OL59800W', title: 'T', description })
    const lookup = (description: unknown) => createOpenLibrary(async () => work(description)).lookup('/works/OL59800W')
    expect(await lookup('Plain text.')).toEqual({
      url: 'https://openlibrary.org/works/OL59800W',
      description: 'Plain text.',
    })
    expect(
      await lookup({
        type: '/type/text',
        value: 'See [the review](https://example.com/r).\r\n\r\n----------\r\nSource: x',
      }),
    ).toMatchObject({ description: 'See the review.' })
    expect(await lookup(undefined)).toEqual({ url: 'https://openlibrary.org/works/OL59800W' })
  })
  test('lookup keeps only the subjects that clearly are genres (a recorded work with 40 subjects)', async () => {
    const { fetcher } = fakeFetch({ '/works/OL59800W.json': fixture('openlibrary-work.json') })
    expect((await createOpenLibrary(fetcher).lookup('/works/OL59800W'))?.genres).toEqual(['Sci-Fi', 'Fantasy'])
    const none = json({ key: '/works/OL59800W', title: 'T', subjects: ['Fiction', 'Gender', 'Betrayal'] })
    expect(await createOpenLibrary(async () => none).lookup('/works/OL59800W')).not.toHaveProperty('genres')
  })
  test('lookup: a work that is gone is null; bad ids and another work are errors', async () => {
    expect(await createOpenLibrary(async () => new Response(null, { status: 404 })).lookup('/works/OL1W')).toBeNull()
    await expect(createOpenLibrary().lookup('/books/OL1M')).rejects.toThrow('Invalid Open Library work ID')
    await expect(
      createOpenLibrary(async () => json({ key: '/works/OL2W', title: 'T' })).lookup('/works/OL1W'),
    ).rejects.toThrow('different work')
  })
})

describe('Wikidata (games)', () => {
  const wiki = (cover: unknown = (fixture('wikipedia-covers.json') as { portrait: unknown }).portrait) => ({
    'list=search': fixture('wikidata-search.json'),
    'props=labels&': fixture('wikidata-labels.json'), // platform and genre names
    'ids=Q17185964&': fixture('wikidata-botw.json'), // one game with its statements
    'action=wbgetentities': fixture('wikidata-entities.json'), // the light read behind a search
    'en.wikipedia.org': cover,
  })

  test('search finds video games only, in two requests, with the year from the description and no cover yet', async () => {
    const { fetcher, urls } = fakeFetch(wiki())
    const hits = await createWikidata(fetcher).search(' zelda breath ')
    expect(new URL(urls[0]!).searchParams.get('srsearch')).toBe('zelda breath haswbstatement:P31=Q7889')
    expect(urls).toHaveLength(2)
    expect(hits).toEqual([
      {
        provider: 'wikidata',
        id: 'Q17185964',
        title: 'The Legend of Zelda: Breath of the Wild',
        year: 2017,
        coverUrl: null,
        url: 'https://en.wikipedia.org/wiki/The_Legend_of_Zelda%3A_Breath_of_the_Wild',
      },
      expect.objectContaining({ id: 'Q64577191', year: 2023 }),
    ])
  })
  test('a search with no matches makes no second request', async () => {
    const { fetcher, urls } = fakeFetch({ 'list=search': { query: { search: [] } } })
    expect(await createWikidata(fetcher).search('zzzz')).toEqual([])
    expect(urls).toHaveLength(1)
  })
  test('lookup fills the first release year, platforms, tidy genres and the portrait box art', async () => {
    const found = await createWikidata(fakeFetch(wiki()).fetcher).lookup('Q17185964')
    expect(found).toEqual({
      url: 'https://en.wikipedia.org/wiki/The_Legend_of_Zelda%3A_Breath_of_the_Wild',
      year: 2017,
      description: '2017 action-adventure video game developed by Nintendo',
      genres: ['Action-adventure', 'RPG', 'Post-apocalyptic'],
      coverUrl: 'https://upload.wikimedia.org/wikipedia/en/c/c6/The_Legend_of_Zelda_Breath_of_the_Wild.jpg',
      details: { category: 'games', platform: 'Wii U, Nintendo Switch, Nintendo Switch 2' },
    })
  })
  test('wide box art (a multi-game box) is kept; a failing Wikipedia leaves the cover empty without failing the lookup', async () => {
    const wide = (fixture('wikipedia-covers.json') as { wide: unknown }).wide
    expect(await createWikidata(fakeFetch(wiki(wide)).fetcher).lookup('Q17185964')).toMatchObject({
      coverUrl: 'https://upload.wikimedia.org/wikipedia/en/a/af/Pok%C3%A9mon_Red_and_Blue_cover_art.webp',
    })
    const down = { ...wiki(), 'en.wikipedia.org': failures.down }
    const found = await createWikidata(fakeFetch(down).fetcher).lookup('Q17185964')
    expect(found).toMatchObject({ year: 2017 })
    expect(found).not.toHaveProperty('coverUrl')
  })
  test('lookup: an item that is not a video game or is gone is null; a bad id is refused before any request', async () => {
    const notAGame = fixture('wikidata-botw.json') as { entities: { Q17185964: { claims: { P31: unknown[] } } } }
    notAGame.entities.Q17185964.claims.P31 = []
    expect(await createWikidata(fakeFetch({ 'action=wbgetentities': notAGame }).fetcher).lookup('Q17185964')).toBeNull()
    const gone = { entities: { Q9: { id: 'Q9', missing: '' } } }
    expect(await createWikidata(fakeFetch({ 'action=wbgetentities': gone }).fetcher).lookup('Q9')).toBeNull()
    const { fetcher, urls } = fakeFetch({})
    await expect(createWikidata(fetcher).lookup('Q1 } UNION {')).rejects.toThrow('Invalid Wikidata item ID')
    expect(urls).toEqual([])
  })
  test('malformed responses are errors, not empty results', async () => {
    await expect(createWikidata(async () => json({ nope: true })).search('x')).rejects.toThrow(
      'invalid search response',
    )
    await expect(
      createWikidata(
        fakeFetch({ 'list=search': fixture('wikidata-search.json'), 'action=wbgetentities': {} }).fetcher,
      ).search('x'),
    ).rejects.toThrow('invalid entity response')
  })
})

describe('Games search (Wikidata + Steam)', () => {
  const hit = (provider: string, id: string, title: string, year: number | null): Hit => ({
    provider,
    id,
    title,
    year,
    coverUrl: null,
    url: null,
  })
  const provider = (hits: Hit[] | Error): Provider => ({
    search: async () => {
      if (hits instanceof Error) throw hits
      return hits
    },
    lookup: async () => null,
  })
  const hades = hit('wikidata', 'Q59756366', 'Hades', 2020)
  const steamHades = hit('steam', '1145360', 'HADES', 2020)

  test("a game both sources list appears once, as Steam's entry, in Wikidata's position", () => {
    const botw = hit('wikidata', 'Q17185964', 'Breath of the Wild', 2017)
    expect(mergeGames([botw, hades], [steamHades])).toEqual([botw, steamHades])
  })
  test('games only Steam knows follow; same title with another year is a different game', () => {
    const steamOnly = hit('steam', '5', 'Indie Thing', 2022)
    const doom93 = hit('wikidata', 'Q1', 'Doom', 1993)
    const doom16 = hit('steam', '379720', 'DOOM', 2016)
    expect(mergeGames([doom93], [doom16, steamOnly])).toEqual([doom93, doom16, steamOnly])
  })
  test('release dates a year apart (early access) are still one game', () => {
    const early = hit('wikidata', 'Q3', 'Hades II', 2024)
    const full = hit('steam', '1145350', 'Hades II', 2025)
    expect(mergeGames([early], [full])).toEqual([full])
  })
  test('an exact title match is listed first', async () => {
    const hits = [hit('wikidata', 'Q1', 'Hades II', 2024), hit('wikidata', 'Q2', 'Hades Nebula', 1987), steamHades]
    const found = await searchGames('hades', { wikidata: provider(hits.slice(0, 2)), steam: provider([steamHades]) })
    expect(found.map((h) => h.title)).toEqual(['HADES', 'Hades II', 'Hades Nebula'])
  })
  test('two games titled only in Japanese are told apart by their letters', () => {
    const persona = hit('wikidata', 'Q4', 'ペルソナ', 2016)
    const yakuza = hit('steam', '638970', '龍が如く', 2015)
    expect(mergeGames([persona], [yakuza])).toEqual([persona, yakuza])
  })
  test('an unknown year never merges two entries', () => {
    expect(mergeGames([hit('wikidata', 'Q2', 'Hades', null)], [steamHades])).toHaveLength(2)
  })
  test("one source failing leaves the other's results; a failure with nothing to show is an error, not 'no matches'", async () => {
    const down = provider(new Error('Wikidata request failed (HTTP 429)'))
    expect(await searchGames('hades', { wikidata: down, steam: provider([steamHades]) })).toEqual([steamHades])
    expect(await searchGames('hades', { wikidata: provider([hades]), steam: down })).toEqual([hades])
    await expect(searchGames('hades', { wikidata: down, steam: provider([]) })).rejects.toThrow('HTTP 429')
    await expect(searchGames('hades', { wikidata: down, steam: down })).rejects.toThrow('HTTP 429')
    expect(await searchGames('zzzz', { wikidata: provider([]), steam: provider([]) })).toEqual([])
  })
})

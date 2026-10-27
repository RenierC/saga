import './fetch-guard'
import { ensureDatabaseReady } from '../src/db'
import { createApp } from '../src/api/app'
import { EnrichService } from '../src/api/services/enrichService'
import { ResolveService } from '../src/api/services/resolveService'
import { CinemetaService } from '../src/api/services/cinemetaService'
import { SteamStoreService } from '../src/api/services/steamStoreService'

import { savedHadesDetailsFixture, savedHadesSearchFixture } from '../src/api/fixtures/steam-store-test-fixtures'

// Deterministic provider objects are constructed inside each child process.
// No credentials or live provider calls are inherited by this fixture entry.
let selectedMetadataFailures = 0
const fixtureOpenLibrary = {
  async searchByTitle(query: string) {
    if (query.includes('Acceptance Atlas')) {
      return [
        {
          source: 'openlibrary' as const,
          externalId: '/works/OL_E2E_ACCEPTANCE_FIRST',
          canonicalUrl: 'https://openlibrary.org/works/OL_E2E_ACCEPTANCE_FIRST',
          title: 'The Acceptance Atlas First Edition',
          year: 2018,
          coverImage: 'https://covers.openlibrary.org/b/id/301-M.jpg',
          subtitle: 'First Acceptance Author',
          details: { author: 'First Acceptance Author', totalPages: 200, publisher: 'First Acceptance Press' },
        },
        {
          source: 'openlibrary' as const,
          externalId: '/works/OL_E2E_ACCEPTANCE_SELECTED',
          canonicalUrl: 'https://openlibrary.org/works/OL_E2E_ACCEPTANCE_SELECTED',
          title: 'The Acceptance Atlas',
          year: 2025,
          coverImage: 'https://covers.openlibrary.org/b/id/302-M.jpg',
          subtitle: 'Acceptance Author',
          details: {},
        },
      ]
    }
    return [
      {
        source: 'openlibrary' as const,
        externalId: '/works/OL_E2E_FIRST',
        canonicalUrl: 'https://openlibrary.org/works/OL_E2E_FIRST',
        title: 'The Deterministic Atlas First Edition',
        year: 2018,
        coverImage: 'https://covers.openlibrary.org/b/id/101-M.jpg',
        subtitle: 'First Fixture Author',
        details: { author: 'First Fixture Author', totalPages: 200, publisher: 'First Press' },
      },
      {
        source: 'openlibrary' as const,
        externalId: '/works/OL_E2E_FIXTURE',
        canonicalUrl: 'https://openlibrary.org/works/OL_E2E_FIXTURE',
        title: 'The Deterministic Atlas',
        year: 2024,
        coverImage: 'https://covers.openlibrary.org/b/id/202-M.jpg',
        subtitle: 'Fixture Author',
        details: {},
      },
    ]
  },
  async fetchWorkDetails(id: string) {
    // The current detail transition issues two initial enrich requests; fail
    // both only for this unique selected identity so the manual retry stays visible.
    if (id === '/works/OL_E2E_ACCEPTANCE_SELECTED' && selectedMetadataFailures < 2) {
      selectedMetadataFailures += 1
      throw new Error('deterministic first metadata attempt failure')
    }
    return { author: 'Fixture Author', totalPages: 320, publisher: 'Fixture Press' }
  },
}
const emptyResolver = { async searchByTitle(): Promise<[]> { return [] } }
const fixtureTvMazeFetch = async (input: string | URL | Request) => {
  const url = new URL(String(input))
  if (url.origin !== 'https://api.tvmaze.com') throw new Error('Unexpected TVMaze fixture host')
  if (url.pathname === '/shows/90003') return Response.json({ premiered: '1998-04-01', image: { original: 'https://images.invalid/tvmaze-fixture.jpg' } })
  if (url.pathname === '/shows/90003/episodes') return Response.json([{ season: 1 }, { season: 1 }, { season: 2 }])
  throw new Error(`Unexpected TVMaze fixture path: ${url.pathname}`)
}
const fixtureKitsu = {
  async searchByTitle(query: string) {
    if (!query.toLowerCase().includes('kitsu anime tracer')) return []
    return [
      { source: 'kitsu', externalId: '90001', canonicalUrl: 'https://kitsu.io/anime/90001', title: 'Kitsu Anime Tracer First', year: 2020, coverImage: 'https://images.invalid/kitsu-first.png', subtitle: null, details: {} },
      { source: 'kitsu', externalId: '90002', canonicalUrl: 'https://kitsu.io/anime/90002', title: 'Kitsu Anime Tracer Selected', year: 2021, coverImage: 'https://images.invalid/kitsu-selected.png', subtitle: null, details: {} },
    ]
  },
  async fetchAnimeById(id: string) {
    if (id !== '90002') throw new Error(`Unexpected Kitsu fixture ID: ${id}`)
    return { title: 'Kitsu Anime Tracer Selected', year: 2021, coverImage: 'https://images.invalid/kitsu-selected.png', canonicalUrl: 'https://kitsu.io/anime/90002', description: 'Fictional Kitsu fixture synopsis.', totalEpisodes: 12, animeType: 'TV', airingStatus: 'finished' }
  },
}
const fixtureCinemeta = new CinemetaService(async input => {
  const url = new URL(String(input))
  if (url.pathname === '/catalog/movie/top/search=Cinemeta%20Dune%20tracer.json') return Response.json({ metas: [
    { id: 'tt0087182', type: 'movie', name: 'Dune', releaseInfo: '1984', poster: 'https://images.invalid/dune-1984.jpg' },
    { id: 'tt1160419', type: 'movie', name: 'Dune', releaseInfo: '2021', poster: 'https://images.invalid/dune-2021.jpg' },
  ] })
  if (url.pathname === '/meta/movie/tt1160419.json') return Response.json({ meta: {
    id: 'tt1160419', type: 'movie', name: 'Dune', releaseInfo: '2021', poster: 'https://images.invalid/dune-2021.jpg',
    description: 'A fictional fixture plot.', runtime: '155 min', director: ['Fixture Director'], genres: ['Science Fiction'], imdbRating: 8.1,
  } })
  throw new Error(`Unexpected Cinemeta fixture request: ${url.pathname}`)
})
async function fixturePortraitPng(width: number, height: number): Promise<Uint8Array> {
  const crc = (bytes: Uint8Array) => {
    let value = 0xffffffff
    for (const byte of bytes) {
      value ^= byte
      for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0)
    }
    return (value ^ 0xffffffff) >>> 0
  }
  const chunk = (type: string, data: Uint8Array) => {
    const bytes = new Uint8Array(data.length + 12)
    const view = new DataView(bytes.buffer)
    view.setUint32(0, data.length); bytes.set(new TextEncoder().encode(type), 4); bytes.set(data, 8)
    view.setUint32(8 + data.length, crc(bytes.subarray(4, 8 + data.length)))
    return bytes
  }
  const header = new Uint8Array(13)
  const view = new DataView(header.buffer)
  view.setUint32(0, width); view.setUint32(4, height); header.set([8, 2, 0, 0, 0], 8)
  const raw = new Uint8Array((width * 3 + 1) * height)
  const compressor = new CompressionStream('deflate')
  const writer = compressor.writable.getWriter()
  await writer.write(raw); await writer.close()
  const imageData = new Uint8Array(await new Response(compressor.readable).arrayBuffer())
  const parts = [new Uint8Array([137,80,78,71,13,10,26,10]), chunk('IHDR', header), chunk('IDAT', imageData), chunk('IEND', new Uint8Array())]
  const result = new Uint8Array(parts.reduce((size, part) => size + part.length, 0))
  let offset = 0
  for (const part of parts) { result.set(part, offset); offset += part.length }
  return result
}
const steamStoreService = new SteamStoreService(async (input, init) => {
  const url = new URL(String(input))
  if (url.hostname === 'shared.akamai.steamstatic.com') {
    if (url.pathname === '/store_item_assets/steam/apps/620/library_600x900.jpg') return new Response('portrait absent in deterministic Portal fixture', { status: 404 })
    if (url.pathname !== '/store_item_assets/steam/apps/1145360/library_600x900.jpg') throw new Error(`Unexpected Steam asset path: ${url.pathname}`)
    const bytes = await fixturePortraitPng(600, 900)
    const headers = new Headers(init?.headers)
    const range = /bytes=(\d+)-(\d+)/.exec(headers.get('range') ?? '')
    const start = Number(range?.[1] ?? 0), end = Math.min(Number(range?.[2] ?? bytes.length - 1), bytes.length - 1)
    return new Response(bytes.slice(start, end + 1), { status: 206, headers: { 'content-type': 'image/png', 'content-range': `bytes ${start}-${end}/${bytes.length}` } })
  }
  if (url.hostname !== 'store.steampowered.com') throw new Error('Unexpected fixture provider host')
  if (url.pathname === '/api/storesearch/') {
    const term = url.searchParams.get('term')?.toLowerCase() ?? ''
    if (term.includes('portal')) return Response.json({ total: 1, items: [{ type: 'app', name: 'Portal', id: 620 }] })
    return Response.json(term.includes('hades') ? savedHadesSearchFixture : { total: 0, items: [] })
  }
  if (url.pathname === '/api/appdetails') {
    const appId = url.searchParams.get('appids') ?? ''
    if (appId === '620') return Response.json({ '620': { success: true, data: {
      type: 'game', name: 'Portal', steam_appid: 620,
      header_image: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/620/header.jpg',
      short_description: 'Aperture Science invites you to solve puzzles with a portal device.',
      release_date: { coming_soon: false, date: 'Oct 10, 2007' },
      genres: [{ id: '1', description: 'Action' }], platforms: { windows: true },
    } } })
    const fixture = savedHadesDetailsFixture[appId as keyof typeof savedHadesDetailsFixture]
    return Response.json(fixture ? { [appId]: fixture } : { [appId]: { success: false } })
  }
  throw new Error(`Unexpected Steam fixture path: ${url.pathname}`)
})

ensureDatabaseReady()
const app = createApp({
  resolveService: new ResolveService({
    openLibraryService: fixtureOpenLibrary,
    cinemetaService: fixtureCinemeta,
    tvMazeService: emptyResolver,
    kitsuService: fixtureKitsu,
    steamStoreService,
  }),
  enrichService: new EnrichService({ openLibraryService: fixtureOpenLibrary, steamStoreService, cinemetaService: fixtureCinemeta, kitsuService: fixtureKitsu, tvMazeFetch: fixtureTvMazeFetch }),
})
Bun.serve({ hostname: '127.0.0.1', port: Number(Bun.env.SAGA_API_PORT), fetch: app.fetch })

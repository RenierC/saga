import { describe, expect, test } from 'bun:test'
import { ResolveService } from './services/resolveService'
import { CinemetaService } from './services/cinemetaService'
import { OpenLibraryService } from './services/openLibraryService'
import { TvMazeService } from './services/tvMazeService'
import { KitsuService } from './services/kitsuService'

const categories = ['movies', 'books', 'series', 'anime'] as const
type Category = typeof categories[number]
type ProviderFetcher = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const emptyBody = (category: Category): unknown => ({
  movies: { metas: [] },
  books: { docs: [] },
  series: [],
  anime: { data: [] },
})[category]
const resultBody = (category: Category): unknown => ({
  movies: { metas: [{ id: 'tt1234567', name: 'Film', year: 2020, type: 'movie' }] },
  books: { docs: [{ key: '/works/OL1W', title: 'Book' }] },
  series: [{ show: { id: 1, name: 'Series' } }],
  anime: { data: [{ id: '2', type: 'anime', attributes: { canonicalTitle: 'Anime' } }] },
})[category]

function resolver(category: Category, fetcher: ProviderFetcher): ResolveService {
  const selected = {
    movies: new CinemetaService(fetcher),
    books: new OpenLibraryService(fetcher),
    series: new TvMazeService(fetcher),
    anime: new KitsuService({ fetch: fetcher }),
  }
  const empty = { searchByTitle: async () => [] }
  return new ResolveService({
    cinemetaService: category === 'movies' ? selected.movies : empty,
    openLibraryService: category === 'books' ? selected.books : empty,
    tvMazeService: category === 'series' ? selected.series : empty,
    kitsuService: category === 'anime' ? selected.anime : empty,
    steamStoreService: empty,
  })
}

describe('real provider search adapter → resolver outcomes', () => {
  test('TVmaze resolver returns safe plain-text summary from the selected result', async () => {
    const result = await resolver('series', async () => response([{ show: { id: 12, name: 'Fixture', summary: '<p>Small <b>voyage</b> &amp; return.</p><script>bad()</script>' } }]))
      .resolveByCategoryWithOutcome('fixture', 'series')
    expect(result.results[0]).toMatchObject({ externalId: '12', details: { description: 'Small voyage & return.' } })
  })
  test('HTTP 401/429/500 and thrown network errors are unavailable for all adapters', async () => {
    for (const category of categories) {
      for (const status of [401, 429, 500]) {
        const resolved = await resolver(category, async () => response({}, status))
          .resolveByCategoryWithOutcome('query', category)
        expect(resolved).toMatchObject({ results: [], outcome: { category, status: 'unavailable' } })
      }
      const network = await resolver(category, async () => { throw new Error('synthetic network detail') })
        .resolveByCategoryWithOutcome('query', category)
      expect(network.outcome).toMatchObject({ category, status: 'unavailable' })
      expect(JSON.stringify(network)).not.toContain('synthetic network detail')
    }
  }, 30_000)

  test('HTTP 200 provider error and malformed payloads are unavailable', async () => {
    const providerErrors: Record<Category, unknown> = {
      movies: { error: 'provider error' },
      books: { error: 'provider error' },
      series: { error: 'provider error' },
      anime: { errors: [{ title: 'provider error' }] },
    }
    const malformed: Record<Category, unknown> = {
      movies: { Response: 'True' }, books: { docs: {} }, series: { unexpected: [] },
      anime: { data: {} },
    }
    for (const category of categories) {
      for (const body of [providerErrors[category], malformed[category]]) {
        const resolved = await resolver(category, async () => response(body))
          .resolveByCategoryWithOutcome('query', category)
        expect(resolved).toMatchObject({ results: [], outcome: { category, status: 'unavailable' } })
      }
    }
    const quota = await resolver('movies', async () => response({ error: 'Too many requests!' }, 503))
      .resolveByCategoryWithOutcome('query', 'movies')
    expect(quota.outcome.status).toBe('unavailable')
  })

  test('valid empty responses succeed, while successful results keep category mapping', async () => {
    for (const category of categories) {
      const empty = await resolver(category, async () => response(emptyBody(category)))
        .resolveByCategoryWithOutcome('none', category)
      expect(empty).toMatchObject({ results: [], outcome: { category, status: 'success' } })
      const found = await resolver(category, async () => response(resultBody(category)))
        .resolveByCategoryWithOutcome('found', category)
      expect(found.outcome).toMatchObject({ category, status: 'success' })
      expect(found.results[0]).toMatchObject({ category })
    }
  })

  test('movie search has no key dependency; universal search keeps partial success and safe errors', async () => {
    const keyless = await resolver('movies', async () => response(emptyBody('movies')))
      .resolveByCategoryWithOutcome('query', 'movies')
    expect(keyless.outcome).toMatchObject({ category: 'movies', status: 'success' })
    const mixed = new ResolveService({
      cinemetaService: { searchByTitle: async () => { throw new Error('synthetic provider detail') } },
      openLibraryService: { searchByTitle: async () => [] },
      tvMazeService: { searchByTitle: async () => [] },
      kitsuService: { searchByTitle: async () => [] },
      steamStoreService: { searchByTitle: async () => [] },
    })
    const all = await mixed.resolveAllWithOutcomes('query')
    expect(all.outcomes.filter(outcome => outcome.status === 'success')).toHaveLength(4)
    expect(all.outcomes.find(outcome => outcome.category === 'movies')).toMatchObject({ status: 'unavailable' })
    expect(JSON.stringify(all)).not.toContain('synthetic provider detail')
  })
})

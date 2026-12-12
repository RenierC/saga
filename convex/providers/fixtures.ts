// Test helpers: recorded API responses (`__fixtures__/`) served through an injected fetch, so no test touches the network.
import type { Fetcher } from './types'
import cinemetaMeta from './__fixtures__/cinemeta-meta.json'
import cinemetaSearch from './__fixtures__/cinemeta-search.json'
import kitsuAnime from './__fixtures__/kitsu-anime.json'
import kitsuCategories from './__fixtures__/kitsu-categories.json'
import kitsuEntry from './__fixtures__/kitsu-entry.json'
import kitsuEpisodes from './__fixtures__/kitsu-episodes.json'
import kitsuGenres from './__fixtures__/kitsu-genres.json'
import kitsuSearch from './__fixtures__/kitsu-search.json'
import openlibraryWork from './__fixtures__/openlibrary-work.json'
import openlibrarySearch from './__fixtures__/openlibrary-search.json'
import steamDetails from './__fixtures__/steam-details.json'
import steamSearch from './__fixtures__/steam-search.json'
import wikidataBotw from './__fixtures__/wikidata-botw.json'
import wikidataEntities from './__fixtures__/wikidata-entities.json'
import wikidataLabels from './__fixtures__/wikidata-labels.json'
import wikidataSearch from './__fixtures__/wikidata-search.json'
import wikipediaCovers from './__fixtures__/wikipedia-covers.json'
import tvmazeAnimeEpisodes from './__fixtures__/tvmaze-anime-episodes.json'
import tvmazeEpisodes from './__fixtures__/tvmaze-episodes.json'
import tvmazeSearch from './__fixtures__/tvmaze-search.json'
import tvmazeSeasons from './__fixtures__/tvmaze-seasons.json'
import tvmazeShow from './__fixtures__/tvmaze-show.json'

const FIXTURES: Record<string, unknown> = {
  'cinemeta-meta.json': cinemetaMeta,
  'cinemeta-search.json': cinemetaSearch,
  'kitsu-anime.json': kitsuAnime,
  'kitsu-categories.json': kitsuCategories,
  'kitsu-entry.json': kitsuEntry,
  'kitsu-episodes.json': kitsuEpisodes,
  'kitsu-genres.json': kitsuGenres,
  'kitsu-search.json': kitsuSearch,
  'openlibrary-work.json': openlibraryWork,
  'openlibrary-search.json': openlibrarySearch,
  'steam-details.json': steamDetails,
  'steam-search.json': steamSearch,
  'wikidata-botw.json': wikidataBotw,
  'wikidata-entities.json': wikidataEntities,
  'wikidata-labels.json': wikidataLabels,
  'wikidata-search.json': wikidataSearch,
  'wikipedia-covers.json': wikipediaCovers,
  'tvmaze-anime-episodes.json': tvmazeAnimeEpisodes,
  'tvmaze-episodes.json': tvmazeEpisodes,
  'tvmaze-search.json': tvmazeSearch,
  'tvmaze-seasons.json': tvmazeSeasons,
  'tvmaze-show.json': tvmazeShow,
}
/** A recorded response, as a fresh copy so a test can alter it. */
export const fixture = (name: string): unknown => structuredClone(FIXTURES[name])
export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

/** A fetch that answers each request from `routes` (first key contained in the URL) and records the URLs it saw. */
export function fakeFetch(routes: Record<string, unknown | (() => Response)>) {
  const urls: string[] = []
  const fetcher: Fetcher = async (url) => {
    urls.push(url)
    const key = Object.keys(routes).find((route) => url.includes(route))
    if (!key) return new Response(null, { status: 404 })
    const route = routes[key]
    return typeof route === 'function' ? (route as () => Response)() : json(route)
  }
  return { fetcher, urls }
}

/** One failure case per provider: redirects, oversized bodies and network errors are all refused. */
export const failures = {
  redirect: () => new Response(null, { status: 302, headers: { location: 'https://evil.example' } }),
  oversizedStream: () =>
    new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array(1_000_001))
          controller.close()
        },
      }),
    ),
  down: () => new Response('down', { status: 503 }),
}

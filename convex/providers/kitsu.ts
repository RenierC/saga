// Anime: Kitsu.
import { normalizeGenres } from '../shared/genres'
import type { Fetcher, Hit, ProviderDetails, Provider } from './types'
import { fetchJson, htmlText, httpsUrl, present, record, text } from './util'

const BASE = 'https://kitsu.io/api/edge'
const ID = /^[0-9]{1,20}$/
/** An anime's own page, for its hits and its lookup. */
const page = (id: string) => `https://kitsu.io/anime/${id}`

/** Kitsu's `averageRating` is a percentage string such as "82.5"; the app shows 0–10. */
function rating(value: unknown): number | null {
  const percent = typeof value === 'string' ? Number(value) : NaN
  return Number.isFinite(percent) && percent > 0 && percent <= 100 ? Math.round(percent) / 10 : null
}

function parse(value: unknown) {
  if (
    !record(value) ||
    value.type !== 'anime' ||
    typeof value.id !== 'string' ||
    !ID.test(value.id) ||
    !record(value.attributes)
  )
    throw new Error('Kitsu returned an invalid anime record')
  const a = value.attributes
  const titles = record(a.titles) ? a.titles : {}
  const title = text(a.canonicalTitle) ?? text(titles.en) ?? text(titles.en_jp)
  if (!title) throw new Error('Kitsu anime record has no title')
  const year = typeof a.startDate === 'string' && /^\d{4}/.test(a.startDate) ? Number(a.startDate.slice(0, 4)) : null
  const poster = record(a.posterImage) ? a.posterImage : {}
  const totalEpisodes =
    typeof a.episodeCount === 'number' &&
    Number.isSafeInteger(a.episodeCount) &&
    a.episodeCount >= 0 &&
    a.episodeCount <= 10_000
      ? a.episodeCount
      : null
  return {
    id: value.id,
    title,
    year: year !== null && year >= 1 && year <= 9999 ? year : null,
    coverUrl:
      httpsUrl(poster.original) ?? httpsUrl(poster.large) ?? httpsUrl(poster.medium) ?? httpsUrl(poster.small) ?? null,
    totalEpisodes,
    description: htmlText(a.synopsis),
    format: text(a.showType),
    airingStatus: text(a.status),
    rating: rating(a.averageRating),
  }
}

/** Kitsu's tag-like categories that are real genres; the rest (Japan, Violence, Swordplay, ...) are not. */
const CATEGORY_GENRES = new Set([
  'action',
  'adventure',
  'comedy',
  'drama',
  'fantasy',
  'horror',
  'mystery',
  'romance',
  'science fiction',
  'slice of life',
  'supernatural',
  'psychological',
  'thriller',
  'sports',
  'mecha',
  'music',
  'historical',
  'school life',
])

/**
 * Genres of an anime: Kitsu's own genre list when it has one, else the most used of its categories that
 * are real genres (newer titles only have categories). A failing request only costs the genres.
 */
async function kitsuGenres(get: (path: string) => Promise<unknown>, id: string): Promise<string[]> {
  const names = (payload: unknown, field: string) =>
    record(payload) && Array.isArray(payload.data)
      ? payload.data.flatMap((row) =>
          record(row) && record(row.attributes) && row.attributes.nsfw !== true ? [row.attributes[field]] : [],
        )
      : []
  const own = normalizeGenres(names(await get(`/anime/${id}/genres`).catch(() => null), 'name'))
  if (own.length) return own.slice(0, 5)
  const query = new URLSearchParams({ 'page[limit]': '20', sort: '-totalMediaCount' })
  const categories = names(await get(`/anime/${id}/categories?${query}`).catch(() => null), 'title')
  return normalizeGenres(
    categories.filter((title) => typeof title === 'string' && CATEGORY_GENRES.has(title.toLowerCase())),
  ).slice(0, 5)
}

export function createKitsu(fetcher: Fetcher = fetch): Provider {
  const get = (path: string) => fetchJson(fetcher, 'Kitsu', `${BASE}${path}`, { accept: 'application/vnd.api+json' })
  return {
    async search(input) {
      const query = input.trim()
      if (!query) return []
      if (query.length > 120) throw new Error('Search text must be 120 characters or fewer')
      const payload = await get(`/anime?${new URLSearchParams({ 'filter[text]': query, 'page[limit]': '10' })}`)
      if (!record(payload) || !Array.isArray(payload.data) || payload.data.length > 10)
        throw new Error('Kitsu returned an invalid search response')
      return payload.data.map((row): Hit => {
        const anime = parse(row)
        return {
          provider: 'kitsu',
          id: anime.id,
          title: anime.title,
          year: anime.year,
          coverUrl: anime.coverUrl,
          url: page(anime.id),
          ...(anime.totalEpisodes === null ? {} : { totalEpisodes: anime.totalEpisodes }),
        }
      })
    },
    async lookup(id): Promise<ProviderDetails | null> {
      if (!ID.test(id)) throw new Error('Invalid Kitsu anime ID')
      const payload = await get(`/anime/${id}`)
      if (payload === null) return null
      if (!record(payload) || !record(payload.data) || payload.data.id !== id)
        throw new Error('Kitsu anime identity mismatch')
      const anime = parse(payload.data)
      const genres = await kitsuGenres(get, id)
      return {
        url: page(id),
        ...(genres.length ? { genres } : {}),
        ...present({ year: anime.year, description: anime.description, coverUrl: anime.coverUrl }),
        details: {
          category: 'anime',
          ...present({ totalEpisodes: anime.totalEpisodes, format: anime.format, airingStatus: anime.airingStatus }),
        },
        ...(anime.rating === null ? {} : { providerRating: { label: 'Kitsu', value: anime.rating } }),
      }
    },
  }
}

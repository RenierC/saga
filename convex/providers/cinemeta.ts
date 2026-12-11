// Movies: Cinemeta (IMDb ids). Search is a catalog query, lookup is the full meta record.
import { normalizeGenres } from '../shared/genres'
import type { Fetcher, Hit, ProviderDetails, Provider } from './types'
import { fetchJson, httpsUrl, present, record } from './util'

const HOST = 'https://v3-cinemeta.strem.io'
const RESULT_LIMIT = 8
const MAX_QUERY_LENGTH = 200
const IMDB_ID = /^tt[0-9]{7,10}$/
/** A movie's own page, for its hits and its lookup. */
const page = (id: string) => `https://www.imdb.com/title/${id}/`

type Meta = {
  id: string
  type: 'movie'
  name: string
  year?: number | string | null
  releaseInfo?: unknown
  poster?: string | null
  description?: string | null
  runtime?: string | null
  imdbRating?: number | string | null
  genres?: string[] | null
  director?: string[] | string | null
}

function isMovie(value: unknown): value is Meta {
  return (
    record(value) &&
    typeof value.id === 'string' &&
    IMDB_ID.test(value.id) &&
    value.type === 'movie' &&
    typeof value.name === 'string' &&
    value.name.trim().length > 0 &&
    (value.year == null || typeof value.year === 'number' || typeof value.year === 'string') &&
    (value.releaseInfo == null || typeof value.releaseInfo === 'string') &&
    ['poster', 'description', 'runtime'].every((key) => value[key] == null || typeof value[key] === 'string') &&
    (value.imdbRating == null || typeof value.imdbRating === 'number' || typeof value.imdbRating === 'string') &&
    (value.genres == null || (Array.isArray(value.genres) && value.genres.every((item) => typeof item === 'string'))) &&
    (value.director == null ||
      typeof value.director === 'string' ||
      (Array.isArray(value.director) && value.director.every((item) => typeof item === 'string')))
  )
}

// `releaseInfo`, when present, is authoritative.
function yearOf(meta: Meta): number | null {
  if (meta.releaseInfo !== undefined) {
    if (typeof meta.releaseInfo !== 'string') return null
    const match = /^\s*(\d{4})\s*$/.exec(meta.releaseInfo)
    if (!match) return null
    const year = Number(match[1])
    return year >= 1800 && year <= 2100 ? year : null
  }
  return typeof meta.year === 'number' && Number.isInteger(meta.year) && meta.year >= 1800 && meta.year <= 2100
    ? meta.year
    : null
}

function detailsOf(meta: Meta): ProviderDetails {
  const runtimeMatch = typeof meta.runtime === 'string' ? /^\s*(\d+)\s*(?:min|minutes)\s*$/i.exec(meta.runtime) : null
  const runtime = runtimeMatch ? Number(runtimeMatch[1]) : null
  const ratingText =
    typeof meta.imdbRating === 'string' && /^\s*(?:\d+(?:\.\d+)?|\.\d+)\s*$/.test(meta.imdbRating)
      ? meta.imdbRating.trim()
      : null
  const rating = typeof meta.imdbRating === 'number' ? meta.imdbRating : ratingText === null ? NaN : Number(ratingText)
  const director = Array.isArray(meta.director) ? meta.director.join(', ') : meta.director
  const genres = normalizeGenres(meta.genres)
  return {
    ...present({
      year: yearOf(meta),
      description: meta.description?.trim() ? meta.description : null,
      coverUrl: httpsUrl(meta.poster),
    }),
    ...(genres.length ? { genres } : {}),
    details: {
      category: 'movies',
      ...present({
        runtime: runtime !== null && Number.isSafeInteger(runtime) && runtime > 0 && runtime <= 1000 ? runtime : null,
        director: director || null,
      }),
    },
    ...(Number.isFinite(rating) && rating >= 0 && rating <= 10
      ? { providerRating: { label: 'IMDb', value: rating } }
      : {}),
  }
}

export function createCinemeta(fetcher: Fetcher = fetch): Provider {
  return {
    async search(text) {
      const query = text.trim()
      if (!query) return []
      if (query.length > MAX_QUERY_LENGTH) throw new Error('Search text must be 200 characters or fewer')
      const payload = await fetchJson(
        fetcher,
        'Cinemeta',
        `${HOST}/catalog/movie/top/search=${encodeURIComponent(query)}.json`,
      )
      if (!record(payload) || !Array.isArray(payload.metas))
        throw new Error('Cinemeta returned an invalid search response')
      // Every candidate must be well formed; only the ones typed "movie" are kept.
      if (!payload.metas.every((meta) => record(meta) && isMovie({ ...meta, type: 'movie' })))
        throw new Error('Cinemeta returned an invalid movie candidate')
      return payload.metas
        .filter(isMovie)
        .slice(0, RESULT_LIMIT)
        .map((meta): Hit => ({
          provider: 'cinemeta',
          id: meta.id,
          title: meta.name,
          year: yearOf(meta),
          coverUrl: httpsUrl(meta.poster) ?? null,
          url: page(meta.id),
        }))
    },
    async lookup(id) {
      if (!IMDB_ID.test(id)) throw new Error('Invalid IMDb movie ID')
      const payload = await fetchJson(fetcher, 'Cinemeta', `${HOST}/meta/movie/${encodeURIComponent(id)}.json`)
      if (payload === null) return null
      if (!record(payload) || !isMovie(payload.meta)) throw new Error('Cinemeta returned invalid movie details')
      if (payload.meta.id !== id) throw new Error('Cinemeta movie identity mismatch')
      return { url: page(id), ...detailsOf(payload.meta) }
    },
  }
}

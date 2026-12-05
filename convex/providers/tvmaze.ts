// Series: TVmaze. Search and lookup return the show; `guide` adds seasons and episode names.
import { normalizeGenres } from '../shared/genres'
import type { Fetcher, Hit, Metadata, Provider } from './types'
import { fetchJson, httpsUrl, present, record, text } from './util'

const HOST = 'https://api.tvmaze.com'
const ID = /^[1-9][0-9]{0,9}$/

type Show = { id: string; title: string; year: number | null; url: string; coverUrl: string | null; metadata: Metadata }

function summary(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const clean = value
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(?:p|div|li|h[1-6])\s*>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (_match, code: string) => {
      if (code[0] === '#') {
        const hex = code[1]?.toLowerCase() === 'x'
        const n = Number.parseInt(code.slice(hex ? 2 : 1), hex ? 16 : 10)
        return Number.isSafeInteger(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ' '
      }
      return (
        ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' } as Record<string, string>)[
          code.toLowerCase()
        ] ?? ' '
      )
    })
    .replace(/\s+/g, ' ')
    .trim()
  return clean ? clean.slice(0, 10_000) : null
}

function canonicalUrl(value: unknown, id: string): string | null {
  if (typeof value !== 'string' || value.length > 2000) return null
  try {
    const url = new URL(value)
    return url.protocol === 'https:' &&
      url.hostname === 'www.tvmaze.com' &&
      !url.port &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      new RegExp(`^/shows/${id}/[^/]+$`).test(url.pathname)
      ? value
      : null
  } catch {
    return null
  }
}

function parseShow(value: unknown): Show {
  if (!record(value) || !ID.test(String(value.id)) || typeof value.name !== 'string' || !value.name.trim())
    throw new Error('TVmaze returned an invalid show candidate')
  const id = String(value.id)
  const url = canonicalUrl(value.url, id)
  if (!url) throw new Error('TVmaze show identity did not match its canonical URL')
  let year: number | null = null
  if (value.premiered != null) {
    if (typeof value.premiered !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value.premiered))
      throw new Error('TVmaze returned an invalid premiere date')
    const n = Number(value.premiered.slice(0, 4))
    if (n >= 1800 && n <= 2100) year = n
  }
  const image = record(value.image) ? value.image : null
  const coverUrl = httpsUrl(image?.original) ?? httpsUrl(image?.medium) ?? null
  const network = record(value.network) ? text(value.network.name) : null
  const webChannel = record(value.webChannel) ? text(value.webChannel.name) : null
  const rating =
    record(value.rating) &&
    typeof value.rating.average === 'number' &&
    Number.isFinite(value.rating.average) &&
    value.rating.average >= 0 &&
    value.rating.average <= 10
      ? value.rating.average
      : null
  const genres = normalizeGenres(value.genres)
  return {
    id,
    title: value.name.trim().slice(0, 500),
    year,
    url,
    coverUrl,
    metadata: {
      ...present({ year, description: summary(value.summary), coverUrl }),
      ...(genres.length ? { genres } : {}),
      details: { category: 'series', ...present({ network: network ?? webChannel, airingStatus: text(value.status) }) },
      ...(rating === null ? {} : { providerRating: { label: 'TVmaze', value: rating } }),
    },
  }
}

function parseSeasons(value: unknown) {
  if (!Array.isArray(value)) throw new Error('TVmaze returned an invalid seasons response')
  const rows = value
    .map((row) => {
      if (
        !record(row) ||
        !Number.isSafeInteger(row.number) ||
        Number(row.number) < 0 ||
        Number(row.number) > 10_000 ||
        (row.episodeOrder != null &&
          (!Number.isSafeInteger(row.episodeOrder) ||
            Number(row.episodeOrder) < 1 ||
            Number(row.episodeOrder) > 10_000))
      )
        throw new Error('TVmaze returned an invalid season')
      return { season: row.number as number, episodeOrder: (row.episodeOrder as number | null | undefined) ?? null }
    })
    .filter((row) => row.season > 0)
  if (new Set(rows.map((row) => row.season)).size !== rows.length) throw new Error('TVmaze returned duplicate seasons')
  return rows
}

function parseEpisodes(value: unknown) {
  if (!Array.isArray(value)) throw new Error('TVmaze returned an invalid episodes response')
  return value.map((row) => {
    if (
      !record(row) ||
      !Number.isSafeInteger(row.season) ||
      Number(row.season) < 1 ||
      Number(row.season) > 10_000 ||
      !Number.isSafeInteger(row.number) ||
      Number(row.number) < 1 ||
      Number(row.number) > 10_000 ||
      typeof row.name !== 'string'
    )
      throw new Error('TVmaze returned an invalid episode')
    return { season: row.season as number, number: row.number as number, name: row.name.slice(0, 500) }
  })
}

export type Guide = {
  seasons: { season: number; episodeOrder: number | null }[]
  episodes: { season: number; number: number; name: string }[]
}

export function createTvmaze(fetcher: Fetcher = fetch): Provider & { guide(id: string): Promise<Guide> } {
  const get = (path: string) => fetchJson(fetcher, 'TVmaze', `${HOST}${path}`)
  return {
    async search(text) {
      const query = text.trim()
      if (!query) return []
      if (query.length > 120) throw new Error('Search text must be 120 characters or fewer')
      const payload = await get(`/search/shows?${new URLSearchParams({ q: query })}`)
      if (!Array.isArray(payload)) throw new Error('TVmaze returned an invalid search response')
      if (payload.length > 100 || payload.some((row) => !record(row) || !record(row.show)))
        throw new Error('TVmaze returned an invalid search candidate')
      return payload.slice(0, 8).map((row): Hit => {
        const show = parseShow((row as { show: unknown }).show)
        return {
          provider: 'tvmaze',
          id: show.id,
          title: show.title,
          year: show.year,
          coverUrl: show.coverUrl,
          url: show.url,
        }
      })
    },
    async lookup(id) {
      if (!ID.test(id)) throw new Error('Invalid TVmaze show ID')
      const payload = await get(`/shows/${id}`)
      if (payload === null) return null
      if (!record(payload) || String(payload.id) !== id) throw new Error('TVmaze show identity mismatch')
      return parseShow(payload).metadata
    },
    /** Seasons and episode names. Either half may be missing; both failing is an error. */
    async guide(id) {
      if (!ID.test(id)) throw new Error('Invalid TVmaze show ID')
      const [seasons, episodes] = await Promise.allSettled([
        get(`/shows/${id}/seasons`).then(parseSeasons),
        get(`/shows/${id}/episodes`).then(parseEpisodes),
      ])
      if (seasons.status === 'rejected' && episodes.status === 'rejected')
        throw new Error('TVmaze guide could not be loaded')
      return {
        seasons: seasons.status === 'fulfilled' ? seasons.value : [],
        episodes: episodes.status === 'fulfilled' ? episodes.value : [],
      }
    },
  }
}

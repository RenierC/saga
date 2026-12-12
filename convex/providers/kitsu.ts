// Anime: Kitsu. Besides search and lookup, an anime's episode names and what an anime guide needs to find the same
// episodes on TVmaze (`animeGuide.ts`): its air dates, episode count and TheTVDB mapping.
import { normalizeGenres } from '../shared/genres'
import type { Fetcher, Hit, KitsuEntry, KitsuEpisode, ProviderDetails, Provider } from './types'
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

const DATE = /^\d{4}-\d{2}-\d{2}$/
const date = (value: unknown) => (typeof value === 'string' && DATE.test(value) ? value : null)

/** Kitsu's episode pages hold at most 20; the tracker lists at most 500 episodes. */
const EPISODE_PAGE = 20
/** Pages asked for at once, to stay polite to Kitsu on a long series. */
const PAGES_AT_ONCE = 5
const MAX_EPISODES = 500

/** TheTVDB in Kitsu's mappings: `thetvdb/series` 267440, or `thetvdb` 267440/2 (series/season). */
function tvdbOf(included: unknown): KitsuEntry['tvdb'] {
  const rows = Array.isArray(included) ? included : []
  let series: string | null = null
  let season: number | null = null
  for (const row of rows) {
    if (!record(row) || row.type !== 'mappings' || !record(row.attributes)) continue
    const { externalSite: site, externalId: id } = row.attributes
    if (typeof id !== 'string') continue
    const [, pairSeries, pairSeason] = /^([1-9][0-9]{0,9})\/([1-9][0-9]{0,3})$/.exec(id) ?? []
    if (site === 'thetvdb' && pairSeries) {
      series ??= pairSeries
      if (series === pairSeries) season = Number(pairSeason)
    } else if ((site === 'thetvdb/series' || site === 'thetvdb') && /^[1-9][0-9]{0,9}$/.test(id)) series ??= id
  }
  return series ? { series, season } : null
}

/** The prequels among an entry's relationships (`include=mediaRelationships.destination`), TV series first. */
function prequelsOf(included: unknown): string[] {
  const rows = (Array.isArray(included) ? included : []).filter(record)
  const prequels = rows.flatMap((row) => {
    const target =
      record(row.relationships) && record(row.relationships.destination) && row.relationships.destination.data
    const prequel =
      row.type === 'mediaRelationships' && record(row.attributes) && row.attributes.role === 'prequel' && record(target)
    return prequel && target.type === 'anime' && typeof target.id === 'string' && ID.test(target.id) ? [target.id] : []
  })
  const isTv = (id: string) =>
    rows.some(
      (row) => row.type === 'anime' && row.id === id && record(row.attributes) && row.attributes.subtype === 'TV',
    )
  return [...prequels.filter(isTv), ...prequels.filter((id) => !isTv(id))]
}

function parseEpisode(row: unknown): KitsuEpisode | null {
  if (!record(row) || !record(row.attributes)) throw new Error('Kitsu returned an invalid episode')
  const a = row.attributes
  if (!Number.isSafeInteger(a.number) || Number(a.number) < 1 || Number(a.number) > 10_000) return null
  const titles = record(a.titles) ? a.titles : {}
  return {
    number: a.number as number,
    name: text(titles.en_us) ?? text(titles.en) ?? text(a.canonicalTitle) ?? text(titles.en_jp),
    airdate: date(a.airdate),
  }
}

export type Kitsu = Provider & {
  entry(id: string): Promise<KitsuEntry | null>
  /** An entry's episodes, up to the first 500. */
  episodes(id: string): Promise<KitsuEpisode[]>
}

export function createKitsu(fetcher: Fetcher = fetch): Kitsu {
  const get = (path: string) =>
    fetchJson(fetcher, 'Kitsu', `${BASE}${path}`, { headers: { accept: 'application/vnd.api+json' } })
  const episodePage = async (id: string, offset: number) => {
    const query = new URLSearchParams({
      'page[limit]': String(EPISODE_PAGE),
      'page[offset]': String(offset),
      'fields[episodes]': 'number,titles,canonicalTitle,airdate',
    })
    const payload = await get(`/anime/${id}/episodes?${query}`)
    if (!record(payload) || !Array.isArray(payload.data) || payload.data.length > EPISODE_PAGE)
      throw new Error('Kitsu returned an invalid episodes response')
    const count = record(payload.meta) && Number.isSafeInteger(payload.meta.count) ? Number(payload.meta.count) : 0
    return { count, episodes: payload.data.map(parseEpisode).filter((row) => row !== null) }
  }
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
    async entry(id) {
      if (!ID.test(id)) throw new Error('Invalid Kitsu anime ID')
      const query = new URLSearchParams({
        include: 'mappings,mediaRelationships.destination',
        'fields[anime]': 'canonicalTitle,titles,startDate,endDate,episodeCount,subtype,mappings,mediaRelationships',
        'fields[mappings]': 'externalSite,externalId',
        'fields[mediaRelationships]': 'role,destination',
        'fields[manga]': 'slug',
      })
      const payload = await get(`/anime/${id}?${query}`)
      if (payload === null) return null
      if (!record(payload) || !record(payload.data) || payload.data.id !== id)
        throw new Error('Kitsu anime identity mismatch')
      const anime = parse({ ...payload.data, type: 'anime' })
      const a = record(payload.data.attributes) ? payload.data.attributes : {}
      const titles = record(a.titles) ? a.titles : {}
      return {
        titles: [...new Set([anime.title, text(titles.en), text(titles.en_us), text(titles.en_jp)])].filter(
          (title) => title !== null,
        ),
        startDate: date(a.startDate),
        endDate: date(a.endDate),
        episodeCount: anime.totalEpisodes || null,
        tvdb: tvdbOf(payload.included),
        prequels: prequelsOf(payload.included),
      }
    },
    async episodes(id) {
      if (!ID.test(id)) throw new Error('Invalid Kitsu anime ID')
      const first = await episodePage(id, 0)
      const offsets = []
      for (let offset = EPISODE_PAGE; offset < Math.min(first.count, MAX_EPISODES); offset += EPISODE_PAGE)
        offsets.push(offset)
      const rest = []
      for (let i = 0; i < offsets.length; i += PAGES_AT_ONCE)
        rest.push(...(await Promise.all(offsets.slice(i, i + PAGES_AT_ONCE).map((offset) => episodePage(id, offset)))))
      return [first, ...rest].flatMap((page) => page.episodes)
    },
  }
}

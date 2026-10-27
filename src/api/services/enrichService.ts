/**
 * Enrich Service
 *
 * Orchestrates external metadata enrichment for items.
 * Delegates API calls to existing service singletons where possible,
 * keeping direct fetches only for endpoints without existing wrappers.
 *
 * All DB access goes through itemRepository (Single Responsibility Principle).
 *
 * Sync contract: items.year is the canonical year field for the frontend.
 * Every enrich path syncs the external year back to items after the details upsert.
 * See docs/adr/0010-enrich-pipeline.md.
 */

import { itemRepository } from '../repositories/itemRepository'
import { openLibraryService } from './openLibraryService'
import { tvMazeService } from './tvMazeService'
import { kitsuService } from './kitsuService'
import { cinemetaService } from './cinemetaService'
import type { CinemetaService } from './cinemetaService'
import { steamStoreService } from './steamStoreService'
import type { Category } from '@saga/shared/types/domain'
import { isSelectedSteamHeader } from '@saga/shared/steamCover'

function steamPlainText(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const text = value
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(?:p|div|li|h[1-6])\s*>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (_entity, code: string) => {
      if (code[0] === '#') {
        const hex = code[1]?.toLowerCase() === 'x'
        const point = Number.parseInt(code.slice(hex ? 2 : 1), hex ? 16 : 10)
        return Number.isFinite(point) && point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : ' '
      }
      return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' } as Record<string, string>)[code.toLowerCase()] ?? ' '
    })
    .replace(/\s+/g, ' ')
    .trim()
  return text ? text.slice(0, 10_000) : null
}

export interface EnrichServiceProviders {
  openLibraryService?: Pick<typeof openLibraryService, 'searchByTitle' | 'fetchWorkDetails'>
  steamStoreService?: Pick<typeof steamStoreService, 'fetchGameById'> & Partial<Pick<typeof steamStoreService, 'fetchPortraitById'>>
  cinemetaService?: Pick<CinemetaService, 'getMovieById'>
  kitsuService?: Pick<typeof kitsuService, 'fetchAnimeById'>
  tvMazeFetch?: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>
}

export class EnrichService {
  constructor(private readonly providers: EnrichServiceProviders = {}) {}

  private get openLibrary() {
    return this.providers.openLibraryService ?? openLibraryService
  }


  private get steam() { return this.providers.steamStoreService ?? steamStoreService }
  private get cinemeta() { return this.providers.cinemetaService ?? cinemetaService }
  private get kitsu() { return this.providers.kitsuService ?? kitsuService }

  /**
   * Enrich a single item by its ID.
   * Checks existing details first (idempotent — skips if already enriched).
   * Returns a result object: { enriched: true, category, details } or
   * { skipped: true, reason } or { error: string, detail?: string }.
   */
  async enrichItem(id: string): Promise<Record<string, unknown>> {
    const item = await itemRepository.findItemOnly(id)
    if (!item) return { error: 'Item not found' }

    // A manual entry has no authoritative provider identity. Never infer one from title.
    const selectedSource: Partial<Record<Category, string[]>> = {
      books: ['openlibrary'], movies: ['imdb', 'omdb', 'cinemeta'], series: ['tvmaze'], anime: ['kitsu'], games: ['steam'],
    }
    const extIds = await itemRepository.findAllExternalIds(id)
    const selected = extIds.find(e => selectedSource[item.category as Category]?.includes(e.source))
    if (!selected) return { skipped: true, reason: 'no_provider_identity' }

    const existingDetails = await itemRepository.getDetail(item.category as Category, id) as Record<string, unknown> | undefined
    const requiredByCategory: Partial<Record<Category, string[]>> = {
      books: ['author', 'totalPages', 'publisher', 'publishedYear'], movies: ['runtime', 'director', 'plot', 'genres', 'imdbRating'],
      series: ['totalSeasons', 'totalEpisodes', 'network', 'showStatus'], anime: ['animeMetadataChecked'],
      games: ['platform', 'steamDescriptionResolved'],
    }
    const required = requiredByCategory[item.category as Category] ?? []
    const isPresent = (value: unknown) => value !== null && value !== undefined && value !== '' && value !== '[]'
    const needsSteamPortraitUpgrade = selected.source === 'steam' && existingDetails?.steamPortraitChecked !== true
      && (item.coverImage == null || isSelectedSteamHeader(item.coverImage, selected.externalId))
    if (existingDetails && required.length > 0 && !needsSteamPortraitUpgrade && required.every(key => key === 'steamDescriptionResolved'
      ? isPresent(existingDetails.description) || existingDetails.descriptionChecked === true
      : isPresent(existingDetails[key]))) {
      return { skipped: true, reason: 'already_enriched' }
    }

    // Fetch external IDs for this item
    const tvmazeId = extIds.find(e => e.source === 'tvmaze')?.externalId
    const openLibraryId = extIds.find(e => e.source === 'openlibrary')?.externalId

    try {
      return await this.enrichByCategory(item.id, item.title, item.category as Category, extIds, tvmazeId, openLibraryId)
    } catch {
      return { error: 'Enrich failed', detail: 'The metadata provider could not complete the request.' }
    }
  }

  private async enrichByCategory(
    id: string,
    title: string,
    category: Category,
    extIds: { source: string; externalId: string; canonicalUrl: string | null }[],
    tvmazeId: string | undefined,
    openLibraryId: string | undefined,
  ): Promise<Record<string, unknown>> {
    switch (category) {
      case 'series':
        return this.enrichSeries(id, title, extIds, tvmazeId)
      case 'books':
        return this.enrichBook(id, title, openLibraryId)
      case 'movies':
        return this.enrichMovie(id, title, extIds)
      case 'anime':
        return this.enrichAnime(id, title, extIds)
      case 'games':
        return this.enrichGame(id, title, extIds)
      default:
        return { skipped: true, reason: 'no_external_id_or_not_found' }
    }
  }

  // ─── Generic enrichment helper ─────────────────────────────────────────────────
  //
  // All five category methods follow the same DB pattern:
  //   1. Fetch raw external data
  //   2. Map to a detailsData object
  //   3. Call persist(category, detailsData) to upsert details + patch item
  //
  // persist() encapsulates the shared upsert + item-patch logic so that adding
  // a new category enrichment only needs API fetch + details mapping.

  private async persist(
    category: Category,
    id: string,
    detailsData: Record<string, unknown>,
    patchFields: { year?: number | null; coverImage?: string | null; title?: string | null } = {},
  ): Promise<boolean> {
    const existing = await itemRepository.getDetail(category, id) as Record<string, unknown> | undefined
    const meaningful = (value: unknown) => value !== null && value !== undefined && value !== false && value !== '' && value !== '[]' && (!Array.isArray(value) || value.length > 0)
    const missingOnly = Object.fromEntries(Object.entries(detailsData).filter(([key, value]) =>
      meaningful(value) && !meaningful(existing?.[key]),
    ))
    const metadataFields = Object.keys(missingOnly).filter(key => key !== 'workId')
    if (metadataFields.length > 0) await itemRepository.patchDetail(category, id, missingOnly)

    const item = await itemRepository.findItemOnly(id)
    const { year, coverImage } = patchFields
    const itemPatch = {
      ...(year != null && item?.year == null ? { year } : {}),
      ...(coverImage != null && item?.coverImage == null ? { coverImage } : {}),
    }
    if (Object.keys(itemPatch).length > 0) await itemRepository.patchItem(id, itemPatch)
    return metadataFields.length > 0 || Object.keys(itemPatch).length > 0
  }

  // ─── Series enrichment (TVMaze) ────────────────────────────────────────────────

  private async enrichSeries(
    id: string,
    title: string,
    extIds: { source: string; externalId: string; canonicalUrl: string | null }[],
    tvmazeId: string | undefined,
  ): Promise<Record<string, unknown>> {
    const seriesDetailsData: Record<string, unknown> = {}
    const fetchTvMaze = this.providers.tvMazeFetch ?? fetch
    let seriesYear: number | null = null

    if (tvmazeId) {
      // Fetch show data for premiered year
      const showRes = await fetchTvMaze(`https://api.tvmaze.com/shows/${tvmazeId}`)
      if (!showRes.ok) throw new Error(`TVMaze request failed (${showRes.status})`)
      if (showRes.ok) {
        const show = await showRes.json() as { premiered?: string; image?: { original?: string; medium?: string } }
        if (show?.premiered) {
          seriesYear = Number(show.premiered.split('-')[0]) || null
        }
        if (!seriesDetailsData.coverImage) {
          seriesDetailsData.coverImage = show.image?.original || show.image?.medium || null
        }
      }
      // Also fetch episode list to count seasons/episodes
      const epRes = await fetchTvMaze(`https://api.tvmaze.com/shows/${tvmazeId}/episodes`)
      if (!epRes.ok) throw new Error(`TVMaze episodes request failed (${epRes.status})`)
      if (epRes.ok) {
        const episodes = await epRes.json() as { season: number }[]
        if (Array.isArray(episodes)) {
          const seasons = new Set(episodes.map((ep: { season: number }) => ep.season))
          seriesDetailsData.totalSeasons = seasons.size
          seriesDetailsData.totalEpisodes = episodes.length
        }
      }
    } else {
      // Fall back to search by title via tvMazeService
      const searchResults = await tvMazeService.searchByTitle(title)
      const match = searchResults[0]
      if (match) {
        const showId = match.externalId
        const epRes = await fetchTvMaze(`https://api.tvmaze.com/shows/${showId}/episodes`)
        if (!epRes.ok) throw new Error(`TVMaze episodes request failed (${epRes.status})`)
        if (epRes.ok) {
          const episodes = await epRes.json() as { season: number }[]
          if (Array.isArray(episodes)) {
            const seasons = new Set(episodes.map((ep: { season: number }) => ep.season))
            seriesDetailsData.totalSeasons = seasons.size
            seriesDetailsData.totalEpisodes = episodes.length
          }
        }
        // Copy fields from search result details
        if (match.details) {
          const d = match.details as Record<string, unknown>
          seriesDetailsData.network = d.network ?? null
          seriesDetailsData.showStatus = d.showStatus ?? null
          seriesDetailsData.tvmazeRating = d.tvmazeRating ?? null
          seriesDetailsData.officialSite = d.officialSite ?? null
          if (!seriesDetailsData.coverImage) {
            seriesDetailsData.coverImage = d.coverImage ?? null
          }
        }

        // Attach TVMaze external ID
        const existing = extIds.find(e => e.source === 'tvmaze')
        if (!existing) {
          await itemRepository.createExternalId({
            itemId: id,
            source: 'tvmaze',
            externalId: showId,
            canonicalUrl: match.canonicalUrl || `https://www.tvmaze.com/shows/${showId}`,
          })
        }
      }
    }

    const changed = await this.persist('series', id, seriesDetailsData, {
      year: seriesYear,
      coverImage: (seriesDetailsData.coverImage as string | null) ?? null,
    })
    return changed ? { enriched: true, category: 'series', details: seriesDetailsData } : { skipped: true, reason: 'no_metadata' }
  }

  // ─── Book enrichment (Open Library) ────────────────────────────────────────────

  private async enrichBook(
    id: string,
    title: string,
    openLibraryId: string | undefined,
  ): Promise<Record<string, unknown>> {
    // Search data may supply year/cover only when it matches the selected work ID.
    const searchResults = await this.openLibrary.searchByTitle(title)
    const doc = searchResults.find(result => result.externalId === openLibraryId)
    const work = await this.openLibrary.fetchWorkDetails(openLibraryId!)
    const detailsData = {
      author: work.author ?? doc?.details?.author ?? null,
      totalPages: work.totalPages ?? doc?.details?.totalPages ?? null,
      publisher: work.publisher ?? doc?.details?.publisher ?? null,
      publishedYear: doc?.year ?? null,
      workId: openLibraryId,
    }
    const changed = await this.persist('books', id, detailsData, {
      year: doc?.year ?? null,
      coverImage: (doc as { coverImage?: string | null } | undefined)?.coverImage ?? null,
    })
    return changed ? { enriched: true, category: 'books', details: detailsData } : { skipped: true, reason: 'no_metadata' }
  }

  // ─── Movie enrichment (Cinemeta exact IMDb ID) ─────────────────────────────────

  private async enrichMovie(
    id: string,
    _title: string,
    extIds: { source: string; externalId: string; canonicalUrl: string | null }[],
  ): Promise<Record<string, unknown>> {
    const imdbId = extIds.find(e => e.source === 'imdb' || e.source === 'omdb' || e.source === 'cinemeta')?.externalId
    if (!imdbId) return { skipped: true, reason: 'no_provider_identity' }
    const movie = await this.cinemeta.getMovieById(imdbId)
    const runtimeMatch = typeof movie.runtime === 'string' ? /^\s*(\d+)\s*(?:min|minutes)\s*$/i.exec(movie.runtime) : null
    const runtime = runtimeMatch ? Number(runtimeMatch[1]) : null
    const ratingText = typeof movie.imdbRating === 'string' && /^\s*(?:\d+(?:\.\d+)?|\.\d+)\s*$/.test(movie.imdbRating) ? movie.imdbRating.trim() : null
    const rating = typeof movie.imdbRating === 'number' ? movie.imdbRating : ratingText === null ? NaN : Number(ratingText)
    const releaseYearMatch = movie.releaseInfo !== undefined && typeof movie.releaseInfo === 'string' ? /^\s*(\d{4})\s*$/.exec(movie.releaseInfo) : null
    const releaseYear = releaseYearMatch ? Number(releaseYearMatch[1]) : null
    const year = movie.releaseInfo !== undefined
      ? releaseYear !== null && releaseYear >= 1800 && releaseYear <= 2100 ? releaseYear : null
      : typeof movie.year === 'number' && Number.isInteger(movie.year) && movie.year >= 1800 && movie.year <= 2100 ? movie.year : null
    const directors = Array.isArray(movie.director) ? movie.director.join(', ') : movie.director
    const detailsData: Record<string, unknown> = {
      runtime: Number.isFinite(runtime) ? runtime : null,
      director: directors || null,
      year,
      plot: typeof movie.description === 'string' && movie.description.trim() ? movie.description : null,
      genres: JSON.stringify(Array.isArray(movie.genres) ? movie.genres : []),
      imdbRating: Number.isFinite(rating) ? rating : null,
    }
    const changed = await this.persist('movies', id, detailsData, {
      year: detailsData.year as number | null,
      coverImage: typeof movie.poster === 'string' && movie.poster.startsWith('https://') ? movie.poster : null,
    })
    return changed ? { enriched: true, category: 'movies', details: detailsData } : { skipped: true, reason: 'no_metadata' }
  }

  // ─── Anime enrichment (Kitsu selected ID) ─────────────────────────────────────

  private async enrichAnime(
    id: string,
    _title: string,
    extIds: { source: string; externalId: string; canonicalUrl: string | null }[],
  ): Promise<Record<string, unknown>> {
    const selected = extIds.find(e => e.source === 'kitsu')
    if (!selected || !/^\d+$/.test(selected.externalId)) return { skipped: true, reason: 'no_provider_identity' }
    const media = await this.kitsu.fetchAnimeById(selected.externalId)
    if (!media) return { skipped: true, reason: 'no_metadata' }
    const animeDetailsData = {
      description: media.description ?? null,
      animeType: media.animeType ?? null,
      totalEpisodes: typeof media.totalEpisodes === 'number' && Number.isSafeInteger(media.totalEpisodes) && media.totalEpisodes >= 0 ? media.totalEpisodes : null,
      airingStatus: media.airingStatus ?? null,
      animeMetadataChecked: true,
    }
    const changed = await this.persist('anime', id, animeDetailsData, {
      year: typeof media.year === 'number' ? media.year : null,
      coverImage: typeof media.coverImage === 'string' ? media.coverImage : null,
    })
    return changed ? { enriched: true, category: 'anime', details: animeDetailsData } : { skipped: true, reason: 'no_metadata' }
  }

  // ─── Games enrichment (Steam selected ID) ────────────────────────────────────

  private async enrichGame(
    id: string,
    _title: string,
    extIds: { source: string; externalId: string; canonicalUrl: string | null }[],
  ): Promise<Record<string, unknown>> {
    const steamId = extIds.find(e => e.source === 'steam')?.externalId
    if (steamId) {
      const media = await this.steam.fetchGameById(steamId)
      if (!media) return { skipped: true, reason: 'no_metadata' }
      const itemBeforePortrait = await itemRepository.findItemOnly(id)
      const detailsBeforePortrait = await itemRepository.getDetail('games', id) as Record<string, unknown> | undefined
      const shouldCheckPortrait = detailsBeforePortrait?.steamPortraitChecked !== true
        && (itemBeforePortrait?.coverImage == null || isSelectedSteamHeader(itemBeforePortrait?.coverImage, steamId))
      const platform = media.platforms
        ? ['windows', 'mac', 'linux'].filter(key => media.platforms?.[key as keyof typeof media.platforms] === true).join(', ') || null
        : null
      const description = steamPlainText(media.short_description) ?? steamPlainText(media.about_the_game)
      const year = Number(media.release_date?.date?.match(/(18|19|20|21)[0-9]{2}/)?.[0]) || null
      let portrait: Awaited<ReturnType<NonNullable<typeof this.steam.fetchPortraitById>>> | null = null
      let portraitCheckTransient = false
      if (shouldCheckPortrait) {
        try {
          if (!this.steam.fetchPortraitById) throw new Error('Steam portrait provider is not configured')
          portrait = await this.steam.fetchPortraitById(steamId)
        } catch { portraitCheckTransient = true }
      }
      const detailsData = {
        platform, description, descriptionChecked: true,
        ...(!portraitCheckTransient ? { steamPortraitChecked: shouldCheckPortrait || detailsBeforePortrait?.steamPortraitChecked === true } : {}),
      }
      const coverImage = portrait?.url ?? media.header_image ?? null
      const before = await itemRepository.findItemOnly(id)
      const changed = await this.persist('games', id, detailsData, { year, coverImage })
      const portraitUpgraded = portrait?.url && before?.coverImage && isSelectedSteamHeader(before.coverImage, steamId)
        ? await itemRepository.upgradeSteamHeaderCover(id, before.coverImage, portrait.url)
        : false
      if (!changed && !portraitUpgraded) return { skipped: true, reason: 'no_metadata' }
      return description
        ? { enriched: true, category: 'games', details: detailsData }
        : { enriched: true, partial: true, reason: 'description_unavailable', category: 'games', details: detailsData }
    }
    return { skipped: true, reason: 'no_provider_identity' }
  }
}

// Singleton instance for use across the app
export const enrichService = new EnrichService()

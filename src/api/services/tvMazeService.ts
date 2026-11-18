/**
 * TVMaze Service
 *
 * Search TV shows by title via the TVMaze API.
 * Free, no API key required. Attribution required.
 * Docs: https://www.tvmaze.com/api
 */

import type { ResolverResult } from '@saga/shared/types'
import { z } from 'zod'

type ProviderFetcher = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>

export function tvMazeSummaryText(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const text = value.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(?:p|div|li|h[1-6])\s*>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (_entity, code: string) => {
      if (code[0] === '#') {
        const hex = code[1]?.toLowerCase() === 'x'
        const point = Number.parseInt(code.slice(hex ? 2 : 1), hex ? 16 : 10)
        return Number.isFinite(point) && point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : ' '
      }
      return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' } as Record<string, string>)[code.toLowerCase()] ?? ' '
    }).replace(/\s+/g, ' ').trim()
  return text ? text.slice(0, 10_000) : null
}

interface TvMazeShow {
  id: number
  name: string
  premiered: string | null
  url: string
  image?: { original?: string; medium?: string }
  network?: { name: string }
  webChannel?: { name: string }
  status?: string
  rating?: { average: number | null }
  officialSite?: string | null
  summary?: string | null
  genres?: string[]
}

interface TvMazeRow {
  show: TvMazeShow
}

export class TvMazeService {
  private readonly searchUrl = 'https://api.tvmaze.com/search/shows'

  constructor(private readonly fetcher: ProviderFetcher = fetch) {}

  async seasons(showId: string) {
    const response = await this.fetcher(`https://api.tvmaze.com/shows/${encodeURIComponent(showId)}/seasons`)
    if (!response.ok) throw new Error('TVMaze season lookup failed')
    const schema = z.array(z.object({ number: z.number().int().min(0).max(10000), episodeOrder: z.number().int().min(1).max(10000).nullable().optional() }))
    const parsed = schema.parse(await response.json())
    const seasons = parsed.filter(row => row.number > 0).map(row => ({ season: row.number, episodeOrder: row.episodeOrder ?? null }))
    if (new Set(seasons.map(row => row.season)).size !== seasons.length) throw new Error('Duplicate seasons')
    return seasons
  }

  /**
   * Search for TV shows by title.
   * Returns up to 8 results with cover, year, network, and status.
   */
  async searchByTitle(title: string): Promise<ResolverResult[]> {
    const qs = new URLSearchParams({ q: title })
    const res = await this.fetcher(`${this.searchUrl}?${qs}`)
    if (!res.ok) throw new Error(`TVMaze search failed (${res.status})`)
    const data = await res.json() as TvMazeRow[]
    if (!Array.isArray(data) || !data.every(row => row && row.show && typeof row.show.id === 'number' && typeof row.show.name === 'string')) {
      throw new Error('TVMaze response validation failed')
    }

    return data.slice(0, 8).map((row): ResolverResult => {
      const show = row.show
      return {
        source: 'tvmaze',
        externalId: String(show.id),
        canonicalUrl: show.url || null,
        title: show.name,
        year: show.premiered ? Number(String(show.premiered).slice(0, 4)) || null : null,
        coverImage: show.image?.original || show.image?.medium || null,
        subtitle: show.network?.name || show.webChannel?.name || show.status || null,
        details: {
          totalSeasons: null,
          totalEpisodes: null,
          network: show.network?.name || show.webChannel?.name || null,
          showStatus: show.status || null,
          officialSite: show.officialSite || show.url || null,
          tvmazeRating: show.rating?.average || null,
          description: tvMazeSummaryText(show.summary),
          genres: Array.isArray(show.genres) ? show.genres : [],
        },
      }
    })
  }
}

export const tvMazeService = new TvMazeService()

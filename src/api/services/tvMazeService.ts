/**
 * TVMaze Service
 *
 * Search TV shows by title via the TVMaze API.
 * Free, no API key required. Attribution required.
 * Docs: https://www.tvmaze.com/api
 */

import type { ResolverResult } from '@saga/shared/types'

type ProviderFetcher = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>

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
}

interface TvMazeRow {
  show: TvMazeShow
}

export class TvMazeService {
  private readonly searchUrl = 'https://api.tvmaze.com/search/shows'

  constructor(private readonly fetcher: ProviderFetcher = fetch) {}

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
        },
      }
    })
  }
}

export const tvMazeService = new TvMazeService()

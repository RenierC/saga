// The one shape every provider implements. Providers do pure fetch + parse:
// they never touch `ctx.db` and never import each other.
import type { Infer } from 'convex/values'
import type { details } from '../schema'

/** One search result, already in the shape the palette shows and `items.create` takes. */
export type Hit = {
  provider: string
  id: string
  title: string
  year: number | null
  coverUrl: string | null
  url: string | null
  author?: string
  totalEpisodes?: number
  totalPages?: number
}

/** What a lookup can fill on an item. Absent fields stay as they are; the user's edits always win. */
export type ProviderDetails = {
  /** The source's own page (the same as its search hit's), kept on the item's source. */
  url?: string
  year?: number
  description?: string
  genres?: string[]
  coverUrl?: string
  details?: Infer<typeof details>
  /** 0–10, with the source's name ("IMDb", "TVmaze", "Kitsu"). */
  providerRating?: { label: string; value: number }
}

export interface Provider {
  /** Matching titles for a search text, best first. Throws on failure, so "nothing found" is `[]`. */
  search(query: string): Promise<Hit[]>
  /** The selected result's details, or null when the source no longer has it. */
  lookup(id: string): Promise<ProviderDetails | null>
}

/** Episode names (and air dates, `YYYY-MM-DD`) by season and number. An anime's guide is one season. */
export type Guide = {
  seasons: { season: number; episodeOrder: number | null }[]
  episodes: { season: number; number: number; name: string; airdate?: string }[]
}

/** One Kitsu entry (Kitsu often splits seasons and cours into entries), as far as an episode guide needs it. */
export type KitsuEntry = {
  titles: string[]
  startDate: string | null
  endDate: string | null
  episodeCount: number | null
  /** TheTVDB's series, and the season when Kitsu's mapping names one (`267440/2`). */
  tvdb: { series: string; season: number | null } | null
  /** The entries it follows (Season 2 → Season 1; a recut can be a second one), TV series first. */
  prequels: string[]
}

/** An episode's number in its entry (1, 2, … even in "Season 2"), with its English name when Kitsu has one. */
export type KitsuEpisode = { number: number; name: string | null; airdate: string | null }

/** The `fetch` a provider uses; tests pass recorded responses. */
export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>

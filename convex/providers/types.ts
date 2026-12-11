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

/** The `fetch` a provider uses; tests pass recorded responses. */
export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>

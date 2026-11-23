/**
 * Domain types — pure TypeScript types representing Saga's domain concepts.
 * No Zod, no serialization — just what the business logic cares about.
 *
 * These types are used by services and repositories.
 * API layer types (Zod schemas, request/response shapes) live in api/.
 */

export type { Category, Status, ExternalSource } from './enums'
import type { Category, Status } from './enums'

// ─── Base item ────────────────────────────────────────────────────────────────

export interface Item {
  id: string
  category: Category
  title: string
  normalizedTitle: string
  status: Status
  notes: string
  rating: number | null
  consumptionCount: number | null
  revisit: number | null
  tags: string
  coverImage: string | null
  year: number | null   // release year — shown in cards/grid
  createdAt: string
  updatedAt: string
}

/** Item with its category-specific details loaded */
export interface ItemWithDetails<T = unknown> {
  item: Item
  details: T | null
}

/** Canonical read-only tracking values joined onto gallery list rows. */
export type GalleryProgress =
  | { category: 'anime'; currentEpisode: number; totalEpisodes: number | null }
  | { category: 'series'; currentSeason: number; currentEpisode: number }
  | { category: 'books'; currentPage: number | null; totalPages: number | null; currentChapter: number | null; totalChapters: number | null }

export type GalleryItem = Item & { galleryProgress?: GalleryProgress }

// ─── Category detail types ──────────────────────────────────────────────────

export interface MovieDetails {
  runtime?: number
  director?: string
  year?: number
  plot?: string
  genres?: string[]
  imdbRating?: number
}

export interface BookDetails {
  author?: string
  isbn?: string
  totalPages?: number | null
  publisher?: string
  publishedYear?: number
  edition?: string
  language?: string
  description?: string
  genres?: string[]
}

export interface SeriesDetails {
  totalSeasons?: number
  totalEpisodes?: number
  network?: string
  showStatus?: string
  officialSite?: string
  tvmazeRating?: number
  description?: string
  genres?: string[]
}

export interface AnimeDetails {
  studio?: string
  animeType?: string
  totalEpisodes?: number
  sourceMaterial?: string
  airingStatus?: string
  description?: string
  genres?: string[]
}

export interface GameDetails {
  description?: string | null
  genres?: string[]
  platform?: string
  playtime?: number | null
  playedOn?: string | null
}

// ─── Progress types ────────────────────────────────────────────────────────────

export interface SeriesProgress {
  id: string
  itemId: string
  currentSeason: number
  currentEpisode: number
  updatedAt: string
}

export interface BookProgress {
  id: string
  itemId: string
  currentPage: number
  totalPages: number | null
  currentChapter: number | null
  totalChapters: number | null
  updatedAt: string
}

export interface AnimeProgress {
  id: string
  itemId: string
  currentEpisode: number
  updatedAt: string
}

export interface TrackingMark { seasonKey: string; episodeNumber: number }
export interface TrackingActionReceipt {
  id: string
  actionId: string
  type: string
  revision: number
  recordedAt: string
  occurredAt: string | null
  payload: Record<string, unknown>
  reversesActionId: string | null
}
export interface EpisodicTrackingProjection {
  tracked: boolean
  category: 'series' | 'anime'
  revision: number
  activeRun: { id: string; sequence: number; startedAt: string; activeSeasonKey: string } | null
  runs: Array<{ id: string; sequence: number; startedAt: string; endedAt: string | null; active: boolean }>
  marks: TrackingMark[]
  watchedCount: number
  frontier: number
  legacyPosition: { season: number | null; episode: number | null } | null
  completionCount: number | null
  explicitCompletionCount: number
  actions: TrackingActionReceipt[]
}

// ─── Resolver types ──────────────────────────────────────────────────────────

/** Open shape — provider-specific fields attached as needed */
export interface ResolverDetails {
  [key: string]: unknown
}

/** Result from a provider search */
export interface ResolverResult {
  source: string
  externalId: string
  canonicalUrl: string | null
  title: string
  author?: string | null
  year: number | null
  coverImage: string | null
  subtitle: string | null
  details: ResolverDetails | null
  category?: string
}

// ─── External ID ────────────────────────────────────────────────────────────

export interface ExternalId {
  id: string
  itemId: string
  source: string
  externalId: string
  canonicalUrl: string | null
}

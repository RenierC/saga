import { z } from 'zod'

// Details a user can edit on a detail page (Edit details). Rewritten with the schema in milestone 4 step 2.
export const MovieDetailsSchema = z.object({
  runtime: z.number().int().positive().nullable().optional(),
  director: z.string().nullable().optional(),
  year: z.number().int().min(1800).max(2100).nullable().optional(),
  plot: z.string().nullable().optional(),
  genres: z.array(z.string()).optional(),
  imdbRating: z.number().min(0).max(10).optional(),
})

export const BookDetailsSchema = z.object({
  author: z.string().optional(),
  isbn: z.string().optional(),
  totalPages: z.number().int().positive().optional(),
  publisher: z.string().optional(),
  publishedYear: z.number().int().min(1000).max(2100).optional(),
  edition: z.string().optional(),
  language: z.string().optional(),
  description: z.string().optional(),
  genres: z.array(z.string()).optional(),
})

export const SeriesDetailsSchema = z.object({
  totalSeasons: z.number().int().positive().optional(),
  totalEpisodes: z.number().int().positive().optional(),
  network: z.string().optional(),
  showStatus: z.string().optional(),
  officialSite: z.string().url().optional(),
  tvmazeRating: z.number().min(0).max(10).optional(),
  description: z.string().optional(),
  genres: z.array(z.string()).optional(),
})

export const AnimeDetailsSchema = z.object({
  studio: z.string().nullable().optional(),
  animeType: z.string().nullable().optional(),
  totalEpisodes: z.number().int().positive().nullable().optional(),
  sourceMaterial: z.string().nullable().optional(),
  airingStatus: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  genres: z.array(z.string()).optional(),
})

export const GameDetailsSchema = z.object({
  description: z.string().max(10_000).nullable().optional(),
  genres: z.array(z.string()).optional(),
  platform: z.string().optional(),
  completionStatus: z.string().optional(),
  achievementsUrl: z.string().optional(),
}).strict()

export type GameDetails = {
  description?: string | null
  genres?: string[]
  platform?: string
  playtime?: number | null
  playedOn?: string | null
}

/** Read-only tracking values joined onto gallery rows. */
export type GalleryProgress =
  | { category: 'anime'; currentEpisode: number; totalEpisodes: number | null }
  | { category: 'series'; currentSeason: number; currentEpisode: number }
  | { category: 'books'; currentPage: number | null; totalPages: number | null; currentChapter: number | null; totalChapters: number | null }

/** What the Add palette submits for one new item. */
export type CreateItemRequest = {
  category: 'movies' | 'books' | 'series' | 'anime' | 'games'
  title: string
  status?: 'watchlist' | 'in_progress' | 'completed' | 'dropped' | 'paused'
  notes?: string
  year?: number | null
  coverImage?: string | null
  providerIdentity?: { source: string; externalId: string; canonicalUrl?: string }
}

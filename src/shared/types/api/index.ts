/**
 * API types — Zod schemas and HTTP request/response shapes.
 * These types handle validation and serialization for the HTTP layer.
 *
 * Validation helpers live at the bottom.
 */

import { z } from 'zod'
export { CategoryEnum, StatusEnum, ExternalSourceEnum } from '../domain/enums'
import { CategoryEnum, StatusEnum, ExternalSourceEnum } from '../domain/enums'
import type { Category, Status } from '../domain'

// ─── Item schemas ─────────────────────────────────────────────────────────────

export const CoverImageSchema = z.string().refine((value) => {
  if (/^\/demo-covers\/[a-z0-9]+(?:-[a-z0-9]+)*\.svg$/.test(value)) return true
  return z.string().url().safeParse(value).success
}, 'Cover must be an absolute URL or a bundled demo cover').refine((value) => {
  try {
    const url = new URL(value)
    return !/^\/api\/(?:libraries\/(?:demo|personal)\/)?items\/[^/]+\/cover$/.test(url.pathname)
  } catch { return true }
}, 'Server-owned local cover references cannot be submitted')

export const LocalCoverInputSchema = z.object({
  mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp']),
  dataBase64: z.string().min(1).max(2_796_204),
})

export const CreateItemSchema = z.object({
  category: CategoryEnum,
  title: z.string().min(1).refine(value => value.trim().length > 0, 'Title must contain a non-whitespace character'),
  status: StatusEnum.optional().default('watchlist'),
  notes: z.string().optional().default(''),
  rating: z.number().int().min(0).max(10).optional(),
  tags: z.array(z.string()).optional().default([]),
  coverImage: CoverImageSchema.optional().nullable(),
  localCover: LocalCoverInputSchema.nullable().optional(),
  year: z.number().int().min(1800).max(2100).optional().nullable(),
  providerIdentity: z.object({
    source: ExternalSourceEnum,
    externalId: z.string().min(1),
    canonicalUrl: z.string().url().optional().nullable(),
  }).optional(),
}).superRefine((value, context) => {
  if (value.localCover !== undefined && Object.prototype.hasOwnProperty.call(value, 'coverImage')) {
    context.addIssue({ code: 'custom', path: ['localCover'], message: 'Choose either a remote cover URL or local cover bytes' })
  }
  const identity = value.providerIdentity
  if (!identity) return
  const expectedSource = {
    movies: ['omdb', 'cinemeta'], books: 'openlibrary', series: 'tvmaze', anime: ['anilist', 'kitsu'], games: ['rawg', 'steam'],
  }[value.category]
  if (!(Array.isArray(expectedSource) ? expectedSource.includes(identity.source) : identity.source === expectedSource)) {
    context.addIssue({ code: 'custom', path: ['providerIdentity', 'source'], message: 'Provider identity does not match item category' })
  }
  if (identity.source === 'kitsu') {
    if (value.category !== 'anime' || !/^\d+$/.test(identity.externalId)) {
      context.addIssue({ code: 'custom', path: ['providerIdentity'], message: 'Kitsu identity must be an anime numeric ID' })
    } else if (identity.canonicalUrl != null && identity.canonicalUrl !== `https://kitsu.io/anime/${identity.externalId}`) {
      context.addIssue({ code: 'custom', path: ['providerIdentity', 'canonicalUrl'], message: 'Kitsu canonical URL must match the selected ID' })
    }
  }
  if (identity.source === 'steam') {
    if (value.category !== 'games' || !/^[1-9][0-9]{0,9}$/.test(identity.externalId)) {
      context.addIssue({ code: 'custom', path: ['providerIdentity'], message: 'Steam identity must be a game app ID' })
    } else if (identity.canonicalUrl != null && identity.canonicalUrl !== `https://store.steampowered.com/app/${identity.externalId}`) {
      context.addIssue({ code: 'custom', path: ['providerIdentity', 'canonicalUrl'], message: 'Steam canonical URL must match the selected app ID' })
    }
  }
})

export const UpdateItemSchema = z.object({
  title: z.string().min(1).max(500).optional(),
  status: StatusEnum.optional(),
  notes: z.string().optional(),
  rating: z.number().int().min(0).max(10).nullable().optional(),
  tags: z.array(z.string()).optional(),
  coverImage: CoverImageSchema.optional().nullable(),
  localCover: LocalCoverInputSchema.nullable().optional(),
  year: z.number().int().min(1800).max(2100).nullable().optional(),
  consumptionCount: z.number().int().min(0).optional(),
  revisit: z.boolean().nullable().optional(), // tri-state: true=Yes, false=No, null=Unknown
}).superRefine((value, context) => {
  if (value.localCover !== undefined && Object.prototype.hasOwnProperty.call(value, 'coverImage')) {
    context.addIssue({ code: 'custom', path: ['localCover'], message: 'Choose either a remote cover URL or local cover bytes' })
  }
})

/** Query accepted by the item collection endpoint. */
export const ItemListQuerySchema = z.object({
  category: CategoryEnum.optional(),
  status: StatusEnum.optional(),
})

/** Route parameter accepted by item detail and update endpoints. */
export const ItemIdParamSchema = z.object({
  id: z.string().min(1).regex(/\S/),
})

// ─── Category detail schemas ──────────────────────────────────────────────────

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

export const GameTrackingInputSchema = z.object({
  playtime: z.number().finite().min(0).nullable().optional(),
  playedOn: z.string().trim().min(1).max(120).nullable().optional(),
}).strict().refine(value => Object.keys(value).length > 0, 'At least one personal tracking field is required')

// ─── Progress input schemas ───────────────────────────────────────────────────

export const SeriesProgressInputSchema = z.object({
  season: z.number().int().min(1).optional().default(1),
  episode: z.number().int().min(1).optional().default(1),
})

export const BookProgressInputSchema = z.object({
  currentPage: z.number().int().min(0).optional(),
  totalPages: z.number().int().positive().nullable().optional(),
  currentChapter: z.number().int().min(0).nullable().optional(),
  totalChapters: z.number().int().positive().nullable().optional(),
})

export const AnimeProgressInputSchema = z.object({
  episode: z.number().int().min(1).optional().default(1),
})

const TrackingActionIdSchema = z.string().trim().min(1).max(160)
const TrackingRevisionSchema = z.number().int().safe().min(0)
const SeasonSchema = z.number().int().safe().min(1).max(1000)
const EpisodeSchema = z.number().int().safe().min(1).max(10_000)
const TrackingCommandFields = {
  actionId: TrackingActionIdSchema,
  expectedRevision: TrackingRevisionSchema,
  occurredAt: z.string().datetime().nullable().optional(),
}

export const TrackingCommandSchema = z.discriminatedUnion('type', [
  z.object({ ...TrackingCommandFields, type: z.literal('start_tracking') }).strict(),
  z.object({ ...TrackingCommandFields, type: z.literal('mark_only'), season: SeasonSchema, episode: EpisodeSchema }).strict(),
  z.object({ ...TrackingCommandFields, type: z.literal('mark_next') }).strict(),
  z.object({ ...TrackingCommandFields, type: z.literal('mark_through'), season: SeasonSchema, episode: EpisodeSchema }).strict(),
  z.object({ ...TrackingCommandFields, type: z.literal('unmark'), season: SeasonSchema, episode: EpisodeSchema }).strict(),
  z.object({ ...TrackingCommandFields, type: z.literal('activate_season'), season: SeasonSchema }).strict(),
  z.object({ ...TrackingCommandFields, type: z.literal('start_new_run') }).strict(),
  z.object({ ...TrackingCommandFields, type: z.literal('log_completion') }).strict(),
  z.object({ ...TrackingCommandFields, type: z.literal('undo'), targetActionId: TrackingActionIdSchema }).strict(),
])

export const ExternalIdInputSchema = z.object({
  source: ExternalSourceEnum,
  externalId: z.string().min(1),
  canonicalUrl: z.string().url().optional().nullable(),
}).superRefine((value, context) => {
  if (value.source === 'kitsu') {
    if (!/^\d+$/.test(value.externalId)) context.addIssue({ code: 'custom', path: ['externalId'], message: 'Kitsu external ID must be numeric' })
    else if (value.canonicalUrl != null && value.canonicalUrl !== `https://kitsu.io/anime/${value.externalId}`) context.addIssue({ code: 'custom', path: ['canonicalUrl'], message: 'Kitsu canonical URL must match the selected ID' })
  }
  if (value.source !== 'steam') return
  if (!/^[1-9][0-9]{0,9}$/.test(value.externalId)) {
    context.addIssue({ code: 'custom', path: ['externalId'], message: 'Steam external ID must be a decimal app ID' })
  } else if (value.canonicalUrl != null && value.canonicalUrl !== `https://store.steampowered.com/app/${value.externalId}`) {
    context.addIssue({ code: 'custom', path: ['canonicalUrl'], message: 'Steam canonical URL must match the app ID' })
  }
})

// ─── Search query schema ──────────────────────────────────────────────────────

export const SearchQuerySchema = z.object({
  q: z.string().optional().default(''),
  category: CategoryEnum.optional(),
  categories: z.string().optional().transform(value => {
    const normalized = value?.split(',').map(category => category.trim()).filter(Boolean)
    return normalized?.length ? [...new Set(normalized)] : undefined
  }).pipe(z.array(CategoryEnum).optional()),
})

// ─── Resolve query schema ──────────────────────────────────────────────────────

export const ResolveQuerySchema = z.object({
  q: z.string().optional().default(''),
  category: CategoryEnum.optional(),
})

// ─── Derived types ─────────────────────────────────────────────────────────────

export type CreateItemInput = z.infer<typeof CreateItemSchema>
export type CreateItemRequest = z.input<typeof CreateItemSchema>
export type UpdateItemInput = z.infer<typeof UpdateItemSchema>
export type UpdateItemRequest = z.input<typeof UpdateItemSchema>
export type ItemListQuery = z.infer<typeof ItemListQuerySchema>
export type ItemIdParam = z.infer<typeof ItemIdParamSchema>
export type MovieDetailsInput = z.infer<typeof MovieDetailsSchema>
export type BookDetailsInput = z.infer<typeof BookDetailsSchema>
export type SeriesDetailsInput = z.infer<typeof SeriesDetailsSchema>
export type AnimeDetailsInput = z.infer<typeof AnimeDetailsSchema>
export type GameDetailsInput = z.infer<typeof GameDetailsSchema>
export type SearchQueryInput = z.infer<typeof SearchQuerySchema>
export type ResolveQueryInput = z.infer<typeof ResolveQuerySchema>

// ─── API response types ───────────────────────────────────────────────────────

export interface ItemResponse {
  item: import('../domain').Item
}

export interface ItemsListResponse {
  items: import('../domain').Item[]
}



export interface SearchResult {
  id: string
  title: string
  category: Category
  coverImage: string | null
  rating: number | null
  status: Status
  year: number | null
  snippet: string | null
}

export interface SearchResponse {
  items: SearchResult[]
}

export interface ResolveResult {
  source: string
  externalId: string
  canonicalUrl: string | null
  title: string
  year: number | null
  coverImage: string | null
  subtitle: string | null
  details: Record<string, unknown> | null
}

export interface ResolveProviderOutcome {
  category: Category
  status: 'success' | 'unavailable'
  message?: string
}

export interface ResolveResponse {
  results: ResolveResult[]
  outcomes: ResolveProviderOutcome[]
}

// ─── Validation helpers ──────────────────────────────────────────────────────

export function formatZodIssues(issues: z.ZodIssue[]): string {
  return issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; ')
}

export function validateCreateItem(data: unknown): CreateItemInput | { error: true; issues: z.ZodIssue[] } {
  const result = CreateItemSchema.safeParse(data)
  if (!result.success) return { error: true, issues: result.error.issues }
  return result.data
}

export function validateUpdateItem(data: unknown): UpdateItemInput | { error: true; issues: z.ZodIssue[] } {
  const result = UpdateItemSchema.safeParse(data)
  if (!result.success) return { error: true, issues: result.error.issues }
  return result.data
}



export function validateSeriesProgress(data: unknown) {
  return SeriesProgressInputSchema.safeParse(data)
}

export function validateBookProgress(data: unknown) {
  return BookProgressInputSchema.safeParse(data)
}

export function validateAnimeProgress(data: unknown) {
  return AnimeProgressInputSchema.safeParse(data)
}

export function validateExternalId(data: unknown) {
  return ExternalIdInputSchema.safeParse(data)
}

// ─── Activity log types ──────────────────────────────────────────────────────

export const ActivityEventTypeEnum = z.enum([
  // Queue lifecycle
  'added_to_queue',
  'removed_from_queue',
  // Consumption lifecycle
  'started',
  'progressed',
  'completed',
  'dropped',
  'paused',
  'resumed',
  // Re-engagement (all categories)
  'rewatched',
  'reread',
  'replayed',
  // Ratings and notes
  'rated',
  'rating_cleared',
  'note_added',
  'note_edited',
  'note_deleted',
  // Metadata
  'tag_added',
  'tag_removed',
  'cover_changed',
  'revisit_toggled',
  // Generic canonical event
  'status_changed',
  // Games-specific
  'session_logged',
  'playtime_adjusted',
  'achievement_unlocked',
  'platform_changed',
])
export type ActivityEventType = z.infer<typeof ActivityEventTypeEnum>

export const ActivitySourceEnum = z.enum(['direct', 'anilist', 'trakt', 'plex', 'manual'])
export type ActivitySource = z.infer<typeof ActivitySourceEnum>

export type ProgressPayload = {
  category: 'anime'; episode: number; total: number | null; totalKnown: boolean
} | {
  category: 'books'; currentPage: number; totalPages: number | null; pagesRead: number
} | {
  /** Legacy chapter-shaped events remain readable during the page-first UI. */
  category: 'books'; chapter: number; total: number | null; totalKnown: boolean; pagesRead: number
} | {
  category: 'series'; season: number; episode: number; total: number | null
} | {
  category: 'games'; playtimeHours: number
} | {
  category: 'movies'; runtimeMinutes: number | null
}

export type TrackingProgressPayload = {
  category: 'series' | 'anime'
  trackingAction: z.infer<typeof TrackingCommandSchema>['type']
  actionId: string
  payload: Record<string, unknown>
  occurredAt: string | null
  reversesActionId: string | null
}

export type AddedToQueuePayload = { title: string; category: import('../domain').Category }
export type RemovedFromQueuePayload = { title: string; category: import('../domain').Category; reason?: 'deleted' | 'merged' }
export type StartedPayload = { fromStatus: import('../domain').Status | null; category: import('../domain').Category }
export type CompletedPayload = { category: import('../domain').Category; rating: number | null; rewatchNumber: number | null }
export type DroppedPayload = { category: import('../domain').Category; rating: number | null }
export type PausedPayload = { category: import('../domain').Category }
export type ResumedPayload = { category: import('../domain').Category }
export type RewatchedPayload = { episodeReached: number | null; rewatchNumber: number }
export type RereadPayload = { chapterReached: number | null; rereadNumber: number }
export type ReplayedPayload = { playtimeHours: number; replayNumber: number }
export type RatedPayload = { rating: number; prevRating: number | null; isFirst: boolean }
export type RatingClearedPayload = { prevRating: number | null }
export type NoteAddedPayload = { contentLength: number }
export type NoteEditedPayload = { contentLength: number; prevLength: number }
export type NoteDeletedPayload = { prevLength: number }
export type TagPayload = { tag: string }
export type CoverChangedPayload = { coverUrl: string | null; prevUrl: string | null }
export type RevisitToggledPayload = { revisit: boolean; prevRevisit: boolean | null }
export type StatusChangedPayload = { from: import('../domain').Status; to: import('../domain').Status; category: import('../domain').Category }

// Games-specific
export type SessionLoggedPayload = { playtimeHours: number; sessionMinutes?: number }
export type PlaytimeAdjustedPayload = { newTotalHours: number; prevTotalHours: number; reason?: string }
export type AchievementUnlockedPayload = { achievementName: string; achievementId?: string }
export type PlatformChangedPayload = { from: string; to: string }

export type ActivityPayload =
  | AddedToQueuePayload
  | RemovedFromQueuePayload
  | StartedPayload
  | ProgressPayload
  | TrackingProgressPayload
  | CompletedPayload
  | DroppedPayload
  | PausedPayload
  | ResumedPayload
  | RewatchedPayload
  | RereadPayload
  | ReplayedPayload
  | RatedPayload
  | RatingClearedPayload
  | NoteAddedPayload
  | NoteEditedPayload
  | NoteDeletedPayload
  | TagPayload
  | CoverChangedPayload
  | RevisitToggledPayload
  | StatusChangedPayload
  | SessionLoggedPayload
  | PlaytimeAdjustedPayload
  | AchievementUnlockedPayload
  | PlatformChangedPayload

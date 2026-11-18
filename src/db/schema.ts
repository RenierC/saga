import { sqliteTable, text, integer, real, blob, uniqueIndex, index, check } from 'drizzle-orm/sqlite-core'
import { sql } from 'drizzle-orm'

// ─── Shared base table ──────────────────────────────────────────────────────

export const items = sqliteTable('items', {
  id: text('id').primaryKey(),            // nanoid
  category: text('category', {
    enum: ['movies', 'books', 'series', 'anime', 'food', 'games']
  }).notNull(),
  title: text('title').notNull(),
  normalizedTitle: text('normalized_title').notNull(), // lowercased, trimmed
  status: text('status', {
    enum: ['watchlist', 'in_progress', 'completed', 'dropped', 'paused']
  }).notNull().default('watchlist'),
  notes: text('notes').default(''),
  rating: integer('rating').default(sql`null`), // 0–10
  consumptionCount: integer('consumption_count').default(0), // total watches, reads, or plays, including the first
  revisit: integer('revisit').default(0),   // boolean — would revisit this title?
  tags: text('tags').default('[]'),        // JSON array as text
  coverImage: text('cover_image').default(sql`null`),
  year: integer('year').default(sql`null`),   // release year — displayed in cards/grid
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
})

// ─── Category-specific details ───────────────────────────────────────────────

export const movieDetails = sqliteTable('movie_details', {
  id: text('id').primaryKey(),
  itemId: text('item_id').notNull().references(() => items.id, { onDelete: 'cascade' }),
  runtime: integer('runtime').default(sql`null`),   // minutes
  director: text('director').default(sql`null`),
  year: integer('year').default(sql`null`),
  plot: text('plot').default(sql`null`),
  genres: text('genres').default('[]'),        // JSON array
  genresChecked: integer('genres_checked', { mode: 'boolean' }).notNull().default(false),
  imdbRating: real('imdb_rating').default(sql`null`), // public IMDb score (0-10)
})

export const bookDetails = sqliteTable('book_details', {
  id: text('id').primaryKey(),
  itemId: text('item_id').notNull().references(() => items.id, { onDelete: 'cascade' }),
  author: text('author').default(sql`null`),
  description: text('description').default(sql`null`),
  isbn: text('isbn').default(sql`null`),
  totalPages: integer('total_pages').default(sql`null`),
  currentPage: integer('current_page').default(0),
  publisher: text('publisher').default(sql`null`),
  publishedYear: integer('published_year').default(sql`null`),
  genres: text('genres').default('[]'),        // JSON array
})

export const seriesDetails = sqliteTable('series_details', {
  id: text('id').primaryKey(),
  itemId: text('item_id').notNull().references(() => items.id, { onDelete: 'cascade' }),
  description: text('description').default(sql`null`),
  totalSeasons: integer('total_seasons').default(sql`null`),
  totalEpisodes: integer('total_episodes').default(sql`null`),
  network: text('network').default(sql`null`),
  showStatus: text('show_status').default(sql`null`), // ongoing | ended | returning
  officialSite: text('official_site').default(sql`null`),
  tvmazeRating: real('tvmaze_rating').default(sql`null`), // public TVMaze score (0-10)
  genres: text('genres').default('[]'),        // JSON array
  genresChecked: integer('genres_checked', { mode: 'boolean' }).notNull().default(false),
})

export const animeDetails = sqliteTable('anime_details', {
  id: text('id').primaryKey(),
  itemId: text('item_id').notNull().references(() => items.id, { onDelete: 'cascade' }),
  description: text('description').default(sql`null`),
  studio: text('studio').default(sql`null`),
  animeType: text('anime_type').default(sql`null`),  // tv | movie | ova | etc.
  totalEpisodes: integer('total_episodes').default(sql`null`),
  sourceMaterial: text('source_material').default(sql`null`), // manga | light_novel | etc.
  airingStatus: text('airing_status').default(sql`null`), // airing | finished | upcoming
  anilistListId: text('anilist_list_id').default(sql`null`),
  animeMetadataChecked: integer('anime_metadata_checked', { mode: 'boolean' }).notNull().default(false),
  genres: text('genres').default('[]'),        // JSON array
})

export const foodDetails = sqliteTable('food_details', {
  id: text('id').primaryKey(),
  itemId: text('item_id').notNull().references(() => items.id, { onDelete: 'cascade' }),
  restaurantName: text('restaurant_name').notNull(),
  dishName: text('dish_name').default(sql`null`),
  photos: text('photos').default('[]'),        // JSON array of image URLs
  cost: real('cost').default(sql`null`),       // optional cost
  url: text('url').default(sql`null`),         // UberEats/pedidosYa/etc link
})

export const gameDetails = sqliteTable('game_details', {
  id: text('id').primaryKey(),
  itemId: text('item_id').notNull().references(() => items.id, { onDelete: 'cascade' }),
  description: text('description').default(sql`null`),
  genres: text('genres').default('[]'),        // JSON array
  genresChecked: integer('genres_checked', { mode: 'boolean' }).notNull().default(false),
  descriptionChecked: integer('description_checked', { mode: 'boolean' }).notNull().default(false),
  steamPortraitChecked: integer('steam_portrait_checked', { mode: 'boolean' }).notNull().default(false),
  platform: text('platform').default(sql`null`),  // provider/platform availability
  playtime: real('playtime').default(sql`null`),  // personal total hours; NULL means unknown
  playedOn: text('played_on').default(sql`null`), // personal hardware/context
  completionStatus: text('completion_status').default(sql`null`), // not_started | in_progress | completed | dropped | paused
  achievementsUrl: text('achievements_url').default(sql`null`),
})


// ─── Progress tables ─────────────────────────────────────────────────────────

export const bookProgress = sqliteTable('book_progress', {
  id: text('id').primaryKey(),
  itemId: text('item_id').notNull().references(() => items.id, { onDelete: 'cascade' }),
  currentPage: integer('current_page').notNull().default(0),
  totalPages: integer('total_pages').default(sql`null`),
  currentChapter: integer('current_chapter').default(sql`null`),
  totalChapters: integer('total_chapters').default(sql`null`),
  startedAt: text('started_at').default(sql`null`),
  finishedAt: text('finished_at').default(sql`null`),
})

export const seriesProgress = sqliteTable('series_progress', {
  id: text('id').primaryKey(),
  itemId: text('item_id').notNull().references(() => items.id, { onDelete: 'cascade' }),
  season: integer('season').notNull().default(1),
  episode: integer('episode').notNull().default(1),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
})

export const animeProgress = sqliteTable('anime_progress', {
  id: text('id').primaryKey(),
  itemId: text('item_id').notNull().references(() => items.id, { onDelete: 'cascade' }),
  episode: integer('episode').notNull().default(1),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
  anilistSyncedAt: text('anilist_synced_at').default(sql`null`),
})

export const trackingRuns = sqliteTable('tracking_runs', {
  id: text('id').primaryKey(),
  itemId: text('item_id').notNull().references(() => items.id, { onDelete: 'cascade' }),
  sequence: integer('sequence').notNull(),
  startedAt: text('started_at').notNull(),
  activeSeasonKey: text('active_season_key').notNull(),
  endedAt: text('ended_at').default(sql`null`),
}, table => [uniqueIndex('idx_tracking_runs_item_sequence').on(table.itemId, table.sequence)])

export const trackingState = sqliteTable('tracking_state', {
  itemId: text('item_id').primaryKey().references(() => items.id, { onDelete: 'cascade' }),
  activeRunId: text('active_run_id').notNull().references(() => trackingRuns.id),
  revision: integer('revision').notNull().default(0),
  legacySeason: integer('legacy_season').default(sql`null`),
  legacyEpisode: integer('legacy_episode').default(sql`null`),
  completionBaseline: integer('completion_baseline').default(sql`null`),
})

export const episodeMarks = sqliteTable('episode_marks', {
  runId: text('run_id').notNull().references(() => trackingRuns.id, { onDelete: 'cascade' }),
  seasonKey: text('season_key').notNull(),
  episodeNumber: integer('episode_number').notNull(),
}, table => [
  uniqueIndex('idx_episode_marks_identity').on(table.runId, table.seasonKey, table.episodeNumber),
  check('episode_marks_episode_number_positive', sql`${table.episodeNumber} > 0`),
])

export const trackingActions = sqliteTable('tracking_actions', {
  id: text('id').primaryKey(),
  itemId: text('item_id').notNull().references(() => items.id, { onDelete: 'cascade' }),
  runId: text('run_id').notNull().references(() => trackingRuns.id),
  actionId: text('action_id').notNull(),
  fingerprint: text('fingerprint').notNull(),
  type: text('type').notNull(),
  payload: text('payload').notNull(),
  recordedAt: text('recorded_at').notNull(),
  occurredAt: text('occurred_at').default(sql`null`),
  revision: integer('revision').notNull(),
  reversesActionId: text('reverses_action_id').default(sql`null`),
}, table => [uniqueIndex('idx_tracking_actions_identity').on(table.itemId, table.actionId), index('idx_tracking_actions_run_revision').on(table.runId, table.revision)])


// ─── External IDs ─────────────────────────────────────────────────────────────

export const externalIds = sqliteTable('external_ids', {
  id: text('id').primaryKey(),
  itemId: text('item_id').notNull().references(() => items.id, { onDelete: 'cascade' }),
  source: text('source').notNull(),           // imdb | openlibrary | tvmaze | anilist
  externalId: text('external_id').notNull(),
  canonicalUrl: text('canonical_url').default(sql`null`),
})

// No FK: retain the original item ID after deletion so replay cannot recreate it.
export const itemSubmissions = sqliteTable('item_submissions', {
  submissionKey: text('submission_key').primaryKey(),
  payloadFingerprint: text('payload_fingerprint').notNull(),
  itemId: text('item_id').notNull(),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

export const itemCovers = sqliteTable('item_covers', {
  itemId: text('item_id').primaryKey().references(() => items.id, { onDelete: 'cascade' }),
  mimeType: text('mime_type').notNull(),
  digest: text('digest').notNull(),
  bytes: blob('bytes', { mode: 'buffer' }).notNull(),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
})

// ─── User Settings (OAuth tokens, preferences) ────────────────────────────────

export const userSettings = sqliteTable('user_settings', {
  id: text('id').primaryKey(), // always 'me'
  anilistClientId: text('anilist_client_id').default(sql`null`),
  anilistClientSecret: text('anilist_client_secret').default(sql`null`),
  anilistAccessToken: text('anilist_access_token').default(sql`null`),
  anilistTokenExpiresAt: text('anilist_token_expires_at').default(sql`null`), // ISO timestamp
  anilistUserId: text('anilist_user_id').default(sql`null`),
  anilistUserName: text('anilist_user_name').default(sql`null`),
  lastAniListSyncAt: text('last_ani_list_sync_at').default(sql`null`), // ISO timestamp — for delta sync
})

// ─── FTS5 virtual table (managed via raw SQL migration) ─────────────────────

// ─── Activity Log ─────────────────────────────────────────────────────────────

export const activityLog = sqliteTable('activity_log', {
  id: text('id').primaryKey(),           // nanoid
  itemId: text('item_id').notNull().references(() => items.id, { onDelete: 'cascade' }),
  eventType: text('event_type').notNull(),
  eventTime: text('event_time').notNull().default(sql`(datetime('now'))`),
  // JSON payload — event-specific fields (see ActivityPayload in types.ts)
  payload: text('payload').notNull().default('{}'),
  // Provenance
  source: text('source').notNull().default('direct'),  // direct | anilist | trakt | plex | manual
  sourceId: text('source_id'),                          // external event ID if from upstream
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
})

export type ActivityLogEntry = typeof activityLog.$inferSelect
export type NewActivityLogEntry = typeof activityLog.$inferInsert
// Joined shape returned by repository.query() — includes item category for fallback
export type ActivityLogEntryJoined = ActivityLogEntry & { itemCategory?: string | null }

// ─── Type re-exports ──────────────────────────────────────────────────────────

export type Item = typeof items.$inferSelect
export type NewItem = typeof items.$inferInsert
export type MovieDetail = typeof movieDetails.$inferSelect
export type BookDetail = typeof bookDetails.$inferSelect
export type SeriesDetail = typeof seriesDetails.$inferSelect
export type AnimeDetail = typeof animeDetails.$inferSelect
export type FoodDetail = typeof foodDetails.$inferSelect
export type GameDetail = typeof gameDetails.$inferSelect
export type ExternalId = typeof externalIds.$inferSelect
export type BookProgress = typeof bookProgress.$inferSelect
export type SeriesProgress = typeof seriesProgress.$inferSelect
export type AnimeProgress = typeof animeProgress.$inferSelect

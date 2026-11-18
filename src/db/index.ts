import { Database } from 'bun:sqlite'
import { drizzle } from 'drizzle-orm/bun-sqlite'
import * as schema from './schema'
import { existsSync, mkdirSync } from 'fs'
import { dirname, resolve } from 'path'
import { assertSandboxDatabaseSafe } from './sandboxStorageSafety'

// Missing configuration is always the disposable development sandbox. Personal
// runtime validates an explicit path before importing this module.
const DB_PATH = Bun.env.SAGA_DB_PATH ?? resolve(process.cwd(), 'data/saga.dev.db')
const DB_DIR = dirname(DB_PATH)

assertSandboxDatabaseSafe(DB_PATH)
if (!existsSync(DB_DIR)) mkdirSync(DB_DIR, { recursive: true })

const defaultSqlite = new Database(DB_PATH)
defaultSqlite.exec('pragma journal_mode = WAL')
defaultSqlite.exec('pragma foreign_keys = ON')

export const db = drizzle(defaultSqlite, { schema })

// Drizzle query result shapes (bun-sqlite driver):
//   .get()  → T | undefined          (single row, or undefined if not found)
//   .all()  → T[]                    (array of all rows matching the query)
//   .run()  → { changes: number }    (write operations: insert/update/delete)
//
// Common mistake: using .get() where you expect multiple rows, then trying
// to iterate the result. .get() returns a single object, not an array.
// If you need an array, use .all().

const BASE_SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS items (
    id TEXT PRIMARY KEY,
    category TEXT NOT NULL CHECK(category IN ('movies', 'books', 'series', 'anime', 'food', 'games')),
    title TEXT NOT NULL,
    normalized_title TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'watchlist' CHECK(status IN ('watchlist', 'in_progress', 'completed', 'dropped', 'paused')),
    notes TEXT DEFAULT '',
    rating INTEGER DEFAULT NULL,
    consumption_count INTEGER DEFAULT 0,
    revisit INTEGER DEFAULT 0,
    tags TEXT DEFAULT '[]',
    cover_image TEXT DEFAULT NULL,
    year INTEGER DEFAULT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS movie_details (
    id TEXT PRIMARY KEY,
    item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    runtime INTEGER DEFAULT NULL,
    director TEXT DEFAULT NULL,
    year INTEGER DEFAULT NULL,
    plot TEXT DEFAULT NULL,
    genres TEXT DEFAULT '[]',
    genres_checked INTEGER NOT NULL DEFAULT 0,
    imdb_rating REAL DEFAULT NULL
  );

  CREATE TABLE IF NOT EXISTS book_details (
    id TEXT PRIMARY KEY,
    item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    author TEXT DEFAULT NULL,
    description TEXT DEFAULT NULL,
    isbn TEXT DEFAULT NULL,
    total_pages INTEGER DEFAULT NULL,
    current_page INTEGER DEFAULT 0,
    publisher TEXT DEFAULT NULL,
    published_year INTEGER DEFAULT NULL,
    genres TEXT DEFAULT '[]'
  );

  CREATE TABLE IF NOT EXISTS series_details (
    id TEXT PRIMARY KEY,
    item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    description TEXT DEFAULT NULL,
    total_seasons INTEGER DEFAULT NULL,
    total_episodes INTEGER DEFAULT NULL,
    network TEXT DEFAULT NULL,
    show_status TEXT DEFAULT NULL,
    official_site TEXT DEFAULT NULL,
    tvmaze_rating REAL DEFAULT NULL,
    genres TEXT DEFAULT '[]',
    genres_checked INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS anime_details (
    id TEXT PRIMARY KEY,
    item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    description TEXT DEFAULT NULL,
    studio TEXT DEFAULT NULL,
    anime_type TEXT DEFAULT NULL,
    total_episodes INTEGER DEFAULT NULL,
    source_material TEXT DEFAULT NULL,
    airing_status TEXT DEFAULT NULL,
    anilist_list_id TEXT DEFAULT NULL,
    anime_metadata_checked INTEGER NOT NULL DEFAULT 0,
    genres TEXT DEFAULT '[]'
  );

  CREATE TABLE IF NOT EXISTS food_details (
    id TEXT PRIMARY KEY,
    item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    restaurant_name TEXT NOT NULL,
    dish_name TEXT DEFAULT NULL,
    photos TEXT DEFAULT '[]',
    cost REAL DEFAULT NULL,
    url TEXT DEFAULT NULL
  );

  CREATE TABLE IF NOT EXISTS book_progress (
    id TEXT PRIMARY KEY,
    item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    current_page INTEGER NOT NULL DEFAULT 0,
    total_pages INTEGER DEFAULT NULL,
    current_chapter INTEGER DEFAULT NULL,
    total_chapters INTEGER DEFAULT NULL,
    started_at TEXT DEFAULT NULL,
    finished_at TEXT DEFAULT NULL
  );

  CREATE TABLE IF NOT EXISTS series_progress (
    id TEXT PRIMARY KEY,
    item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    season INTEGER NOT NULL DEFAULT 1,
    episode INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS anime_progress (
    id TEXT PRIMARY KEY,
    item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    episode INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    anilist_synced_at TEXT DEFAULT NULL
  );

  CREATE TABLE IF NOT EXISTS tracking_runs (
    id TEXT PRIMARY KEY,
    item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    sequence INTEGER NOT NULL,
    started_at TEXT NOT NULL,
    active_season_key TEXT NOT NULL,
    ended_at TEXT DEFAULT NULL,
    UNIQUE(item_id, sequence)
  );
  CREATE TABLE IF NOT EXISTS tracking_state (
    item_id TEXT PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
    active_run_id TEXT NOT NULL REFERENCES tracking_runs(id),
    revision INTEGER NOT NULL DEFAULT 0,
    legacy_season INTEGER DEFAULT NULL,
    legacy_episode INTEGER DEFAULT NULL,
    completion_baseline INTEGER DEFAULT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_tracking_runs_item_sequence ON tracking_runs(item_id, sequence);
  CREATE TABLE IF NOT EXISTS episode_marks (
    run_id TEXT NOT NULL REFERENCES tracking_runs(id) ON DELETE CASCADE,
    season_key TEXT NOT NULL,
    episode_number INTEGER NOT NULL CHECK(episode_number > 0),
    UNIQUE(run_id, season_key, episode_number)
  );
  CREATE TABLE IF NOT EXISTS tracking_actions (
    id TEXT PRIMARY KEY,
    item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    run_id TEXT NOT NULL REFERENCES tracking_runs(id),
    action_id TEXT NOT NULL,
    fingerprint TEXT NOT NULL,
    type TEXT NOT NULL,
    payload TEXT NOT NULL,
    recorded_at TEXT NOT NULL,
    occurred_at TEXT DEFAULT NULL,
    revision INTEGER NOT NULL,
    reverses_action_id TEXT DEFAULT NULL,
    UNIQUE(item_id, action_id)
  );
  CREATE INDEX IF NOT EXISTS idx_tracking_actions_run_revision ON tracking_actions(run_id, revision);

  CREATE TABLE IF NOT EXISTS external_ids (
    id TEXT PRIMARY KEY,
    item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    source TEXT NOT NULL,
    external_id TEXT NOT NULL,
    canonical_url TEXT DEFAULT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_items_category ON items(category);
  CREATE INDEX IF NOT EXISTS idx_items_status ON items(status);
  CREATE INDEX IF NOT EXISTS idx_items_title ON items(normalized_title);
  CREATE INDEX IF NOT EXISTS idx_external_ids_item ON external_ids(item_id);
  CREATE INDEX IF NOT EXISTS idx_external_ids_source ON external_ids(source);

  CREATE TABLE IF NOT EXISTS item_submissions (
    submission_key TEXT PRIMARY KEY,
    payload_fingerprint TEXT NOT NULL,
    item_id TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS item_covers (
    item_id TEXT PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
    mime_type TEXT NOT NULL CHECK(mime_type IN ('image/png', 'image/jpeg', 'image/webp')),
    digest TEXT NOT NULL,
    bytes BLOB NOT NULL CHECK(length(bytes) BETWEEN 1 AND 2097152),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS game_details (
    id TEXT PRIMARY KEY,
    item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    description TEXT DEFAULT NULL,
    genres TEXT DEFAULT '[]',
    genres_checked INTEGER NOT NULL DEFAULT 0,
    description_checked INTEGER NOT NULL DEFAULT 0,
    steam_portrait_checked INTEGER NOT NULL DEFAULT 0,
    platform TEXT DEFAULT NULL,
    playtime REAL DEFAULT NULL,
    played_on TEXT DEFAULT NULL,
    completion_status TEXT DEFAULT NULL,
    achievements_url TEXT DEFAULT NULL
  );

  CREATE TABLE IF NOT EXISTS user_settings (
    id TEXT PRIMARY KEY,
    anilist_client_id TEXT DEFAULT NULL,
    anilist_client_secret TEXT DEFAULT NULL,
    anilist_access_token TEXT DEFAULT NULL,
    anilist_token_expires_at TEXT DEFAULT NULL,
    anilist_user_id TEXT DEFAULT NULL,
    anilist_user_name TEXT DEFAULT NULL,
    last_ani_list_sync_at TEXT DEFAULT NULL
  );
`

const FTS_SQL = `
  CREATE VIRTUAL TABLE IF NOT EXISTS items_fts USING fts5(
    id UNINDEXED,
    title,
    normalized_title UNINDEXED,
    notes,
    tags,
    category UNINDEXED,
    content='items',
    content_rowid='rowid'
  );
`

const FTS_TRIGGERS_SQL = `
  CREATE TRIGGER IF NOT EXISTS items_ai AFTER INSERT ON items BEGIN
    INSERT INTO items_fts(rowid, id, title, normalized_title, notes, tags, category)
    VALUES (NEW.rowid, NEW.id, NEW.title, NEW.normalized_title, NEW.notes, NEW.tags, NEW.category);
  END;

  CREATE TRIGGER IF NOT EXISTS items_ad AFTER DELETE ON items BEGIN
    INSERT INTO items_fts(items_fts, rowid, id, title, normalized_title, notes, tags, category)
    VALUES ('delete', OLD.rowid, OLD.id, OLD.title, OLD.normalized_title, OLD.notes, OLD.tags, OLD.category);
  END;

  CREATE TRIGGER IF NOT EXISTS items_au AFTER UPDATE ON items BEGIN
    INSERT INTO items_fts(items_fts, rowid, id, title, normalized_title, notes, tags, category)
    VALUES ('delete', OLD.rowid, OLD.id, OLD.title, OLD.normalized_title, OLD.notes, OLD.tags, OLD.category);
    INSERT INTO items_fts(rowid, id, title, normalized_title, notes, tags, category)
    VALUES (NEW.rowid, NEW.id, NEW.title, NEW.normalized_title, NEW.notes, NEW.tags, NEW.category);
  END;
`

type ItemsRebuildTable = 'items_tmp_cat_migrate' | 'items_tmp_rm_guitar'

function combinedMigrationError(message: string, errors: unknown[]): Error {
  const details = errors.map(error => error instanceof Error ? error.message : String(error)).join('; ')
  return new Error(`${message}: ${details}`)
}

function runAtomicTableMigration(sqlite: Database, name: string, table: 'book_progress' | 'game_details', migrate: () => void): void {
  let inTransaction = false
  try {
    sqlite.exec('BEGIN IMMEDIATE')
    inTransaction = true
    migrate()
    const violations = sqlite.query(`PRAGMA foreign_key_check(${table})`).all()
    if (violations.length) throw new Error(`${name} left foreign-key violations: ${JSON.stringify(violations)}`)
    sqlite.exec('COMMIT')
    inTransaction = false
  } catch (error) {
    if (inTransaction) {
      try { sqlite.exec('ROLLBACK') } catch (rollbackError) {
        throw combinedMigrationError(`${name} failed and rollback also failed`, [error, rollbackError])
      }
    }
    throw error
  }
}

/** Allow unknown-total book progress while retaining every legacy progress field and rowid. */
function migrateBookProgressNullableTotal(sqlite: Database): void {
  const columns = sqlite.query("PRAGMA table_info('book_progress')").all() as Array<{ name: string; notnull: number }>
  const totalPages = columns.find(column => column.name === 'total_pages')
  if (!totalPages || totalPages.notnull === 0) return
  runAtomicTableMigration(sqlite, 'Nullable book page total migration', 'book_progress', () => {
    sqlite.exec(`
      CREATE TABLE book_progress_stage2 (
        id TEXT PRIMARY KEY,
        item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        current_page INTEGER NOT NULL DEFAULT 0,
        total_pages INTEGER DEFAULT NULL,
        current_chapter INTEGER DEFAULT NULL,
        total_chapters INTEGER DEFAULT NULL,
        started_at TEXT DEFAULT NULL,
        finished_at TEXT DEFAULT NULL
      )
    `)
    sqlite.exec(`
      INSERT INTO book_progress_stage2 (rowid, id, item_id, current_page, total_pages, current_chapter, total_chapters, started_at, finished_at)
      SELECT rowid, id, item_id, current_page, total_pages, current_chapter, total_chapters, started_at, finished_at
      FROM book_progress
    `)
    sqlite.exec('DROP TABLE book_progress')
    sqlite.exec('ALTER TABLE book_progress_stage2 RENAME TO book_progress')
  })
}

function ensureGenreColumn(sqlite: Database, table: 'book_details' | 'series_details' | 'anime_details' | 'game_details'): void {
  const columns = sqlite.query(`PRAGMA table_info('${table}')`).all() as Array<{ name: string }>
  if (!columns.some(column => column.name === 'genres')) {
    sqlite.exec(`ALTER TABLE ${table} ADD COLUMN genres TEXT DEFAULT '[]'`)
  }
}

function ensureGenreCheckedColumn(sqlite: Database, table: 'movie_details' | 'series_details' | 'game_details'): void {
  const columns = sqlite.query(`PRAGMA table_info('${table}')`).all() as Array<{ name: string }>
  if (!columns.some(column => column.name === 'genres_checked')) {
    sqlite.exec(`ALTER TABLE ${table} ADD COLUMN genres_checked INTEGER NOT NULL DEFAULT 0`)
  }
}

/** Add personal Played on and decimal/nullable hours without changing provider platform or old values. */
function migrateGamePersonalTracking(sqlite: Database): void {
  const columns = sqlite.query("PRAGMA table_info('game_details')").all() as Array<{ name: string; type: string }>
  const playtime = columns.find(column => column.name === 'playtime')
  const hasPlayedOn = columns.some(column => column.name === 'played_on')
  if (playtime?.type.toUpperCase() === 'REAL' && hasPlayedOn) return
  const playedOnSelect = hasPlayedOn ? 'played_on' : 'NULL'
  runAtomicTableMigration(sqlite, 'Game personal tracking migration', 'game_details', () => {
    sqlite.exec(`
      CREATE TABLE game_details_stage2 (
        id TEXT PRIMARY KEY,
        item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        description TEXT DEFAULT NULL,
        genres TEXT DEFAULT '[]',
        genres_checked INTEGER NOT NULL DEFAULT 0,
        description_checked INTEGER NOT NULL DEFAULT 0,
        steam_portrait_checked INTEGER NOT NULL DEFAULT 0,
        platform TEXT DEFAULT NULL,
        playtime REAL DEFAULT NULL,
        played_on TEXT DEFAULT NULL,
        completion_status TEXT DEFAULT NULL,
        achievements_url TEXT DEFAULT NULL
      )
    `)
    sqlite.exec(`
      INSERT INTO game_details_stage2 (rowid, id, item_id, description, genres, genres_checked, description_checked, steam_portrait_checked, platform, playtime, played_on, completion_status, achievements_url)
      SELECT rowid, id, item_id, description, genres, genres_checked, description_checked, steam_portrait_checked, platform, playtime, ${playedOnSelect}, completion_status, achievements_url
      FROM game_details
    `)
    sqlite.exec('DROP TABLE game_details')
    sqlite.exec('ALTER TABLE game_details_stage2 RENAME TO game_details')
  })
}

/** Replace items without firing ON DELETE cascades or changing external FTS rowids. */
function rebuildItemsTable(sqlite: Database, temporaryTable: ItemsRebuildTable): void {
  const state = sqlite.query('PRAGMA foreign_keys').get() as { foreign_keys: number }
  const foreignKeysWereOn = state.foreign_keys === 1
  let transactionStarted = false
  let failure: unknown

  try {
    if (foreignKeysWereOn) {
      sqlite.exec('PRAGMA foreign_keys = OFF')
      const disabled = sqlite.query('PRAGMA foreign_keys').get() as { foreign_keys: number }
      if (disabled.foreign_keys !== 0) throw new Error('Could not disable foreign keys for items table replacement')
    }

    sqlite.exec('BEGIN IMMEDIATE')
    transactionStarted = true
    sqlite.exec(`
      CREATE TABLE ${temporaryTable} (
        id TEXT PRIMARY KEY,
        category TEXT NOT NULL CHECK(category IN ('movies', 'books', 'series', 'anime', 'food', 'games')),
        title TEXT NOT NULL,
        normalized_title TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'watchlist' CHECK(status IN ('watchlist', 'in_progress', 'completed', 'dropped', 'paused')),
        notes TEXT DEFAULT '',
        rating INTEGER DEFAULT NULL,
        consumption_count INTEGER DEFAULT 0,
        revisit INTEGER DEFAULT 0,
        tags TEXT DEFAULT '[]',
        cover_image TEXT DEFAULT NULL,
        year INTEGER DEFAULT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `)
    sqlite.exec(`
      INSERT INTO ${temporaryTable} (rowid, id, category, title, normalized_title, status, notes, rating, consumption_count, revisit, tags, cover_image, year, created_at, updated_at)
      SELECT rowid, id, category, title, normalized_title, status, notes, rating, consumption_count, revisit, tags, cover_image, year, created_at, updated_at
      FROM items
    `)
    sqlite.exec('DROP TABLE items')
    sqlite.exec(`ALTER TABLE ${temporaryTable} RENAME TO items`)
    // These objects belonged to the dropped source table. Recreate them before
    // commit so an index or trigger failure also rolls back the replacement.
    sqlite.exec(ITEMS_INDEXES_SQL)
    sqlite.exec(FTS_TRIGGERS_SQL)
    sqlite.exec('COMMIT')
    transactionStarted = false
  } catch (error) {
    failure = error
    if (transactionStarted) {
      try {
        sqlite.exec('ROLLBACK')
        transactionStarted = false
      } catch (rollbackError) {
        failure = combinedMigrationError('Items table replacement failed and rollback also failed', [error, rollbackError])
      }
    }
  }

  if (transactionStarted) {
    try { sqlite.exec('ROLLBACK') } catch (rollbackError) {
      failure = failure === undefined
        ? rollbackError
        : combinedMigrationError('Items table replacement failed and rollback also failed', [failure, rollbackError])
    }
  }

  if (foreignKeysWereOn) {
    try {
      sqlite.exec('PRAGMA foreign_keys = ON')
      const restored = sqlite.query('PRAGMA foreign_keys').get() as { foreign_keys: number }
      if (restored.foreign_keys !== 1) throw new Error('Could not restore foreign key enforcement after items table replacement')
    } catch (restoreError) {
      failure = failure === undefined
        ? restoreError
        : combinedMigrationError('Items table replacement failed and foreign key enforcement could not be restored', [failure, restoreError])
    }
  }

  if (failure !== undefined) throw failure
}

const ITEMS_INDEXES_SQL = `
  CREATE INDEX IF NOT EXISTS idx_items_category ON items(category);
  CREATE INDEX IF NOT EXISTS idx_items_status ON items(status);
  CREATE INDEX IF NOT EXISTS idx_items_title ON items(normalized_title);
`

export function initFts(database = defaultSqlite) {
  try {
    database.exec(FTS_SQL)
  } catch (e: any) {
    if (!e.message.includes('already exists')) {
      console.warn('[db] FTS5 warning:', e.message)
    }
  }
}

export function ensureDatabaseReady(database = defaultSqlite) {
  // Keep the historical local name below while allowing tests to provide a
  // temporary SQLite handle instead of opening the default sandbox file.
  const sqlite = database
  sqlite.exec(BASE_SCHEMA_SQL)

  // Forward migration: preserve every legacy value verbatim, including NULL.
  // A database with both names has an ambiguous source of truth; fail visibly.
  const itemColumns = sqlite.query("PRAGMA table_info('items')").all() as Array<{ name: string }>
  const hasLegacyCount = itemColumns.some(column => column.name === 'rewatch_count')
  const hasConsumptionCount = itemColumns.some(column => column.name === 'consumption_count')
  if (hasLegacyCount && hasConsumptionCount) {
    throw new Error('Cannot migrate items count: both rewatch_count and consumption_count exist')
  }
  if (!hasLegacyCount && !hasConsumptionCount) {
    throw new Error('Cannot migrate items count: neither rewatch_count nor consumption_count exists')
  }
  if (hasLegacyCount) {
    sqlite.exec('ALTER TABLE items RENAME COLUMN rewatch_count TO consumption_count')
    console.log('[db] Renamed items.rewatch_count to consumption_count')
  }

  initFts(sqlite)

  try {
    sqlite.exec(`ALTER TABLE movie_details ADD COLUMN imdb_rating REAL DEFAULT NULL`)
    console.log('[db] Added imdb_rating column')
  } catch (e: any) {
    if (!e.message?.includes('duplicate column')) {
      console.warn('[db] imdb_rating column check:', e.message?.slice(0, 80))
    }
  }

  try {
    sqlite.exec(`ALTER TABLE book_details ADD COLUMN description TEXT DEFAULT NULL`)
    console.log('[db] Added book description column')
  } catch (e: any) {
    if (!e.message?.includes('duplicate column')) {
      console.warn('[db] book description column check:', e.message?.slice(0, 80))
    }
  }

  try {
    sqlite.exec(`ALTER TABLE series_details ADD COLUMN description TEXT DEFAULT NULL`)
    console.log('[db] Added series description column')
  } catch (e: any) {
    if (!e.message?.includes('duplicate column')) {
      console.warn('[db] series description column check:', e.message?.slice(0, 80))
    }
  }

  try {
    sqlite.exec(`ALTER TABLE anime_details ADD COLUMN description TEXT DEFAULT NULL`)
    console.log('[db] Added anime description column')
  } catch (e: any) {
    if (!e.message?.includes('duplicate column')) {
      console.warn('[db] anime description column check:', e.message?.slice(0, 80))
    }
  }

  try {
    sqlite.exec(`ALTER TABLE book_progress ADD COLUMN current_chapter INTEGER DEFAULT NULL`)
    console.log('[db] Added current_chapter column')
  } catch (e: any) {
    if (!e.message?.includes('duplicate column')) {
      console.warn('[db] current_chapter column check:', e.message?.slice(0, 80))
    }
  }

  try {
    sqlite.exec(`ALTER TABLE book_progress ADD COLUMN total_chapters INTEGER DEFAULT NULL`)
    console.log('[db] Added total_chapters column')
  } catch (e: any) {
    if (!e.message?.includes('duplicate column')) {
      console.warn('[db] total_chapters column check:', e.message?.slice(0, 80))
    }
  }

  try {
    sqlite.exec(`ALTER TABLE series_details ADD COLUMN tvmaze_rating REAL DEFAULT NULL`)
    console.log('[db] Added tvmaze_rating column')
  } catch (e: any) {
    if (!e.message?.includes('duplicate column')) {
      console.warn('[db] tvmaze_rating column check:', e.message?.slice(0, 80))
    }
  }

  try {
    sqlite.exec(`ALTER TABLE anime_details ADD COLUMN anilist_list_id TEXT DEFAULT NULL`)
    console.log('[db] Added anilist_list_id column')
  } catch (e: any) {
    if (!e.message?.includes('duplicate column')) {
      console.warn('[db] anilist_list_id column check:', e.message?.slice(0, 80))
    }
  }

  try {
    sqlite.exec(`ALTER TABLE anime_details ADD COLUMN anime_metadata_checked INTEGER NOT NULL DEFAULT 0`)
  } catch (e: any) {
    if (!e.message?.includes('duplicate column')) console.warn('[db] anime metadata check column:', e.message?.slice(0, 80))
  }

  try {
    sqlite.exec(`ALTER TABLE anime_progress ADD COLUMN anilist_synced_at TEXT DEFAULT NULL`)
    console.log('[db] Added anilist_synced_at column')
  } catch (e: any) {
    if (!e.message?.includes('duplicate column')) {
      console.warn('[db] anilist_synced_at column check:', e.message?.slice(0, 80))
    }
  }

  try {
    sqlite.exec(`ALTER TABLE user_settings ADD COLUMN last_ani_list_sync_at TEXT DEFAULT NULL`)
    console.log('[db] Added last_ani_list_sync_at column')
  } catch (e: any) {
    if (!e.message?.includes('duplicate column')) {
      console.warn('[db] last_ani_list_sync_at column check:', e.message?.slice(0, 80))
    }
  }

  try {
    sqlite.exec(`ALTER TABLE items ADD COLUMN revisit INTEGER DEFAULT 0`)
    console.log('[db] Added revisit column')
  } catch (e: any) {
    if (!e.message?.includes('duplicate column')) {
      console.warn('[db] revisit column check:', e.message?.slice(0, 80))
    }
  }

  // food_details
  try {
    const foodExists = sqlite.query(`SELECT name FROM sqlite_master WHERE type='table' AND name='food_details'`).get()
    if (!foodExists) {
      sqlite.exec(`CREATE TABLE food_details (
        id TEXT PRIMARY KEY,
        item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        restaurant_name TEXT NOT NULL,
        dish_name TEXT DEFAULT NULL,
        photos TEXT DEFAULT '[]',
        cost REAL DEFAULT NULL,
        url TEXT DEFAULT NULL
      )`)
      console.log('[db] Created food_details table')
    }
  } catch (e: any) {
    console.warn('[db] food_details:', e.message?.slice(0, 80))
  }

  // game_details
  try {
    const gameExists = sqlite.query(`SELECT name FROM sqlite_master WHERE type='table' AND name='game_details'`).get()
    if (!gameExists) {
      sqlite.exec(`CREATE TABLE game_details (
        id TEXT PRIMARY KEY,
        item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        description TEXT DEFAULT NULL,
        genres TEXT DEFAULT '[]',
        genres_checked INTEGER NOT NULL DEFAULT 0,
        description_checked INTEGER NOT NULL DEFAULT 0,
        steam_portrait_checked INTEGER NOT NULL DEFAULT 0,
        platform TEXT DEFAULT NULL,
        playtime INTEGER DEFAULT 0,
        completion_status TEXT DEFAULT NULL,
        achievements_url TEXT DEFAULT NULL
      )`)
      console.log('[db] Created game_details table')
    }
  } catch (e: any) {
    console.warn('[db] game_details:', e.message?.slice(0, 80))
  }

  try {
    sqlite.exec(`ALTER TABLE game_details ADD COLUMN description TEXT DEFAULT NULL`)
  } catch (e: any) {
    if (!e.message?.includes('duplicate column')) console.warn('[db] game description migration:', e.message?.slice(0, 80))
  }
  try {
    sqlite.exec(`ALTER TABLE game_details ADD COLUMN description_checked INTEGER NOT NULL DEFAULT 0`)
  } catch (e: any) {
    if (!e.message?.includes('duplicate column')) console.warn('[db] game description state migration:', e.message?.slice(0, 80))
  }
  try {
    sqlite.exec(`ALTER TABLE game_details ADD COLUMN steam_portrait_checked INTEGER NOT NULL DEFAULT 0`)
  } catch (e: any) {
    if (!e.message?.includes('duplicate column')) console.warn('[db] Steam portrait state migration:', e.message?.slice(0, 80))
  }

  // activity_log
  try {
    const actExists = sqlite.query(`SELECT name FROM sqlite_master WHERE type='table' AND name='activity_log'`).get()
    if (!actExists) {
      sqlite.exec(`CREATE TABLE activity_log (
        id TEXT PRIMARY KEY,
        item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        event_type TEXT NOT NULL,
        event_time TEXT NOT NULL DEFAULT (datetime('now')),
        payload TEXT NOT NULL DEFAULT '{}',
        source TEXT DEFAULT 'direct',
        source_id TEXT DEFAULT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      )`)
      console.log('[db] Created activity_log table')
    }
  } catch (e: any) {
    console.warn('[db] activity_log:', e.message?.slice(0, 80))
  }

  try {
    sqlite.exec(`CREATE INDEX IF NOT EXISTS idx_activity_log_item_time ON activity_log(item_id, event_time)`)
  } catch (e: any) {
    if (!e.message?.includes('duplicate')) {
      console.warn('[db] activity_log idx check:', e.message?.slice(0, 80))
    }
  }
  try {
    sqlite.exec(`CREATE INDEX IF NOT EXISTS idx_activity_log_type_time ON activity_log(event_type, event_time)`)
  } catch (e: any) {
    if (!e.message?.includes('duplicate')) {
      console.warn('[db] activity_log type-idx check:', e.message?.slice(0, 80))
    }
  }

  // Ensure every selected item column exists before either table rebuild copies it.
  try {
    sqlite.exec("ALTER TABLE items ADD COLUMN year INTEGER DEFAULT NULL")
    console.log('[db] Added year column to items')
  } catch (e: any) {
    if (!e.message?.includes('duplicate') && !e.message?.includes('duplicate column')) {
      console.warn('[db] year migration:', e.message?.slice(0, 120))
    }
  }

  // Migrate items.category CHECK constraint to include 'games'. A failed copy
  // (including an incompatible legacy category) rolls back and stops startup.
  const existingCategorySchema = sqlite.query("SELECT sql FROM sqlite_master WHERE name='items' AND type='table'").get() as { sql: string } | undefined
  if (existingCategorySchema && !existingCategorySchema.sql.includes('games')) {
    rebuildItemsTable(sqlite, 'items_tmp_cat_migrate')
    console.log('[db] Migrated items table to include games category')
  }

  // Remove 'guitar' from category CHECK constraint (dead placeholder category)
  const existingGuitarSchema = sqlite.query("SELECT sql FROM sqlite_master WHERE name='items' AND type='table'").get() as { sql: string } | undefined
  if (existingGuitarSchema && existingGuitarSchema.sql.includes("'guitar'")) {
    rebuildItemsTable(sqlite, 'items_tmp_rm_guitar')
    console.log('[db] Removed guitar category from items CHECK constraint')
  }

  // Dropping items removes its indexes and FTS triggers. The replacement keeps
  // rowids so the external-content FTS table remains aligned with items.
  sqlite.exec(ITEMS_INDEXES_SQL)
  sqlite.exec(FTS_TRIGGERS_SQL)
  // Add revisit column if missing (was in Drizzle schema but dropped in recreates)
  try {
    sqlite.exec("ALTER TABLE items ADD COLUMN revisit INTEGER DEFAULT 0")
    console.log('[db] Added revisit column to items')
  } catch (e: any) {
    if (!e.message?.includes('duplicate') && !e.message?.includes('duplicate column')) {
      console.warn('[db] revisit migration:', e.message?.slice(0, 120))
    }
  }

  ensureGenreColumn(sqlite, 'book_details')
  ensureGenreColumn(sqlite, 'series_details')
  ensureGenreColumn(sqlite, 'anime_details')
  ensureGenreColumn(sqlite, 'game_details')
  migrateBookProgressNullableTotal(sqlite)
  ensureGenreCheckedColumn(sqlite, 'movie_details')
  ensureGenreCheckedColumn(sqlite, 'series_details')
  ensureGenreCheckedColumn(sqlite, 'game_details')
  migrateGamePersonalTracking(sqlite)
}

export { defaultSqlite as sqlite, DB_PATH }

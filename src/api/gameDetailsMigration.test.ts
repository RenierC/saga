import { describe, expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import { ensureDatabaseReady } from '../db'

describe('provider metadata schema migration', () => {
  test('creates fresh fields and upgrades legacy game and anime details idempotently', () => {
    const fresh = new Database(':memory:')
    const legacy = new Database(':memory:')
    try {
      ensureDatabaseReady(fresh)
      const freshAnimeColumns = fresh.query("PRAGMA table_info('anime_details')").all() as Array<{ name: string }>
      expect(freshAnimeColumns.map(column => column.name)).toContain('anime_metadata_checked')
      const freshColumns = fresh.query("PRAGMA table_info('game_details')").all() as Array<{ name: string; type: string }>
      expect(freshColumns.map(column => column.name)).toContain('description')
      expect(freshColumns.map(column => column.name)).toContain('description_checked')
      expect(freshColumns.map(column => column.name)).toContain('steam_portrait_checked')
      expect(freshColumns.map(column => column.name)).toContain('played_on')
      expect(freshColumns.find(column => column.name === 'playtime')).toMatchObject({ type: 'REAL' })

      legacy.exec(`CREATE TABLE items (
        id TEXT PRIMARY KEY, category TEXT NOT NULL, title TEXT NOT NULL, normalized_title TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'watchlist', notes TEXT DEFAULT '', rating INTEGER DEFAULT NULL,
        consumption_count INTEGER DEFAULT 0, revisit INTEGER DEFAULT 0, tags TEXT DEFAULT '[]',
        cover_image TEXT DEFAULT NULL, year INTEGER DEFAULT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      )`)
      legacy.exec("INSERT INTO items(id, category, title, normalized_title) VALUES ('selected-steam-id', 'games', 'Legacy game', 'legacy game')")
      legacy.exec(`CREATE TABLE game_details (
        id TEXT PRIMARY KEY, item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE, platform TEXT DEFAULT NULL,
        playtime INTEGER DEFAULT 0, completion_status TEXT DEFAULT NULL, achievements_url TEXT DEFAULT NULL,
        genres_checked INTEGER NOT NULL DEFAULT 0
      )`)
      legacy.exec("INSERT INTO game_details(id, item_id, platform, playtime, genres_checked) VALUES ('legacy', 'selected-steam-id', 'windows', 0, 1)")
      legacy.exec(`CREATE TABLE anime_details (
        id TEXT PRIMARY KEY, item_id TEXT NOT NULL, description TEXT DEFAULT NULL,
        studio TEXT DEFAULT NULL, anime_type TEXT DEFAULT NULL, total_episodes INTEGER DEFAULT NULL,
        source_material TEXT DEFAULT NULL, airing_status TEXT DEFAULT NULL, anilist_list_id TEXT DEFAULT NULL
      )`)
      legacy.exec("INSERT INTO anime_details(id, item_id, description, total_episodes, anilist_list_id) VALUES ('legacy-anime', 'legacy-anime-item', 'Curated fictional synopsis', 26, 'legacy-provider-id')")
      ensureDatabaseReady(legacy)
      ensureDatabaseReady(legacy)
      const row = legacy.query("SELECT id, platform, playtime, played_on, description, description_checked, steam_portrait_checked, genres_checked FROM game_details WHERE id='legacy'").get()
      expect(row).toEqual({ id: 'legacy', platform: 'windows', playtime: 0, played_on: null, description: null, description_checked: 0, steam_portrait_checked: 0, genres_checked: 1 })
      const anime = legacy.query("SELECT description, total_episodes, anilist_list_id, anime_metadata_checked FROM anime_details WHERE id='legacy-anime'").get()
      expect(anime).toEqual({ description: 'Curated fictional synopsis', total_episodes: 26, anilist_list_id: 'legacy-provider-id', anime_metadata_checked: 0 })
    } finally {
      fresh.close()
      legacy.close()
    }
  })

  test('rebuilds legacy non-null book totals while preserving page and chapter progress across restart', () => {
    const sqlite = new Database(':memory:')
    try {
      ensureDatabaseReady(sqlite)
      sqlite.exec("INSERT INTO items (id, category, title, normalized_title) VALUES ('book-migration', 'books', 'Legacy', 'legacy')")
      sqlite.exec('DROP TABLE book_progress')
      sqlite.exec(`CREATE TABLE book_progress (
        id TEXT PRIMARY KEY, item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        current_page INTEGER NOT NULL DEFAULT 0, total_pages INTEGER NOT NULL,
        current_chapter INTEGER DEFAULT NULL, total_chapters INTEGER DEFAULT NULL,
        started_at TEXT DEFAULT NULL, finished_at TEXT DEFAULT NULL
      )`)
      sqlite.exec("INSERT INTO book_progress (id, item_id, current_page, total_pages, current_chapter, total_chapters) VALUES ('legacy-progress', 'book-migration', 88, 320, 7, 24)")
      ensureDatabaseReady(sqlite)
      ensureDatabaseReady(sqlite)
      const columns = sqlite.query("PRAGMA table_info('book_progress')").all() as Array<{ name: string; notnull: number }>
      expect(columns.find(column => column.name === 'total_pages')?.notnull).toBe(0)
      expect(sqlite.query("SELECT id, current_page, total_pages, current_chapter, total_chapters FROM book_progress WHERE id='legacy-progress'").get()).toEqual({ id: 'legacy-progress', current_page: 88, total_pages: 320, current_chapter: 7, total_chapters: 24 })
      expect(sqlite.query('PRAGMA foreign_key_check(book_progress)').all()).toEqual([])
    } finally {
      sqlite.close()
    }
  })
})

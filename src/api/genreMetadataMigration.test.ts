import { describe, expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import { ensureDatabaseReady } from '../db'

const genreTables = ['book_details', 'series_details', 'anime_details', 'game_details'] as const

describe('cross-category genre schema migration', () => {
  test('fresh schema exposes JSON-text genres with an empty default on all non-movie detail tables', () => {
    const sqlite = new Database(':memory:')
    try {
      ensureDatabaseReady(sqlite)
      for (const table of ['movie_details', 'series_details', 'game_details']) {
        const column = (sqlite.query(`PRAGMA table_info('${table}')`).all() as Array<{ name: string; dflt_value: string | null }>).find(value => value.name === 'genres_checked')
        expect(column).toMatchObject({ dflt_value: '0' })
      }
      for (const table of genreTables) {
        const column = (sqlite.query(`PRAGMA table_info('${table}')`).all() as Array<{ name: string; dflt_value: string | null }>)
          .find(value => value.name === 'genres')
        expect(column).toMatchObject({ name: 'genres', dflt_value: "'[]'" })
      }
    } finally { sqlite.close() }
  })

  test('upgrades legacy detail rows without changing existing metadata and remains idempotent', () => {
    const sqlite = new Database(':memory:')
    try {
      ensureDatabaseReady(sqlite)
      sqlite.exec("INSERT INTO items(id, category, title, normalized_title, notes) VALUES ('legacy-genre-item', 'games', 'Legacy', 'legacy', 'keep note')")
      sqlite.exec('DROP TABLE book_details; DROP TABLE series_details; DROP TABLE anime_details; DROP TABLE game_details;')
      sqlite.exec(`CREATE TABLE book_details (id TEXT PRIMARY KEY, item_id TEXT NOT NULL, author TEXT, description TEXT, isbn TEXT, total_pages INTEGER, current_page INTEGER, publisher TEXT, published_year INTEGER)`)
      sqlite.exec(`CREATE TABLE series_details (id TEXT PRIMARY KEY, item_id TEXT NOT NULL, description TEXT, total_seasons INTEGER, total_episodes INTEGER, network TEXT, show_status TEXT, official_site TEXT, tvmaze_rating REAL)`)
      sqlite.exec(`CREATE TABLE anime_details (id TEXT PRIMARY KEY, item_id TEXT NOT NULL, description TEXT, studio TEXT, anime_type TEXT, total_episodes INTEGER, source_material TEXT, airing_status TEXT, anilist_list_id TEXT, anime_metadata_checked INTEGER NOT NULL DEFAULT 0)`)
      sqlite.exec(`CREATE TABLE game_details (id TEXT PRIMARY KEY, item_id TEXT NOT NULL, description TEXT, description_checked INTEGER NOT NULL DEFAULT 0, steam_portrait_checked INTEGER NOT NULL DEFAULT 0, platform TEXT, playtime REAL, played_on TEXT, completion_status TEXT, achievements_url TEXT)`)
      sqlite.exec("INSERT INTO book_details VALUES ('b', 'legacy-genre-item', 'Known author', 'Book description', 'isbn', 250, 18, 'Known press', 1999)")
      sqlite.exec("INSERT INTO series_details VALUES ('s', 'legacy-genre-item', 'Series description', 3, 24, 'Known network', 'Ended', NULL, 8.5)")
      sqlite.exec("INSERT INTO anime_details VALUES ('a', 'legacy-genre-item', 'Anime description', 'Studio', 'TV', 12, 'Manga', 'finished', 'provider-id', 1)")
      sqlite.exec("INSERT INTO game_details VALUES ('g', 'legacy-genre-item', 'Game description', 1, 0, 'windows', 2.5, 'PC', 'in_progress', NULL)")

      ensureDatabaseReady(sqlite)
      ensureDatabaseReady(sqlite)
      for (const table of genreTables) {
        expect(sqlite.query(`SELECT genres FROM ${table}`).get()).toEqual({ genres: '[]' })
      }
      expect(sqlite.query('SELECT author, description, total_pages, current_page, published_year FROM book_details').get())
        .toEqual({ author: 'Known author', description: 'Book description', total_pages: 250, current_page: 18, published_year: 1999 })
      expect(sqlite.query('SELECT network, show_status, total_episodes FROM series_details').get())
        .toEqual({ network: 'Known network', show_status: 'Ended', total_episodes: 24 })
      expect(sqlite.query('SELECT description, total_episodes, anilist_list_id FROM anime_details').get())
        .toEqual({ description: 'Anime description', total_episodes: 12, anilist_list_id: 'provider-id' })
      expect(sqlite.query('SELECT genres_checked FROM series_details').get()).toEqual({ genres_checked: 0 })
      expect(sqlite.query('SELECT genres_checked FROM game_details').get()).toEqual({ genres_checked: 0 })
      expect(sqlite.query('SELECT description, platform, playtime, played_on FROM game_details').get())
        .toEqual({ description: 'Game description', platform: 'windows', playtime: 2.5, played_on: 'PC' })
      expect(sqlite.query("SELECT notes FROM items WHERE id='legacy-genre-item'").get()).toEqual({ notes: 'keep note' })
    } finally { sqlite.close() }
  })
})

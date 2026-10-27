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
      const freshColumns = fresh.query("PRAGMA table_info('game_details')").all() as Array<{ name: string }>
      expect(freshColumns.map(column => column.name)).toContain('description')
      expect(freshColumns.map(column => column.name)).toContain('description_checked')
      expect(freshColumns.map(column => column.name)).toContain('steam_portrait_checked')

      legacy.exec(`CREATE TABLE game_details (
        id TEXT PRIMARY KEY, item_id TEXT NOT NULL, platform TEXT DEFAULT NULL,
        playtime INTEGER DEFAULT 0, completion_status TEXT DEFAULT NULL, achievements_url TEXT DEFAULT NULL
      )`)
      legacy.exec("INSERT INTO game_details(id, item_id, platform, playtime) VALUES ('legacy', 'selected-steam-id', 'windows', 0)")
      legacy.exec(`CREATE TABLE anime_details (
        id TEXT PRIMARY KEY, item_id TEXT NOT NULL, description TEXT DEFAULT NULL,
        studio TEXT DEFAULT NULL, anime_type TEXT DEFAULT NULL, total_episodes INTEGER DEFAULT NULL,
        source_material TEXT DEFAULT NULL, airing_status TEXT DEFAULT NULL, anilist_list_id TEXT DEFAULT NULL
      )`)
      legacy.exec("INSERT INTO anime_details(id, item_id, description, total_episodes, anilist_list_id) VALUES ('legacy-anime', 'legacy-anime-item', 'Curated fictional synopsis', 26, 'legacy-provider-id')")
      ensureDatabaseReady(legacy)
      ensureDatabaseReady(legacy)
      const row = legacy.query("SELECT id, platform, playtime, description, description_checked, steam_portrait_checked FROM game_details WHERE id='legacy'").get()
      expect(row).toEqual({ id: 'legacy', platform: 'windows', playtime: 0, description: null, description_checked: 0, steam_portrait_checked: 0 })
      const anime = legacy.query("SELECT description, total_episodes, anilist_list_id, anime_metadata_checked FROM anime_details WHERE id='legacy-anime'").get()
      expect(anime).toEqual({ description: 'Curated fictional synopsis', total_episodes: 26, anilist_list_id: 'legacy-provider-id', anime_metadata_checked: 0 })
    } finally {
      fresh.close()
      legacy.close()
    }
  })
})

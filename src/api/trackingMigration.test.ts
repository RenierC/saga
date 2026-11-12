import { describe, expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import { ensureDatabaseReady } from '../db'
import { getTableConfig } from 'drizzle-orm/sqlite-core'
import { episodeMarks } from '../db/schema'

describe('episodic tracking schema startup', () => {
  test('creates fresh tables with enforced foreign keys and repeats idempotently', () => {
    const sqlite = new Database(':memory:')
    sqlite.exec('PRAGMA foreign_keys = ON')
    ensureDatabaseReady(sqlite)
    ensureDatabaseReady(sqlite)
    expect((sqlite.query('PRAGMA foreign_keys').get() as { foreign_keys: number }).foreign_keys).toBe(1)
    for (const table of ['tracking_runs', 'tracking_state', 'episode_marks', 'tracking_actions']) {
      expect(sqlite.query("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table)).toEqual({ name: table })
    }
    expect(sqlite.query("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_tracking_actions_run_revision'").get()).toEqual({ name: 'idx_tracking_actions_run_revision' })
    const checks = getTableConfig(episodeMarks).checks
    expect(checks.map(check => check.name)).toContain('episode_marks_episode_number_positive')
    const createSql = (sqlite.query("SELECT sql FROM sqlite_master WHERE type='table' AND name='episode_marks'").get() as { sql: string }).sql
    expect(createSql).toContain('CHECK(episode_number > 0)')
    sqlite.exec("INSERT INTO items(id, category, title, normalized_title) VALUES ('constraint-item', 'series', 'Constraint', 'constraint'); INSERT INTO tracking_runs(id, item_id, sequence, started_at, active_season_key) VALUES ('constraint-run', 'constraint-item', 1, 'now', 's:1')")
    expect(() => sqlite.exec("INSERT INTO episode_marks(run_id, season_key, episode_number) VALUES ('constraint-run', 's:1', 0)")).toThrow()
    sqlite.exec("DELETE FROM tracking_runs WHERE id='constraint-run'; DELETE FROM items WHERE id='constraint-item'")
    expect(sqlite.query('PRAGMA foreign_key_check').all()).toEqual([])
    expect(sqlite.query('SELECT COUNT(*) AS count FROM tracking_runs').get()).toEqual({ count: 0 })
    sqlite.close()
  })

  test('does not fabricate runs, marks or actions for a pre-existing scalar progress row', () => {
    const sqlite = new Database(':memory:')
    sqlite.exec('PRAGMA foreign_keys = ON')
    ensureDatabaseReady(sqlite)
    sqlite.exec(`INSERT INTO items(id, category, title, normalized_title, consumption_count) VALUES ('legacy-series', 'series', 'Legacy', 'legacy', NULL);
      INSERT INTO series_progress(id, item_id, season, episode) VALUES ('legacy-position', 'legacy-series', 7, 12);
      DROP TABLE tracking_actions; DROP TABLE episode_marks; DROP TABLE tracking_state; DROP TABLE tracking_runs;`)
    ensureDatabaseReady(sqlite)
    ensureDatabaseReady(sqlite)
    expect(sqlite.query('SELECT consumption_count FROM items WHERE id=?').get('legacy-series')).toEqual({ consumption_count: null })
    expect(sqlite.query('SELECT season, episode FROM series_progress WHERE item_id=?').get('legacy-series')).toEqual({ season: 7, episode: 12 })
    expect(sqlite.query('SELECT COUNT(*) AS count FROM tracking_runs').get()).toEqual({ count: 0 })
    expect(sqlite.query('SELECT COUNT(*) AS count FROM episode_marks').get()).toEqual({ count: 0 })
    expect(sqlite.query('SELECT COUNT(*) AS count FROM tracking_actions').get()).toEqual({ count: 0 })
    expect(sqlite.query('PRAGMA foreign_key_check').all()).toEqual([])
    sqlite.close()
  })
})

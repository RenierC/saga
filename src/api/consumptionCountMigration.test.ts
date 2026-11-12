import { describe, expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import { ensureDatabaseReady } from '../db'

function legacyItems(database: Database, categoryConstraint: string) {
  database.exec('PRAGMA foreign_keys = ON')
  database.exec(`CREATE TABLE items (
      id TEXT PRIMARY KEY,
      category TEXT NOT NULL CHECK(category IN (${categoryConstraint})),
      title TEXT NOT NULL,
      normalized_title TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'watchlist' CHECK(status IN ('watchlist', 'in_progress', 'completed', 'dropped', 'paused')),
      notes TEXT DEFAULT '', rating INTEGER DEFAULT NULL, rewatch_count INTEGER DEFAULT 0,
      tags TEXT DEFAULT '[]', cover_image TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      revisit INTEGER DEFAULT 0, year INTEGER DEFAULT NULL
  )`)
  database.exec(`CREATE TABLE movie_details (
      id TEXT PRIMARY KEY, item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
      runtime INTEGER DEFAULT NULL
  )`)
  database.exec(`CREATE TABLE series_progress (
      id TEXT PRIMARY KEY, item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
      season INTEGER NOT NULL DEFAULT 1, episode INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`)
  database.exec(`CREATE TABLE external_ids (
      id TEXT PRIMARY KEY, item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
      source TEXT NOT NULL, external_id TEXT NOT NULL, canonical_url TEXT DEFAULT NULL
  )`)
  database.exec(`CREATE TABLE activity_log (
      id TEXT PRIMARY KEY, item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
      event_type TEXT NOT NULL, event_time TEXT NOT NULL DEFAULT (datetime('now')),
      payload TEXT NOT NULL DEFAULT '{}', source TEXT DEFAULT 'direct', source_id TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`)
  database.exec(`CREATE TABLE item_covers (
      item_id TEXT PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
      mime_type TEXT NOT NULL CHECK(mime_type IN ('image/png', 'image/jpeg', 'image/webp')),
      digest TEXT NOT NULL, bytes BLOB NOT NULL CHECK(length(bytes) BETWEEN 1 AND 2097152),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`)
  database.exec(`CREATE VIRTUAL TABLE items_fts USING fts5(
      id UNINDEXED, title, normalized_title UNINDEXED, notes, tags, category UNINDEXED,
      content='items', content_rowid='rowid'
  )`)
  database.exec(`CREATE TRIGGER items_ai AFTER INSERT ON items BEGIN
      INSERT INTO items_fts(rowid, id, title, normalized_title, notes, tags, category)
      VALUES (NEW.rowid, NEW.id, NEW.title, NEW.normalized_title, NEW.notes, NEW.tags, NEW.category);
  END`)
  database.exec(`CREATE TRIGGER items_ad AFTER DELETE ON items BEGIN
      INSERT INTO items_fts(items_fts, rowid, id, title, normalized_title, notes, tags, category)
      VALUES ('delete', OLD.rowid, OLD.id, OLD.title, OLD.normalized_title, OLD.notes, OLD.tags, OLD.category);
  END`)
  database.exec(`CREATE TRIGGER items_au AFTER UPDATE ON items BEGIN
      INSERT INTO items_fts(items_fts, rowid, id, title, normalized_title, notes, tags, category)
      VALUES ('delete', OLD.rowid, OLD.id, OLD.title, OLD.normalized_title, OLD.notes, OLD.tags, OLD.category);
      INSERT INTO items_fts(rowid, id, title, normalized_title, notes, tags, category)
      VALUES (NEW.rowid, NEW.id, NEW.title, NEW.normalized_title, NEW.notes, NEW.tags, NEW.category);
  END`)
}

function seedLegacyItems(database: Database, includeGuitar = false) {
  database.exec(`INSERT INTO items(rowid, id, category, title, normalized_title, rewatch_count, notes, revisit, year) VALUES
    (17, 'parent', 'movies', 'PreUpgrade Title', 'preupgrade title', 0, 'parent note', 1, 1999),
    (39, 'nullable', 'series', 'Nullable Count', 'nullable count', NULL, 'nullable note', NULL, 2001),
    (71, 'many', '${includeGuitar ? 'guitar' : 'books'}', 'Many Reads', 'many reads', 8, 'many note', 0, 2003);
    INSERT INTO movie_details(id, item_id, runtime) VALUES ('detail-parent', 'parent', 123);
    INSERT INTO series_progress(id, item_id, season, episode) VALUES ('progress-parent', 'parent', 4, 6);
    INSERT INTO external_ids(id, item_id, source, external_id, canonical_url) VALUES ('external-parent', 'parent', 'imdb', 'tt-fake-001', NULL);
    INSERT INTO activity_log(id, item_id, event_type, payload) VALUES ('event-parent', 'parent', 'completed', '{"source":"fixture"}');
    INSERT INTO item_covers(item_id, mime_type, digest, bytes) VALUES ('parent', 'image/png', 'fixture-digest', X'89504E47');
    INSERT INTO items_fts(items_fts) VALUES ('rebuild');`)
}

function foreignKeyState(database: Database) {
  return (database.query('PRAGMA foreign_keys').get() as { foreign_keys: number }).foreign_keys
}

function foreignKeyViolations(database: Database) {
  return database.query('PRAGMA foreign_key_check').all()
}

function ftsIds(database: Database, query: string) {
  return (database.query('SELECT id FROM items_fts WHERE items_fts MATCH ? ORDER BY id').all(query) as Array<{ id: string }>).map(row => row.id)
}

function expectDependentFixture(database: Database) {
  expect(database.query("SELECT id, consumption_count, notes, revisit, year FROM items WHERE id IN ('parent', 'nullable', 'many') ORDER BY id").all()).toEqual([
    { id: 'many', consumption_count: 8, notes: 'many note', revisit: 0, year: 2003 },
    { id: 'nullable', consumption_count: null, notes: 'nullable note', revisit: null, year: 2001 },
    { id: 'parent', consumption_count: 0, notes: 'parent note', revisit: 1, year: 1999 },
  ])
  expect(database.query("SELECT id, item_id, runtime FROM movie_details WHERE id='detail-parent'").get()).toEqual({ id: 'detail-parent', item_id: 'parent', runtime: 123 })
  expect(database.query("SELECT id, item_id, season, episode FROM series_progress WHERE id='progress-parent'").get()).toEqual({ id: 'progress-parent', item_id: 'parent', season: 4, episode: 6 })
  expect(database.query("SELECT id, item_id, source, external_id FROM external_ids WHERE id='external-parent'").get()).toEqual({ id: 'external-parent', item_id: 'parent', source: 'imdb', external_id: 'tt-fake-001' })
  expect(database.query("SELECT id, item_id, event_type, payload FROM activity_log WHERE id='event-parent'").get()).toEqual({ id: 'event-parent', item_id: 'parent', event_type: 'completed', payload: '{"source":"fixture"}' })
  expect(database.query("SELECT item_id, mime_type, digest, hex(bytes) AS bytes FROM item_covers WHERE item_id='parent'").get()).toEqual({ item_id: 'parent', mime_type: 'image/png', digest: 'fixture-digest', bytes: '89504E47' })
  expect(database.query("PRAGMA table_info('items')").all().map((column: any) => column.name)).not.toContain('rewatch_count')
  expect(foreignKeyState(database)).toBe(1)
  expect(foreignKeyViolations(database)).toEqual([])
}

describe('consumption count schema migration', () => {
  test('fresh schema defines only consumption_count with the zero default', () => {
    const database = new Database(':memory:')
    try {
      ensureDatabaseReady(database)
      const columns = database.query("PRAGMA table_info('items')").all() as Array<{ name: string; dflt_value: string | null }>
      expect(columns.find(column => column.name === 'consumption_count')).toMatchObject({ name: 'consumption_count', dflt_value: '0' })
      expect(columns.map(column => column.name)).not.toContain('rewatch_count')
    } finally { database.close() }
  })

  test('renames legacy column without changing zero, nonzero, null, or unrelated values and is repeatable', () => {
    const database = new Database(':memory:')
    try {
      legacyItems(database, "'movies', 'books', 'series', 'anime', 'food', 'games'")
      database.exec(`INSERT INTO items(id, category, title, normalized_title, rewatch_count, notes, revisit, year) VALUES
        ('zero', 'movies', 'Zero', 'zero', 0, 'note zero', 1, 2001),
        ('many', 'books', 'Many', 'many', 6, 'note many', 0, 2002),
        ('null', 'series', 'Null', 'null', NULL, 'note null', NULL, 2003)`)

      ensureDatabaseReady(database)
      ensureDatabaseReady(database)

      const columns = database.query("PRAGMA table_info('items')").all() as Array<{ name: string }>
      expect(columns.map(column => column.name)).toContain('consumption_count')
      expect(columns.map(column => column.name)).not.toContain('rewatch_count')
      expect(database.query('SELECT id, consumption_count, notes, revisit, year FROM items ORDER BY id').all()).toEqual([
        { id: 'many', consumption_count: 6, notes: 'note many', revisit: 0, year: 2002 },
        { id: 'null', consumption_count: null, notes: 'note null', revisit: null, year: 2003 },
        { id: 'zero', consumption_count: 0, notes: 'note zero', revisit: 1, year: 2001 },
      ])
    } finally { database.close() }
  })

  test.each([
    ['legacy category constraint rebuild', "'movies', 'books', 'series', 'anime', 'food'"],
    ['legacy guitar constraint rebuild', "'movies', 'books', 'series', 'anime', 'food', 'games', 'guitar'"],
  ])('%s preserves dependent rows, FTS rowids, and indexes with foreign keys enabled', (_label, categories) => {
    const database = new Database(':memory:')
    try {
      legacyItems(database, categories)
      seedLegacyItems(database)
      expect(foreignKeyState(database)).toBe(1)
      expect(ftsIds(database, 'preupgrade')).toEqual(['parent'])

      ensureDatabaseReady(database)
      expectDependentFixture(database)
      expect(ftsIds(database, 'preupgrade')).toEqual(['parent'])
      expect(database.query("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_items_category'").get()).not.toBeNull()
      expect(database.query("SELECT name FROM sqlite_master WHERE type='trigger' AND name='items_au'").get()).not.toBeNull()

      database.exec("UPDATE items SET title='AfterUpgrade Title', normalized_title='afterupgrade title' WHERE id='parent'")
      expect(ftsIds(database, 'preupgrade')).toEqual([])
      expect(ftsIds(database, 'afterupgrade')).toEqual(['parent'])

      ensureDatabaseReady(database)
      expectDependentFixture(database)
      expect(ftsIds(database, 'afterupgrade')).toEqual(['parent'])
    } finally { database.close() }
  })

  test('staging-table collision rolls back and restores foreign key enforcement', () => {
    const database = new Database(':memory:')
    try {
      legacyItems(database, "'movies', 'books', 'series', 'anime', 'food', 'games', 'guitar'")
      seedLegacyItems(database)
      database.exec('CREATE TABLE items_tmp_rm_guitar (id TEXT)')

      expect(() => ensureDatabaseReady(database)).toThrow(/items_tmp_rm_guitar/)
      expect(database.query("SELECT id, category, consumption_count FROM items WHERE id='parent'").get()).toEqual({ id: 'parent', category: 'movies', consumption_count: 0 })
      expect(database.query("SELECT id FROM movie_details WHERE id='detail-parent'").get()).toEqual({ id: 'detail-parent' })
      expect(database.query("SELECT id FROM series_progress WHERE id='progress-parent'").get()).toEqual({ id: 'progress-parent' })
      expect(database.query("SELECT id FROM external_ids WHERE id='external-parent'").get()).toEqual({ id: 'external-parent' })
      expect(database.query("SELECT id FROM activity_log WHERE id='event-parent'").get()).toEqual({ id: 'event-parent' })
      expect(database.query("SELECT item_id FROM item_covers WHERE item_id='parent'").get()).toEqual({ item_id: 'parent' })
      expect(foreignKeyState(database)).toBe(1)
      expect(foreignKeyViolations(database)).toEqual([])
      expect(ftsIds(database, 'preupgrade')).toEqual(['parent'])
    } finally { database.close() }
  })

  test('incompatible legacy guitar row aborts replacement without dropping source or dependents', () => {
    const database = new Database(':memory:')
    try {
      legacyItems(database, "'movies', 'books', 'series', 'anime', 'food', 'games', 'guitar'")
      seedLegacyItems(database, true)

      expect(() => ensureDatabaseReady(database)).toThrow(/CHECK constraint failed/)
      expect(database.query("SELECT id, category, consumption_count FROM items WHERE id='many'").get()).toEqual({ id: 'many', category: 'guitar', consumption_count: 8 })
      expect(database.query("SELECT id FROM movie_details WHERE id='detail-parent'").get()).toEqual({ id: 'detail-parent' })
      expect(foreignKeyState(database)).toBe(1)
      expect(foreignKeyViolations(database)).toEqual([])
      expect(database.query("PRAGMA table_info('items')").all().map((column: any) => column.name)).not.toContain('rewatch_count')
    } finally { database.close() }
  })

  test('fails visibly when old and new columns create an ambiguous schema', () => {
    const database = new Database(':memory:')
    try {
      legacyItems(database, "'movies', 'books', 'series', 'anime', 'food', 'games'")
      database.exec('ALTER TABLE items ADD COLUMN consumption_count INTEGER DEFAULT 0')
      expect(() => ensureDatabaseReady(database)).toThrow(/both rewatch_count and consumption_count exist/)
    } finally { database.close() }
  })
})

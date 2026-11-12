import { Database } from 'bun:sqlite'

const REQUIRED: Record<string, string[]> = {
  items: ['id', 'category', 'title', 'normalized_title', 'status', 'notes', 'rating', 'consumption_count', 'tags', 'cover_image', 'year', 'created_at', 'updated_at', 'revisit'],
  movie_details: ['id', 'item_id', 'imdb_rating'],
  book_details: ['id', 'item_id', 'description'],
  series_details: ['id', 'item_id', 'description', 'tvmaze_rating'],
  anime_details: ['id', 'item_id', 'description', 'anilist_list_id', 'anime_metadata_checked'],
  food_details: ['id', 'item_id'],
  game_details: ['id', 'item_id'],
  book_progress: ['id', 'item_id', 'current_chapter', 'total_chapters'],
  series_progress: ['id', 'item_id'],
  anime_progress: ['id', 'item_id', 'anilist_synced_at'],
  external_ids: ['id', 'item_id'],
  item_submissions: ['submission_key', 'payload_fingerprint', 'item_id'],
  item_covers: ['item_id', 'mime_type', 'digest', 'bytes', 'updated_at'],
  user_settings: ['id', 'last_ani_list_sync_at'],
  activity_log: ['id', 'item_id'],
}
const REQUIRED_OBJECTS = [
  'items_fts', 'items_ai', 'items_ad', 'items_au', 'item_covers',
  'idx_items_category', 'idx_items_status', 'idx_items_title',
  'idx_external_ids_item', 'idx_external_ids_source',
  'idx_activity_log_item_time', 'idx_activity_log_type_time',
]

/** Read-only compatibility check. It intentionally does not infer or run migrations. */
export function validateDatabaseSchema(path: string): void {
  const sqlite = new Database(path, { readonly: true })
  try {
    const missing: string[] = []
    for (const [table, columns] of Object.entries(REQUIRED)) {
      const rows = sqlite.query(`PRAGMA table_info("${table}")`).all() as { name: string }[]
      const present = new Set(rows.map((row) => row.name))
      if (rows.length === 0) missing.push(`${table} (table)`)
      for (const column of columns) if (!present.has(column)) missing.push(`${table}.${column}`)
    }
    const objects = sqlite.query("SELECT name, type, sql FROM sqlite_master WHERE name IN (" + REQUIRED_OBJECTS.map(() => '?').join(',') + ")").all(...REQUIRED_OBJECTS) as { name: string; type: string; sql: string | null }[]
    const objectMap = new Map(objects.map((object) => [object.name, object]))
    for (const name of REQUIRED_OBJECTS) if (!objectMap.has(name)) missing.push(`${name} (schema object)`)
    const itemsSql = (sqlite.query("SELECT sql FROM sqlite_master WHERE type='table' AND name='items'").get() as { sql: string } | null)?.sql?.toLowerCase() ?? ''
    if (!itemsSql.includes("check(category in ('movies', 'books', 'series', 'anime', 'food', 'games'))") || !itemsSql.includes("check(status in ('watchlist', 'in_progress', 'completed', 'dropped', 'paused'))")) missing.push('items CHECK constraints')
    if (missing.length > 0) throw new Error(`personal database schema mismatch; run explicit migration/preflight: ${missing.join(', ')}`)
  } finally {
    sqlite.close()
  }
}

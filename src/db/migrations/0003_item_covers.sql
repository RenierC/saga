CREATE TABLE IF NOT EXISTS item_covers (
  item_id TEXT PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
  mime_type TEXT NOT NULL CHECK(mime_type IN ('image/png', 'image/jpeg', 'image/webp')),
  digest TEXT NOT NULL,
  bytes BLOB NOT NULL CHECK(length(bytes) BETWEEN 1 AND 2097152),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

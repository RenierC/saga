-- Startup also runs these idempotent definitions from BASE_SCHEMA_SQL for
-- source-only legacy databases. No scalar progress is backfilled into marks.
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

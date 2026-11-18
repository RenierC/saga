-- Add JSON-text genre evidence to non-movie category detail tables.
-- Runtime startup applies the same migration after inspecting each table so it is repeatable.
ALTER TABLE book_details ADD COLUMN genres TEXT DEFAULT '[]';
ALTER TABLE series_details ADD COLUMN genres TEXT DEFAULT '[]';
ALTER TABLE anime_details ADD COLUMN genres TEXT DEFAULT '[]';
ALTER TABLE game_details ADD COLUMN genres TEXT DEFAULT '[]';

-- Empty results and deliberate clears are distinct from unchecked legacy metadata.
ALTER TABLE movie_details ADD COLUMN genres_checked INTEGER NOT NULL DEFAULT 0;
ALTER TABLE series_details ADD COLUMN genres_checked INTEGER NOT NULL DEFAULT 0;
ALTER TABLE game_details ADD COLUMN genres_checked INTEGER NOT NULL DEFAULT 0;

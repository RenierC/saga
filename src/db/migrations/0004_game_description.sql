ALTER TABLE game_details ADD COLUMN description TEXT DEFAULT NULL;
ALTER TABLE game_details ADD COLUMN description_checked INTEGER NOT NULL DEFAULT 0;

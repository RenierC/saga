-- Records the one bounded selected-ID portrait check, including unavailable portraits.
ALTER TABLE game_details ADD COLUMN steam_portrait_checked INTEGER NOT NULL DEFAULT 0;

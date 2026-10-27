-- Add public IMDb rating to movie_details
ALTER TABLE movie_details ADD COLUMN imdb_rating REAL DEFAULT NULL;

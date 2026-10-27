import { createHash } from 'node:crypto'

export type DemoEntry = {
  key: string
  category: 'anime' | 'movies' | 'books' | 'series' | 'games'
  title: string
  year: number
  status: 'watchlist' | 'in_progress' | 'completed' | 'paused'
  rating?: number
  tags: string[]
  notes: string
  cover: string
  details: Record<string, unknown>
  progress?: { route: string; body: Record<string, unknown>; expected: Record<string, unknown> }
}

// Fictional catalog and annotations, deliberately unrelated to provider records.
export const DEMO_LIBRARY: DemoEntry[] = [
  { key: 'glass-orbit', category: 'anime', title: 'The Glass Orbit', year: 2022, status: 'completed', rating: 9, tags: ['quiet-sci-fi', 'found-family'], notes: 'A gentle example of a personal note: the station feels lived-in, especially in the final two episodes.', cover: '/demo-covers/glass-orbit.svg', details: { studio: 'North Window Atelier', animeType: 'Original series', totalEpisodes: 12, sourceMaterial: 'Original concept', airingStatus: 'Finished', description: 'A fictional crew maps small ice moons from a drifting observatory.' } },
  { key: 'moss-radio', category: 'anime', title: 'Moss Radio Club', year: 2024, status: 'in_progress', rating: 7, tags: ['slice-of-life', 'music'], notes: 'Good late-evening viewing; keeping this one in progress.', cover: '/demo-covers/moss-radio.svg', details: { studio: 'Mosslight Works', animeType: 'Original series', totalEpisodes: 10, sourceMaterial: 'Original concept', airingStatus: 'Fictional example', description: 'Four students build a tiny radio station in a greenhouse.' }, progress: { route: 'anime-progress', body: { episode: 4 }, expected: { episode: 4 } } },
  { key: 'tide-clock', category: 'movies', title: 'A Clock for the Tide', year: 2019, status: 'completed', rating: 8, tags: ['coastal', 'mystery'], notes: 'The recurring tide-table image makes a nice detail to revisit.', cover: '/demo-covers/tide-clock.svg', details: { runtime: 104, director: 'Ivo Pell (fictional)', year: 2019, plot: 'A coastal clockmaker notices that one harbor bell rings before the tide turns.', genres: ['Mystery', 'Drama'], imdbRating: 7.8 } },
  { key: 'paper-kingdom', category: 'movies', title: 'The Paper Kingdom', year: 2021, status: 'watchlist', tags: ['fantasy', 'shortlist'], notes: 'Saved for a quiet weekend.', cover: '/demo-covers/paper-kingdom.svg', details: { runtime: 96, director: 'Mira Sol (fictional)', year: 2021, plot: 'A map restorer discovers a town folded between two pages.', genres: ['Fantasy', 'Adventure'] } },
  { key: 'lantern-archive', category: 'books', title: 'The Lantern Archive', year: 2017, status: 'in_progress', rating: 8, tags: ['speculative', 'library'], notes: 'The marginalia format is working well; taking this slowly.', cover: '/demo-covers/lantern-archive.svg', details: { author: 'Nera Vale (fictional)', totalPages: 288, publisher: 'Blue Stair Press (fictional)', publishedYear: 2017, description: 'A fictional archivist catalogs memories that only appear at dusk.' }, progress: { route: 'book-progress', body: { currentPage: 72, totalPages: 288, currentChapter: 5, totalChapters: 20 }, expected: { currentPage: 72, totalPages: 288, currentChapter: 5, totalChapters: 20 } } },
  { key: 'small-weather', category: 'books', title: 'A Field Guide to Small Weather', year: 2020, status: 'paused', rating: 6, tags: ['essays', 'nature'], notes: 'Paused after the chapter on rooftop clouds.', cover: '/demo-covers/small-weather.svg', details: { author: 'Tomas Reed (fictional)', totalPages: 176, publisher: 'Windowbox Editions (fictional)', publishedYear: 2020, description: 'Brief fictional essays about weather in overlooked city places.' }, progress: { route: 'book-progress', body: { currentPage: 44, totalPages: 176 }, expected: { currentPage: 44, totalPages: 176 } } },
  { key: 'blue-hour', category: 'series', title: 'The Blue Hour Workshop', year: 2023, status: 'in_progress', rating: 8, tags: ['craft', 'ensemble'], notes: 'A favorite detail so far: everyone fixes something different.', cover: '/demo-covers/blue-hour.svg', details: { totalSeasons: 2, totalEpisodes: 18, network: 'Lantern Channel (fictional)', showStatus: 'Ongoing example', description: 'A neighborhood repair shop takes on one unusual object each week.' }, progress: { route: 'series-progress', body: { season: 1, episode: 6 }, expected: { season: 1, episode: 6 } } },
  { key: 'quiet-platform', category: 'series', title: 'Last Stop, Quiet Platform', year: 2018, status: 'completed', rating: 7, tags: ['slow-burn', 'city'], notes: 'Compact episodes; the station setting carries the mood.', cover: '/demo-covers/quiet-platform.svg', details: { totalSeasons: 1, totalEpisodes: 8, network: 'Common Room (fictional)', showStatus: 'Complete example', description: 'Night-shift workers keep a nearly forgotten station welcoming.' } },
  { key: 'copper-garden', category: 'games', title: 'Copper Garden', year: 2022, status: 'in_progress', rating: 9, tags: ['puzzle', 'cozy'], notes: 'Taking time with the greenhouse puzzles; no rush to finish.', cover: '/demo-covers/copper-garden.svg', details: { platform: 'PC (fictional example)', playtime: 11, completionStatus: 'In progress' } },
  { key: 'night-ferry', category: 'games', title: 'Night Ferry Atlas', year: 2025, status: 'watchlist', tags: ['exploration', 'indie'], notes: 'Added to the list for its map-first structure.', cover: '/demo-covers/night-ferry.svg', details: { platform: 'Console (fictional example)', playtime: 0, completionStatus: 'Not started' } },
]

export const demoIdempotencyKey = (key: string) => `saga-demo-v1-${createHash('sha256').update(key).digest('hex')}`

export const CATEGORIES = [
  { key: 'anime',  label: 'Anime',  emoji: '✦', shortcut: 'a', description: 'Kitsu search, local episode progress, and ratings.', wip: false },
  { key: 'movies', label: 'Movies', emoji: '🎬', shortcut: 'm', description: 'Watchlist, ratings, rewatches, and notes.', wip: false },
  { key: 'books',  label: 'Books',  emoji: '📚', shortcut: 'b', description: 'Reading progress, ratings, rereads, and notes.', wip: false },
  { key: 'series', label: 'Series', emoji: '📺', shortcut: 's', description: 'Episode tracking, status, and thoughts.', wip: false },
  { key: 'games',  label: 'Games',  emoji: '🎮', shortcut: 'g', description: 'Platforms, playtime, ratings, and notes.', wip: false },
] as const

export type CategoryKey = typeof CATEGORIES[number]['key']

/** Map shortcut letter → category key. e.g. 'a' → 'anime' */
export const SHORTCUT_TO_CATEGORY: Record<string, CategoryKey> = {
  a: 'anime',
  m: 'movies',
  b: 'books',
  s: 'series',
  g: 'games',
}

export const PRIMARY_CATEGORIES = CATEGORIES.filter(category => !category.wip)
export const WIP_CATEGORIES = CATEGORIES.filter(category => category.wip)

export const STATUS_OPTIONS = [
  { value: '', label: 'All', shortLabel: 'All' },
  { value: 'queued', label: 'Watchlist', shortLabel: 'Queue' },
  { value: 'active', label: 'Active', shortLabel: 'Active' },
  { value: 'completed', label: 'Completed', shortLabel: 'Done' },
  { value: 'dropped', label: 'Dropped', shortLabel: 'Drop' },
  { value: 'paused', label: 'Paused', shortLabel: 'Pause' },
] as const

export const RATING_FILTER_OPTIONS = [
  { value: '', label: 'All' },
  { value: 'rated', label: 'Rated' },
  { value: 'unrated', label: 'Unrated' },
] as const

export const SORT_OPTIONS = [
  { value: 'createdAt', label: 'Newest' },
  { value: 'rating', label: 'Rating' },
  { value: 'title', label: 'A-Z' },
] as const

export function getCategoryMeta(key?: string | null) {
  return CATEGORIES.find(category => category.key === key)
}

export function getCategoryLabel(key?: string | null) {
  return getCategoryMeta(key)?.label ?? key ?? 'Items'
}

const CATEGORY_EMOJI: Record<string, string> = {
  movies: '🎬',
  books: '📚',
  series: '📺',
  anime: '🌀',
  games: '🎮',
}

export function getCategoryEmoji(key?: string | null) {
  return key ? (CATEGORY_EMOJI[key] ?? '📁') : '📁'
}

export type DetailField = { key: string; label: string; number?: boolean }

/** The metadata each category keeps, in the order "Edit details" and the About facts show it. */
export const DETAIL_FIELDS: Record<CategoryKey, DetailField[]> = {
  movies: [{ key: 'runtime', label: 'Runtime (minutes)', number: true }, { key: 'director', label: 'Director' }],
  series: [{ key: 'network', label: 'Network / platform' }, { key: 'airingStatus', label: 'Release status' }, { key: 'totalSeasons', label: 'Total seasons', number: true }, { key: 'totalEpisodes', label: 'Total episodes', number: true }],
  anime: [{ key: 'studio', label: 'Studio' }, { key: 'format', label: 'Type' }, { key: 'airingStatus', label: 'Airing status' }, { key: 'totalEpisodes', label: 'Total episodes', number: true }],
  books: [{ key: 'author', label: 'Author' }, { key: 'publisher', label: 'Publisher' }, { key: 'totalPages', label: 'Total pages', number: true }, { key: 'isbn', label: 'ISBN' }],
  games: [{ key: 'platform', label: 'Platform availability' }],
}

/** How "finishing" reads per category: "Watched twice" and its log button. */
export const COMPLETION_COPY: Record<CategoryKey, { done: string; log: string; none: string }> = {
  movies: { done: 'Watched', log: 'Log watch', none: 'No watches logged' },
  series: { done: 'Watched', log: 'Log watch', none: 'No watches logged' },
  anime: { done: 'Watched', log: 'Log watch', none: 'No watches logged' },
  books: { done: 'Read', log: 'Log read', none: 'No reads logged' },
  games: { done: 'Finished', log: 'Log finish', none: 'No finishes logged' },
}

export const PROVIDER_LABELS: Record<string, string> = { cinemeta: 'IMDb', tvmaze: 'TVmaze', kitsu: 'Kitsu', steam: 'Steam', openlibrary: 'Open Library' }

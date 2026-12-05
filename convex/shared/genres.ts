// The one genre vocabulary. Every write (provider, user edit, import, backfill) goes through
// `normalizeGenres`, so the gallery filter and Activity see one spelling per genre.

/** Lower-cased spelling → the name we keep. A name that is not listed is kept as typed. */
const ALIASES = new Map<string, string>(
  Object.entries({
    'science fiction': 'Sci-Fi',
    'science-fiction': 'Sci-Fi',
    'sci fi': 'Sci-Fi',
    scifi: 'Sci-Fi',
    'role-playing': 'RPG',
    'role playing': 'RPG',
    'role-playing game': 'RPG',
    'action rpg': 'RPG',
    'slice-of-life': 'Slice of Life',
    'school life': 'School',
    detective: 'Mystery',
    'detective fiction': 'Mystery',
    'mystery fiction': 'Mystery',
    'fantasy fiction': 'Fantasy',
    'historical fiction': 'History',
    historical: 'History',
    'horror fiction': 'Horror',
    'romance novel': 'Romance',
    romantic: 'Romance',
    'romantic comedy': 'Romance',
    suspense: 'Thriller',
    psychological: 'Psychological',
    biographical: 'Biography',
    sports: 'Sport',
    'action & adventure': 'Action',
    'action and adventure': 'Action',
    fps: 'Shooter',
    'first-person shooter': 'Shooter',
    'real-time strategy': 'Strategy',
    'turn-based strategy': 'Strategy',
    'puzzle-platform': 'Puzzle',
    'platform game': 'Platformer',
    platform: 'Platformer',
  }),
)

/** Not genres: store flags and release status that provider genre lists mix in. */
const DROPPED = new Set(['free to play', 'early access', 'indie', 'pending fansub tag'])

const MAX_GENRES = 50
const MAX_LENGTH = 100

/** Trimmed, aliased, de-duplicated genres in their given order. Non-strings and non-genres are dropped. */
export function normalizeGenres(values: unknown): string[] {
  if (!Array.isArray(values)) return []
  const seen = new Set<string>()
  const result: string[] = []
  for (const value of values) {
    if (typeof value !== 'string') continue
    const label = value.trim().replace(/\s+/g, ' ').slice(0, MAX_LENGTH)
    const key = label.toLowerCase()
    if (!label || DROPPED.has(key)) continue
    const genre = ALIASES.get(key) ?? label
    if (!seen.has(genre.toLowerCase())) {
      seen.add(genre.toLowerCase())
      result.push(genre)
    }
  }
  return result.slice(0, MAX_GENRES)
}

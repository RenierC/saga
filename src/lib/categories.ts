import { BookOpen, Clapperboard, Film, Gamepad2, Sparkles, type LucideIcon } from 'lucide-react'
import type { Category } from '@convex/shared/categories'

export type CategoryKey = Category
type DetailField = { key: string; label: string; number?: boolean }

type CategoryUI = {
  key: CategoryKey
  label: string
  emoji: string
  icon: LucideIcon
  /** The metadata the category keeps, in the order "Edit details" and the About facts show it. */
  fields: DetailField[]
  /** How "finishing" reads: the label for the count ("Watched") and its log button. */
  completion: { done: string; log: string }
}

const WATCHED = { done: 'Watched', log: 'Log watch' }

/** One entry per category, in the default navigation order. A category difference goes here, not in a copied component. */
export const CATEGORIES: CategoryUI[] = [
  {
    key: 'anime',
    label: 'Anime',
    emoji: '✦',
    icon: Sparkles,
    completion: WATCHED,
    fields: [
      { key: 'studio', label: 'Studio' },
      { key: 'format', label: 'Type' },
      { key: 'airingStatus', label: 'Airing status' },
      { key: 'totalEpisodes', label: 'Total episodes', number: true },
    ],
  },
  {
    key: 'movies',
    label: 'Movies',
    emoji: '🎬',
    icon: Film,
    completion: WATCHED,
    fields: [
      { key: 'runtime', label: 'Runtime (minutes)', number: true },
      { key: 'director', label: 'Director' },
    ],
  },
  {
    key: 'books',
    label: 'Books',
    emoji: '📚',
    icon: BookOpen,
    completion: { done: 'Read', log: 'Log read' },
    fields: [
      { key: 'author', label: 'Author' },
      { key: 'publisher', label: 'Publisher' },
      { key: 'totalPages', label: 'Total pages', number: true },
      { key: 'isbn', label: 'ISBN' },
    ],
  },
  {
    key: 'series',
    label: 'Series',
    emoji: '📺',
    icon: Clapperboard,
    completion: WATCHED,
    fields: [
      { key: 'network', label: 'Network / platform' },
      { key: 'airingStatus', label: 'Release status' },
      { key: 'totalSeasons', label: 'Total seasons', number: true },
      { key: 'totalEpisodes', label: 'Total episodes', number: true },
    ],
  },
  {
    key: 'games',
    label: 'Games',
    emoji: '🎮',
    icon: Gamepad2,
    completion: { done: 'Finished', log: 'Log finish' },
    fields: [{ key: 'platform', label: 'Platform availability' }],
  },
]

/** The platforms offered for a game when its provider lists none. */
export const PLATFORMS = [
  'PC',
  'PlayStation',
  'Xbox',
  'Nintendo Switch',
  'Game Boy',
  'Game Boy Color',
  'Game Boy Advance',
  'Steam Deck',
]

export function isCategory(key: unknown): key is CategoryKey {
  return CATEGORIES.some((category) => category.key === key)
}

export function categoryOf(key: CategoryKey): CategoryUI {
  return CATEGORIES.find((category) => category.key === key)!
}

export function getCategoryLabel(key?: string | null) {
  return isCategory(key) ? categoryOf(key).label : (key ?? 'Items')
}

/** A shelf is one category or `all`, the cross-category view. */
export type Shelf = CategoryKey | 'all'

export function isShelf(key: unknown): key is Shelf {
  return key === 'all' || isCategory(key)
}

export function getShelfLabel(shelf: Shelf) {
  return shelf === 'all' ? 'All' : categoryOf(shelf).label
}

/** The category a path starts with, if any (`/movies/abc` → movies). */
export function categoryOfPath(pathname: string): CategoryKey | undefined {
  const segment = pathname.split('/')[1]
  return isCategory(segment) ? segment : undefined
}

/** The shelf a path starts with (`/all`, `/movies/abc`), if any. */
export function shelfOfPath(pathname: string): Shelf | undefined {
  const segment = pathname.split('/')[1]
  return isShelf(segment) ? segment : undefined
}

export const PROVIDER_LABELS: Record<string, string> = {
  cinemeta: 'IMDb',
  tvmaze: 'TVmaze',
  kitsu: 'Kitsu',
  steam: 'Steam',
  wikidata: 'Wikidata',
  openlibrary: 'Open Library',
}

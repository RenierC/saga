import { BookOpen, Clapperboard, Film, Gamepad2, Sparkles, type LucideIcon } from 'lucide-react'
import {
  categoryFacts,
  isCategory,
  type Category,
  type DetailsOf,
  type CategoryWords,
  type FieldKey,
} from '@convex/shared/categories'
import type { Details } from '@convex/shared/details'

export { isCategory, type Category }

/** The keys of a category's fields whose value is a number (`runtime`, `totalPages`…). */
type NumberKey<C extends Category> = {
  [K in FieldKey<C>]-?: NonNullable<DetailsOf<C>[K]> extends number ? K : never
}[FieldKey<C>]

/** One details field: keyed by the category's own Details keys, so a wrong name or a wrong `number` fails to compile. */
type FieldOf<C extends Category> =
  | { key: NumberKey<C>; label: string; number: true }
  | { key: Exclude<FieldKey<C>, NumberKey<C>>; label: string; number?: never }
export type DetailField = { [C in Category]: FieldOf<C> }[Category]

type CategoryUI<C extends Category> = {
  key: C
  label: string
  icon: LucideIcon
  /** The details the category keeps, in the order "Edit details" and the About facts show it. */
  fields: FieldOf<C>[]
  /** How a cover sits in its 2:3 frame: game art comes in every shape, so it's shown whole. */
  coverFit: 'cover' | 'contain'
}

/** Presentation per category; what a category *is* (its progress, its words) is `categoryFacts` in convex/shared. */
const UI: { [C in Category]: CategoryUI<C> } = {
  anime: {
    key: 'anime',
    label: 'Anime',
    icon: Sparkles,
    coverFit: 'cover',
    fields: [
      { key: 'studio', label: 'Studio' },
      { key: 'format', label: 'Type' },
      { key: 'airingStatus', label: 'Airing status' },
      { key: 'totalEpisodes', label: 'Total episodes', number: true },
    ],
  },
  movies: {
    key: 'movies',
    label: 'Movies',
    icon: Film,
    coverFit: 'cover',
    fields: [
      { key: 'runtime', label: 'Runtime (minutes)', number: true },
      { key: 'director', label: 'Director' },
    ],
  },
  books: {
    key: 'books',
    label: 'Books',
    icon: BookOpen,
    coverFit: 'cover',
    fields: [
      { key: 'author', label: 'Author' },
      { key: 'publisher', label: 'Publisher' },
      { key: 'totalPages', label: 'Total pages', number: true },
      { key: 'isbn', label: 'ISBN' },
    ],
  },
  series: {
    key: 'series',
    label: 'Series',
    icon: Clapperboard,
    coverFit: 'cover',
    fields: [
      { key: 'network', label: 'Network / platform' },
      { key: 'airingStatus', label: 'Release status' },
      { key: 'totalSeasons', label: 'Total seasons', number: true },
      { key: 'totalEpisodes', label: 'Total episodes', number: true },
    ],
  },
  games: {
    key: 'games',
    label: 'Games',
    icon: Gamepad2,
    coverFit: 'contain',
    fields: [{ key: 'platform', label: 'Platform availability' }],
  },
}

/** One entry per category, in the default navigation order. A category difference goes here or in
 * `categoryFacts`, not in a copied component. */
export const CATEGORY_ORDER = ['anime', 'movies', 'books', 'series', 'games'] as const
export const CATEGORIES = CATEGORY_ORDER.map((key) => categoryOf(key))

/** A category as the web shows it: its presentation, its fields and its words. */
export type CategoryEntry = {
  key: Category
  label: string
  icon: LucideIcon
  fields: DetailField[]
  coverFit: 'cover' | 'contain'
  words: CategoryWords
}

export function categoryOf(key: Category): CategoryEntry {
  return { ...UI[key], words: categoryFacts(key).words }
}

/** The category's fields with what these details hold for each (undefined when unset), in display order. */
export function fieldValues(details: Details): { field: DetailField; value: string | number | undefined }[] {
  const stored: Partial<Record<string, string | number>> = details
  return categoryOf(details.category).fields.map((field) => ({ field, value: stored[field.key] }))
}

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

export function getCategoryLabel(key?: string | null) {
  return isCategory(key) ? categoryOf(key).label : (key ?? 'Items')
}

/** A shelf is one category or `all`, the cross-category view. */
export type Shelf = Category | 'all'

export function isShelf(key: unknown): key is Shelf {
  return key === 'all' || isCategory(key)
}

export function getShelfLabel(shelf: Shelf) {
  return shelf === 'all' ? 'All' : categoryOf(shelf).label
}

/** The category a path starts with, if any (`/movies/abc` → movies). */
export function categoryOfPath(pathname: string): Category | undefined {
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

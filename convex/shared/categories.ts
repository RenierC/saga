// What each category is, as data (ADR-0002): its kind of progress and its words. Server, web and the agent CLI read
// this table instead of branching on a category's name; the web adds only presentation (`src/lib/categories.ts`).
import { v, type Infer } from 'convex/values'
import type { details, progress } from '../schema'

export const CATEGORIES = ['anime', 'movies', 'series', 'books', 'games'] as const
export type Category = (typeof CATEGORIES)[number]
export const category = v.union(...CATEGORIES.map((c) => v.literal(c)))
export const isCategory = (value: unknown): value is Category => CATEGORIES.some((c) => c === value)

/** The details of one category (`Details` narrowed by its `category`). */
export type DetailsOf<C extends Category> = Extract<Infer<typeof details>, { category: C }>
/** The names of a category's own details fields (`runtime`, `author`, `platform`…). */
export type FieldKey<C extends Category> = Exclude<keyof DetailsOf<C>, 'category'>

type Facts = {
  /** What progress is (GLOSSARY): episodes marked in a viewing, a page, a play log, or none (finishes only). */
  progress: 'episodes' | 'page' | 'play' | 'none'
  /** Episodes come in seasons (series); otherwise one season (anime). */
  seasons: boolean
  /** Details fields the library search matches besides the title (a book's author). */
  searchedBy: string[]
  words: {
    /** Queued, in its words: "Watchlist". */
    queued: string
    /** Active, in its words: "Watching". */
    active: string
    /** The Count's label: "Watched" so many times. */
    count: string
    /** Logging one finish now. */
    logFinish: string
    /** The Revisit question's label. */
    revisit: string
    /** The verb you'd revisit with: "Would watch again". */
    verb: string
  }
}

export type CategoryWords = Facts['words']

const WATCH: CategoryWords = {
  queued: 'Watchlist',
  active: 'Watching',
  count: 'Watched',
  logFinish: 'Log watch',
  revisit: 'Rewatch',
  verb: 'watch',
}

const FACTS = {
  anime: { progress: 'episodes', seasons: false, searchedBy: [], words: WATCH },
  movies: { progress: 'none', seasons: false, searchedBy: [], words: WATCH },
  series: { progress: 'episodes', seasons: true, searchedBy: [], words: WATCH },
  books: {
    progress: 'page',
    seasons: false,
    searchedBy: ['author'],
    words: {
      queued: 'Reading list',
      active: 'Reading',
      count: 'Read',
      logFinish: 'Log read',
      revisit: 'Reread',
      verb: 'read',
    },
  },
  games: {
    progress: 'play',
    seasons: false,
    searchedBy: [],
    words: {
      queued: 'Backlog',
      active: 'Playing',
      count: 'Finished',
      logFinish: 'Log finish',
      revisit: 'Replay',
      verb: 'play',
    },
  },
} satisfies { [C in Category]: Facts & { searchedBy: FieldKey<C>[] } }

export const categoryFacts = (category: Category): Facts => FACTS[category]

/** Series and anime: progress is episodes, marked per viewing. */
export const isEpisodic = (category: Category) => FACTS[category].progress === 'episodes'

/** The stored progress a new item starts with (episodes live in `viewings`, so they store none). */
export function initialProgress(category: Category): Infer<typeof progress> {
  const kind = FACTS[category].progress
  return kind === 'page' ? { kind, page: 0 } : kind === 'play' ? { kind } : { kind: 'none' }
}

// Which providers there are, as data: the name stored in `items.source.provider`, the name people know it by, the
// categories it serves, and what it can do beyond search and lookup. Server, web and the agent CLI read this table
// instead of naming providers; the adapters themselves live in `convex/providers/`.
import { CATEGORIES, type Category } from './categories'

type Facts = {
  /** What the UI calls it: "IMDb" for Cinemeta's ids. */
  label: string
  categories: readonly Category[]
  /** Has an episode guide (names per episode) for the items it is the source of. */
  guide: boolean
}

export const PROVIDERS = {
  cinemeta: { label: 'IMDb', categories: ['movies'], guide: false },
  tvmaze: { label: 'TVmaze', categories: ['series'], guide: true },
  kitsu: { label: 'Kitsu', categories: ['anime'], guide: true },
  openlibrary: { label: 'Open Library', categories: ['books'], guide: false },
  wikidata: { label: 'Wikidata', categories: ['games'], guide: false },
  steam: { label: 'Steam', categories: ['games'], guide: false },
} as const satisfies Record<string, Facts>

export type ProviderName = keyof typeof PROVIDERS
/** The providers with an episode guide. */
export type GuideProvider = {
  [P in ProviderName]: (typeof PROVIDERS)[P]['guide'] extends true ? P : never
}[ProviderName]

const NAMES = Object.keys(PROVIDERS) as ProviderName[]

export const isProviderName = (value: unknown): value is ProviderName => NAMES.some((name) => name === value)

/** The name people know a provider by; an unknown one (an import's "rawg") as it is stored. */
export const providerLabel = (name: string) => (isProviderName(name) ? PROVIDERS[name].label : name)

/** A category's providers, in the table's order (games: Wikidata, then Steam). */
export const providersOf = (category: Category): ProviderName[] =>
  NAMES.filter((name) => (PROVIDERS[name].categories as readonly Category[]).includes(category))

/** Where a category's search looks, as the UI says it: "Wikidata or Steam". */
export const searchedAt = (category: Category) => providersOf(category).map(providerLabel).join(' or ')

/** Whether an item's source has an episode guide. */
export const hasGuide = <S extends { provider: string }>(
  source: S | null | undefined,
): source is S & { provider: GuideProvider } =>
  !!source && isProviderName(source.provider) && PROVIDERS[source.provider].guide

/** Every category with its providers, for help text: "movies cinemeta, …, games wikidata or steam". */
export const providerList = () => CATEGORIES.map((c) => `${c} ${providersOf(c).join(' or ')}`).join(', ')

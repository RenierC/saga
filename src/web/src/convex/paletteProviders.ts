import type { FunctionReturnType } from 'convex/server'
import { api } from '../../../../convex/_generated/api'

export type ProviderSelection =
  | { category: 'books'; row: FunctionReturnType<typeof api.books.providerSearch>[number] }
  | { category: 'anime'; row: FunctionReturnType<typeof api.animeProvider.search>[number] }
  | { category: 'movies'; row: FunctionReturnType<typeof api.movieProvider.search>[number] }
  | { category: 'series'; row: FunctionReturnType<typeof api.seriesProvider.search>[number] }
  | { category: 'games'; row: FunctionReturnType<typeof api.gameProvider.search>[number] }

export function providerHit(selection: ProviderSelection) {
  const { category, row } = selection
  const source = category === 'books' ? 'Open Library' : category === 'anime' ? 'Kitsu' : category === 'movies' ? 'Cinemeta' : category === 'series' ? 'TVmaze' : 'Steam'
  return {
    id: `${category}:${row.id}`, category, title: row.title,
    year: category === 'books' ? row.publishedYear ?? null : row.year,
    coverImage: category === 'books' ? null : row.posterUrl ?? null,
    subtitle: source,
  }
}

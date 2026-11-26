import { useAction, useMutation, useQuery } from 'convex/react'
import { api } from '../../../../convex/_generated/api'
import type { CategoryKey } from '@/lib/categories'
import type { ProviderSelection } from './paletteProviders'
import { useExpectedGeneration, withExpectedGeneration } from './restoreLifecycle'

export function usePaletteProviders(selections: ProviderSelection[]) {
  const expectedGeneration = useExpectedGeneration()
  const bookSearch = useAction(api.books.providerSearch)
  const animeSearch = useAction(api.animeProvider.search)
  const movieSearch = useAction(api.movieProvider.search)
  const seriesSearch = useAction(api.seriesProvider.search)
  const gameSearch = useAction(api.gameProvider.search)
  const bookCreate = useMutation(api.books.create)
  const animeCreate = useMutation(api.anime.create)
  const movieCreate = useMutation(api.movies.create)
  const seriesCreate = useMutation(api.series.create)
  const gameCreate = useMutation(api.games.create)
  const bookCover = useAction(api.bookCovers.loadProvider)
  const books = useQuery(api.books.providerMatches, { records: selections.flatMap(s => s.category === 'books' ? [{ provider: s.row.provider, id: s.row.id }] : []) })
  const anime = useQuery(api.anime.providerMatches, { ids: selections.flatMap(s => s.category === 'anime' ? [s.row.id] : []) })
  const movies = useQuery(api.movies.providerMatches, { ids: selections.flatMap(s => s.category === 'movies' ? [s.row.id] : []) })
  const series = useQuery(api.series.providerMatches, { ids: selections.flatMap(s => s.category === 'series' ? [s.row.id] : []) })
  const games = useQuery(api.games.providerMatches, { ids: selections.flatMap(s => s.category === 'games' ? [s.row.id] : []) })
  const matches = { books, anime, movies, series, games }
  async function search(category: CategoryKey, text: string): Promise<ProviderSelection[]> {
    switch (category) {
      case 'books': return (await bookSearch({ query: text })).map(row => ({ category, row }))
      case 'anime': return (await animeSearch({ text })).map(row => ({ category, row }))
      case 'movies': return (await movieSearch({ text })).map(row => ({ category, row }))
      case 'series': return (await seriesSearch({ text })).map(row => ({ category, row }))
      case 'games': return (await gameSearch({ text })).map(row => ({ category, row }))
    }
  }
  async function create(selection: ProviderSelection, intentId: string) {
    switch (selection.category) {
      case 'books': {
        const row = selection.row
        const result = await bookCreate(withExpectedGeneration({ title: row.title, author: row.author, ...(row.publishedYear === undefined ? {} : { publishedYear: row.publishedYear }), retryKey: intentId, source: { provider: row.provider, id: row.id, summary: row.summary, canonicalUrl: row.canonicalUrl, ...(row.coverId ? { coverId: row.coverId } : {}) } }, expectedGeneration))
        if (result.created) void bookCover({ id: result.id, retry: false }).catch(() => undefined)
        return result
      }
      case 'anime': { const row = selection.row; return animeCreate(withExpectedGeneration({ intentId, title: row.title, year: row.year, totalEpisodes: row.details.totalEpisodes, provider: { id: row.id, canonicalUrl: row.canonicalUrl, ...(row.posterUrl ? { posterUrl: row.posterUrl } : {}), details: row.details } }, expectedGeneration)) }
      case 'movies': { const row = selection.row; return movieCreate(withExpectedGeneration({ intentId, title: row.title, ...(row.year == null ? {} : { year: row.year }), provider: { id: row.id, ...(row.posterUrl ? { posterUrl: row.posterUrl } : {}) } }, expectedGeneration)) }
      case 'series': { const row = selection.row; return seriesCreate(withExpectedGeneration({ intentId, title: row.title, year: row.year, provider: { id: row.id, canonicalUrl: row.canonicalUrl, ...(row.posterUrl ? { posterUrl: row.posterUrl } : {}), details: row.details } }, expectedGeneration)) }
      case 'games': { const row = selection.row; return gameCreate(withExpectedGeneration({ intentId, title: row.title, year: row.year, provider: { id: row.id, canonicalUrl: row.canonicalUrl, ...(row.posterUrl ? { posterUrl: row.posterUrl } : {}), platform: row.platform, description: row.description, genres: row.genres } }, expectedGeneration)) }
    }
  }
  function match(selection: ProviderSelection) {
    if (selection.category === 'books') return matches.books?.find(row => row.id === selection.row.id && row.provider === selection.row.provider)?.itemId
    return matches[selection.category]?.find(row => row.id === selection.row.id)?.itemId
  }
  return { search, create, match }
}

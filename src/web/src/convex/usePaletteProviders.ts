import { useAction, useMutation, useQuery } from 'convex/react'
import { api } from '../../../../convex/_generated/api'
import { CATEGORIES, type CategoryKey } from '@/lib/categories'
import type { ProviderSelection } from './paletteProviders'

const openLibraryCover = (coverId: string | undefined) => coverId ? `https://covers.openlibrary.org/b/id/${coverId}-L.jpg` : null

export function usePaletteProviders(selections: ProviderSelection[]) {
  const booksSearch = useAction(api.openLibrary.search)
  const animeSearch = useAction(api.animeProvider.search)
  const moviesSearch = useAction(api.movieProvider.search)
  const seriesSearch = useAction(api.seriesProvider.search)
  const gamesSearch = useAction(api.gameProvider.search)
  const create = useMutation(api.items.create)
  // One library lookup per category (a fixed list, so the hooks never change order).
  const matches = CATEGORIES.map(({ key }) => useQuery(api.items.bySource, { category: key, sources: selections.filter(s => s.category === key).map(({ provider, id }) => ({ provider, id })) })) // eslint-disable-line react-hooks/rules-of-hooks

  async function search(category: CategoryKey, text: string): Promise<ProviderSelection[]> {
    switch (category) {
      case 'books': return (await booksSearch({ text })).map(row => ({ category, provider: row.provider, id: row.id, title: row.title, year: row.publishedYear ?? null, coverUrl: openLibraryCover(row.coverId), url: row.canonicalUrl, author: row.author }))
      case 'anime': return (await animeSearch({ text })).map(row => ({ category, provider: 'kitsu', id: row.id, title: row.title, year: row.year, coverUrl: row.posterUrl ?? null, url: row.canonicalUrl, ...(row.details.totalEpisodes === null ? {} : { totalEpisodes: row.details.totalEpisodes }) }))
      case 'movies': return (await moviesSearch({ text })).map(row => ({ category, provider: 'cinemeta', id: row.id, title: row.title, year: row.year, coverUrl: row.posterUrl ?? null, url: `https://www.imdb.com/title/${row.id}/` }))
      case 'series': return (await seriesSearch({ text })).map(row => ({ category, provider: 'tvmaze', id: row.id, title: row.title, year: row.year, coverUrl: row.posterUrl ?? null, url: row.canonicalUrl }))
      case 'games': return (await gamesSearch({ text })).map(row => ({ category, provider: 'steam', id: row.id, title: row.title, year: row.year, coverUrl: row.posterUrl ?? null, url: row.canonicalUrl }))
    }
  }
  function add(selection: ProviderSelection) {
    const { category, provider, id, title, year, coverUrl, url } = selection
    const details = category === 'books' && selection.author ? { category, author: selection.author } as const
      : category === 'anime' && selection.totalEpisodes ? { category, totalEpisodes: selection.totalEpisodes } as const
        : undefined
    return create({ category, title, year, source: { provider, id, ...(url ? { url } : {}) }, ...(coverUrl ? { coverUrl } : {}), ...(details ? { details } : {}) })
  }
  function match(selection: ProviderSelection) {
    return matches[CATEGORIES.findIndex(({ key }) => key === selection.category)]?.find(row => row.id === selection.id && row.provider === selection.provider)?.itemId
  }
  return { search, create: add, match }
}

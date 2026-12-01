import { useAction, useMutation, useQuery } from 'convex/react'
import { api } from '../../../../convex/_generated/api'
import { CATEGORIES, type CategoryKey } from '@/lib/categories'
import type { ProviderSelection } from './paletteProviders'

export function usePaletteProviders(selections: ProviderSelection[]) {
  const providerSearch = useAction(api.providers.index.search)
  const create = useMutation(api.items.create)
  // One library lookup per category (a fixed list, so the hooks never change order).
  const matches = CATEGORIES.map(({ key }) => useQuery(api.items.bySource, { category: key, sources: selections.filter(s => s.category === key).map(({ provider, id }) => ({ provider, id })) })) // eslint-disable-line react-hooks/rules-of-hooks

  async function search(category: CategoryKey, text: string): Promise<ProviderSelection[]> {
    return (await providerSearch({ category, text })).map(hit => ({ ...hit, category }))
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

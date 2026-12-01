import type { CategoryKey } from '@/lib/categories'
import { PROVIDER_LABELS } from '@/lib/categories'

/** A provider search result, in the one shape the palette shows and `items.create` takes. */
export type ProviderSelection = {
  category: CategoryKey; provider: string; id: string; title: string; year: number | null
  coverUrl: string | null; url: string | null; author?: string; totalEpisodes?: number
}

export function providerHit(selection: ProviderSelection) {
  return {
    id: `${selection.category}:${selection.id}`, category: selection.category, title: selection.title, year: selection.year,
    coverImage: selection.coverUrl, subtitle: PROVIDER_LABELS[selection.provider] ?? selection.provider,
  }
}

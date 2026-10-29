import type { CategoryKey } from '@/lib/categories'
import type { Mode, ResolverHit } from './primitives'

export type RecentLibraryItem = Pick<ResolverHit, 'id' | 'category' | 'title' | 'coverImage' | 'year' | 'status' | 'rating'> & { createdAt: string }

export function selectRecentLibraryItems(items: RecentLibraryItem[], categories: CategoryKey[], limit = 10): ResolverHit[] {
  return items
    .filter(item => categories.length === 0 || categories.includes(item.category))
    .slice()
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id))
    .slice(0, limit)
    .map(item => ({ ...item, jumpTarget: `/${item.category}/${item.id}` }))
}

export type BodyEntry =
  | { kind: 'row'; hit: ResolverHit; action: 'open' | 'add'; autoSelected: boolean }
  | { kind: 'empty'; message: string; hint: React.ReactNode }

interface BuildBodyParams {
  mode: Mode
  query: string
  libraryHits: ResolverHit[]
  recentHits?: ResolverHit[]
  resolverHits: ResolverHit[]
}

export function buildBody({ mode, query, libraryHits, recentHits = [], resolverHits }: BuildBodyParams): BodyEntry[] {
  if (mode === 'default') {
    const hits = query.trim() ? libraryHits : recentHits
    if (!query.trim() && !hits.length) return []
    if (!hits.length) return [{ kind: 'empty', message: 'No matches', hint: `Nothing in your library matching “${query}”.` }]
    return hits.map((hit, index) => ({ kind: 'row', hit, action: 'open', autoSelected: index === 0 }))
  }

  return resolverHits.map((hit, index) => ({ kind: 'row', hit, action: 'add', autoSelected: index === 0 }))
}

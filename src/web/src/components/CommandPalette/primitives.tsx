import type { CategoryKey } from '@/lib/categories'
export type { CategoryKey } from '@/lib/categories'

export type Mode = 'default' | 'add'
export type RowAction = 'open' | 'add'

export interface ResolverHit {
  id: string
  category: CategoryKey
  title: string
  year?: number | null
  rating?: number | null
  status?: string
  coverImage?: string | null
  snippet?: string | null
  subtitle?: string | null
  source?: string
  externalId?: string | null
  canonicalUrl?: string | null
  resolveTo?: string
  jumpTarget?: string
}

export interface PickedItem {
  title: string
  coverImage?: string | null
  category: string
  source?: string
  externalId?: string | null
  canonicalUrl?: string | null
  year?: number | null
  rating?: number | null
}

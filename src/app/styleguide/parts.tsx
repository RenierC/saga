import { useQuery } from 'convex/react'
import { api } from '@convex/_generated/api'
import type { CategoryKey } from '@/lib/categories'

/** Stand-in for a provider's platform list: the scratch games were imported without one. */
export const SAMPLE_PLATFORMS = 'PlayStation 4, PlayStation 5, Xbox One, Xbox Series X/S, Microsoft Windows'

export const SAMPLES = [
  { key: 'cod', title: 'Call of Duty: Modern Warfare II', category: 'games', why: 'long note' },
  { key: 'invincible', title: 'Invincible', category: 'series', why: 'episode tracker' },
  { key: 'arrival', title: 'Arrival', category: 'movies', why: 'short note' },
  { key: 'matrix', title: 'The Matrix', category: 'movies', why: 'no note, short history' },
  { key: 'frieren', title: 'Frieren', category: 'anime', why: 'no note' },
  { key: 'breaking', title: 'Breaking Bad', category: 'series', why: 'not started' },
] as const satisfies { key: string; title: string; category: CategoryKey; why: string }[]

export type SampleKey = (typeof SAMPLES)[number]['key']

/** A real item from the scratch library, found by its title. */
export function useSampleItem(key: SampleKey) {
  const sample = SAMPLES.find((entry) => entry.key === key) ?? SAMPLES[0]
  const rows = useQuery(api.runtime.paletteLibrary, { text: sample.title, categories: [sample.category] })
  const match = rows?.find((row) => row.title === sample.title) ?? rows?.[0]
  const item = useQuery(api.items.get, match ? { id: match.id } : 'skip')
  return rows === undefined || (match && item === undefined) ? undefined : (item ?? null)
}

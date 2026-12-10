import type { ReactNode } from 'react'
import type { FunctionReturnType } from 'convex/server'
import type { api } from '@convex/_generated/api'
import { categoryOf } from '@/lib/categories'
import { playtimeText } from '@/lib/format'

export type Fact = { label: string; value: ReactNode }

export type ItemDoc = NonNullable<FunctionReturnType<typeof api.items.get>>

/** Provider status words (Kitsu "finished", TVmaze "Running") as the page reads them. */
const AIRING: Record<string, string> = {
  finished: 'Finished airing',
  current: 'Airing',
  running: 'Airing',
  ended: 'Ended',
  upcoming: 'Upcoming',
  unreleased: 'Unreleased',
  tba: 'To be announced',
  'to be determined': 'To be announced',
  'in development': 'In development',
}

/** Provider values in lower case ("special", "windows, mac") get a capital at the display edge; anything already
 * cased ("iOS", "Denis Villeneuve") is left as it came. */
const capitalised = (text: string) =>
  text
    .split(', ')
    .map((part) => (part === part.toLowerCase() ? part.charAt(0).toUpperCase() + part.slice(1) : part))
    .join(', ')

function formatFact(key: string, value: unknown) {
  if (key === 'airingStatus' && typeof value === 'string')
    return AIRING[value.trim().toLowerCase()] ?? capitalised(value)
  if (key === 'runtime' && typeof value === 'number') return playtimeText(value)
  return typeof value === 'string' ? capitalised(value) : String(value)
}

/** The media facts an item shows: its category's stored fields, genres and the provider's rating. */
export function itemFacts(item: ItemDoc): Fact[] {
  const stored = item.details as Record<string, unknown>
  return [
    ...categoryOf(item.category)
      .fields.filter((field) => stored[field.key] !== undefined)
      .map((field) => ({
        label: field.label.replace(/ \(.*\)$/, ''),
        value: formatFact(field.key, stored[field.key]),
      })),
    ...(item.genres.length ? [{ label: 'Genres', value: capitalised(item.genres.join(', ')) }] : []),
    ...(item.providerRating
      ? [
          {
            label: `${item.providerRating.label} rating`,
            value: (
              <>
                <span className="text-primary">{item.providerRating.value.toFixed(1)}</span> / 10
              </>
            ),
          },
        ]
      : []),
  ]
}

import type { ReactNode } from 'react'
import type { FunctionReturnType } from 'convex/server'
import type { api } from '@convex/_generated/api'
import { categoryOf } from '@/lib/categories'

export type Fact = { label: string; value: ReactNode }

export type ItemDoc = NonNullable<FunctionReturnType<typeof api.items.get>>

function formatFact(key: string, value: unknown) {
  if (key === 'runtime' && typeof value === 'number') return `${Math.floor(value / 60)}h ${value % 60}m`
  return String(value)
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
    ...(item.genres.length ? [{ label: 'Genres', value: item.genres.join(', ') }] : []),
    ...(item.providerRating
      ? [
          {
            label: `${item.providerRating.label} rating`,
            value: (
              <>
                <strong className="font-semibold text-primary">{item.providerRating.value.toFixed(1)}</strong> / 10
              </>
            ),
          },
        ]
      : []),
  ]
}

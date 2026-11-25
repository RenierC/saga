/**
 * Library match utilities — cross-reference resolver hits against the
 * user's existing items so the palette can badge "✓ In your library"
 * and demote matches instead of letting the user double-add.
 *
 * Strategy: build a normalized lookup of every library item once
 * (`useAllItems()` returns them), then for each resolver hit check
 * the title + category. External-id matching would be more reliable
 * but requires a separate API call (`/api/external-ids/...`); for now
 * the title match is good enough — the user typically knows when they've
 * already added an item.
 */

import type { ResolverHit } from './primitives'
import type { RecentLibraryItem } from './data'

export interface LibraryMatch {
  /** The library item that matched. */
  item: RecentLibraryItem
}

function normalize(s: string): string {
  return s.toLowerCase().trim().replace(/[^\w\s]/g, '').replace(/\s+/g, ' ')
}

/**
 * Build a lookup map keyed by `${category}:${normalizedTitle}`.
 * First-seen wins. Same key collisions are rare (a user doesn't have two
 * items with the same normalized title in the same category) but if they
 * do, the first one is shown — the badge says "In your library" without
 * disambiguating which.
 */
export function buildLibraryLookup(items: RecentLibraryItem[]): Map<string, RecentLibraryItem> {
  const map = new Map<string, RecentLibraryItem>()
  for (const item of items) {
    const key = `${item.category}:${normalize(item.title)}`
    if (!map.has(key)) map.set(key, item)
  }
  return map
}

/**
 * Find the library item that matches a resolver hit.
 * Returns null if the user hasn't added it yet.
 */
export function findLibraryMatch(
  hit: ResolverHit,
  lookup: Map<string, RecentLibraryItem>,
): RecentLibraryItem | null {
  const key = `${hit.category}:${normalize(hit.title)}`
  return lookup.get(key) ?? null
}

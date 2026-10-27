/**
 * Shared types + helpers for the unified command palette.
 *
 * Single source of truth for:
 *  - prefix detection (+, >)
 *  - visible-input computation (chip absorbs the prefix character)
 *  - the row action enum (open / add / jump)
 *  - category shortcut lookup
 *
 * These run in every render — keep them pure, no React, no DOM.
 */

// Re-export CATEGORIES and SHORTCUT_TO_CATEGORY from the canonical source.
// Consumers should import from '@/lib/categories' directly when possible.
import { CATEGORIES, SHORTCUT_TO_CATEGORY, type CategoryKey } from '@/lib/categories'

export { CATEGORIES, SHORTCUT_TO_CATEGORY, type CategoryKey }

export type Mode = 'idle' | 'default' | 'add' | 'jump'

export type RowAction = 'open' | 'add' | 'jump'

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

export interface PageHit {
  id: string
  category?: CategoryKey
  title: string
  sub: string
  navigateTo: string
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

// (imports already at top of file)

/**
 * Test whether `typed` is a candidate prefix for any category key. Used by
 * the auto-lock effect: when the user finishes typing a full category name
 * (`+ anime`), lock it without needing Enter.
 */
export function findExactCategory(typed: string): CategoryKey | null {
  const trimmed = typed.trim().toLowerCase()
  if (!trimmed) return null
  if (/\s/.test(trimmed)) return null
  const matched = CATEGORIES.find(c => c.key === trimmed)
  return matched?.key ?? null
}

/** Parse the prefix off the query. Returns null when no prefix. */
export function stripPrefix(q: string): { prefix: string | null; rest: string } {
  const trimmed = q.trimStart()
  if (trimmed.startsWith('+')) {
    const after = trimmed.slice(1).trimStart()
    return { prefix: '+', rest: after }
  }
  if (trimmed.startsWith('>')) {
    const after = trimmed.slice(1).trimStart()
    return { prefix: '>', rest: after }
  }
  return { prefix: null, rest: trimmed }
}

/**
 * Compute the typeahead query that filters the category picker in add mode.
 *
 * Input:   "+ m"        → "m"      (only Movies in picker)
 * Input:   "+ ani"      → "ani"    (only Anime in picker)
 * Input:   "+ "         → ""       (all categories)
 * Input:   "+ chainsaw" → "chainsaw" (no picker; we are in resolver-search mode)
 *
 * The picker stays open as long as the typed text is a candidate prefix for
 * a category name. The moment the user types a space (or characters that no
 * category starts with), the picker collapses and we fall through to the
 * resolver fan-out search.
 *
 * Returns null when the picker should NOT be open — caller switches to
 * resolver search instead.
 */
export function pickerFilter(rest: string): string | null {
  // No rest, or rest starts with whitespace — picker with all categories.
  const trimmed = rest.trimStart()
  if (!trimmed) return ''
  // If the user has typed a space anywhere in rest, they are no longer
  // trying to filter the picker — they are typing a search query.
  if (/\s/.test(rest)) return null
  // Otherwise treat the whole thing as a prefix filter.
  return trimmed.toLowerCase()
}

/** Compute the string the input box should display. The chip IS the prefix. */
export function visibleInput(query: string): string {
  const { prefix, rest } = stripPrefix(query)
  if (!prefix) return query
  return rest
}

/** Re-attach prefix when the user types into the input that holds a chip. */
export function reattachPrefix(prefix: string | null, typed: string): string {
  if (prefix) {
    return typed.trim() ? `${prefix} ${typed}` : prefix
  }
  if (typed.startsWith('+')) {
    const rest = typed.slice(1).trimStart()
    return rest ? `+ ${rest}` : '+'
  }
  if (typed.startsWith('>')) {
    const rest = typed.slice(1).trimStart()
    return rest ? `> ${rest}` : '>'
  }
  return typed
}

/**
 * Parse a `:` scope prefix from the query rest.
 * Returns:
 *   { scoped: true, category: 'anime' }  — full word, lock immediately
 *   { scoped: true, partial: 'a' }       — partial, show suggestions
 *   { scoped: true }                    — bare `:`, show all picker
 *   { scoped: false }                   — not a scope expression
 */
export function parseScopePrefix(rest: string): {
  scoped: boolean
  category?: CategoryKey
  partial?: string
} {
  const trimmed = rest.trimStart()
  if (!trimmed.startsWith(':')) return { scoped: false }
  const after = trimmed.slice(1)
  if (!after) return { scoped: true }
  if (/\s/.test(after)) return { scoped: false }
  const lower = after.toLowerCase()
  const exact = CATEGORIES.find(c => c.key === lower)
  if (exact) return { scoped: true, category: exact.key }
  const matches = CATEGORIES.filter(c => c.key.startsWith(lower))
  if (matches.length > 0) return { scoped: true, partial: lower }
  return { scoped: true }
}

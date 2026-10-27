/**
 * Pure builder — given the current mode + query, returns the body content
 * (rows + section labels + empty state). React-free; safe to call inside
 * a useMemo.
 *
 * Single source of truth for "what does this dialog contain right now?".
 * Side-effect-free. UI components consume the output verbatim.
 */

import type { Mode, PageHit, ResolverHit, CategoryKey } from './primitives'
import { CATEGORIES } from '@/lib/categories'

export type BodyEntry =
  | { kind: 'meta'; prefix: '+' | '>'; title: string; sub: string; hint: string; autoSelect: boolean }
  | { kind: 'section-label'; text: string; hint?: string }
  | { kind: 'row'; hit: ResolverHit; action: 'open' | 'add'; autoSelected: boolean }
  | { kind: 'page'; hit: PageHit; autoSelected: boolean }
  | { kind: 'empty'; message: string; hint: React.ReactNode }
  /** A single selectable category tile in the picker grid. */
  | { kind: 'category-tile'; category: CategoryKey; emoji: string; label: string; autoSelected: boolean }

interface BuildBodyParams {
  mode: Mode
  query: string
  libraryHits: ResolverHit[]
  resolverHits: ResolverHit[]
  pageHits: PageHit[]
  /**
   * Add mode shows the category picker when the user typed `+` (or just
   * opened in add mode). When `pickerQuery` is set, only categories whose
   * key/label starts with that prefix are shown.
   */
  showCategoryPicker?: boolean
  /** Typeahead query that filters the visible picker tiles. */
  pickerQuery?: string | null
  /**
   * Add mode: the user has typed a full category name (`+ anime`) and it
   * was locked. Used to show a "locked" chip row.
   */
  lockedCategories?: CategoryKey[]
}

export function buildBody({
  mode,
  query,
  libraryHits,
  resolverHits,
  pageHits,
  showCategoryPicker,
  pickerQuery,
  lockedCategories: _lockedCategories = [],
}: BuildBodyParams): BodyEntry[] {
  const items: BodyEntry[] = []
  const q = query.trim()
  const { rest } = stripPrefix(q)

  // ── 1. Idle: show the two verbs so mouse users can discover them
  if (mode === 'idle') {
    items.push({ kind: 'section-label', text: 'Verbs', hint: 'click or type a prefix' })
    items.push({ kind: 'meta', prefix: '+', title: 'Add to your library', sub: 'Search resolvers · pick a category', hint: 'click or type +', autoSelect: false })
    items.push({ kind: 'meta', prefix: '>', title: 'Jump to a page',       sub: 'Analytics / Watchlist / Recently added',           hint: 'click or type >', autoSelect: false })
    return items
  }

  // ── 2. Default (library) mode
  if (mode === 'default') {
    libraryHits.forEach((l, i) => {
      items.push({ kind: 'row', hit: l, action: 'open', autoSelected: i === 0 })
    })
    if (items.length === 0) {
      items.push({
        kind: 'empty',
        message: 'No matches',
        hint: `Nothing in your library matching "${query}". Type + to search the resolver instead.`,
      })
    }
    return items
  }

  // ── 3. Add mode
  if (mode === 'add') {
    // Picker is the typeahead filter view: just opened, or user is typing
    // letters that filter the category list. Picker is suppressed once a
    // category is locked.
    if (showCategoryPicker) {
      const q = (pickerQuery ?? '').toLowerCase()
      const categories = CATEGORIES.filter(category => !category.wip)
      const matches = q
        ? categories.filter(c =>
            c.key.toLowerCase().startsWith(q) || c.label.toLowerCase().startsWith(q),
          )
        : categories

      if (matches.length === 0) {
        items.push({
          kind: 'empty',
          message: 'No categories match',
          hint: 'Press Esc to clear the filter, or type a search query.',
        })
        return items
      }

      items.push({
        kind: 'section-label',
        text: q ? 'Matching categories' : 'Categories',
        hint: q ? `type to filter · ${matches.length} match${matches.length === 1 ? '' : 'es'}` : '↵ to lock · or keep typing',
      })
      matches.forEach((cat, i) => {
        items.push({
          kind: 'category-tile',
          category: cat.key,
          emoji: cat.emoji,
          label: cat.label,
          autoSelected: i === 0,
        })
      })
      return items
    }

    // Resolver hits grouped by category
    const grouped: Record<string, ResolverHit[]> = {}
    for (const r of resolverHits) {
      const c = r.category || 'other'
      ;(grouped[c] ??= []).push(r)
    }
    const order = Object.keys(grouped).sort()
    let total = 0
    for (const cat of order) {
      const list = grouped[cat]
      items.push({
        kind: 'section-label',
        text: cap(cat),
        hint: `${list.length} match${list.length === 1 ? '' : 'es'}`,
      })
      for (const r of list) {
        items.push({ kind: 'row', hit: r, action: 'add', autoSelected: total === 0 })
        total += 1
      }
    }
    if (total === 0 && rest.length > 0) {
      items.push({
        kind: 'empty',
        message: 'No matches in any resolver',
        hint: 'Try a different title or press ↵ to enter manually.',
      })
    }
    return items
  }

  // ── 4. Jump mode
  if (mode === 'jump') {
    pageHits.forEach((p, i) => {
      items.push({ kind: 'page', hit: p, autoSelected: i === 0 })
    })
    if (items.length === 0) {
      items.push({
        kind: 'empty',
        message: 'No pages match',
        hint: 'Try typing a page name like "analytics".',
      })
    }
    return items
  }

  return items
}

function cap(s: string): string {
  if (!s) return s
  return s[0].toUpperCase() + s.slice(1)
}

function stripPrefix(q: string): { prefix: string | null; rest: string } {
  const trimmed = q.trimStart()
  if (trimmed.startsWith('+')) return { prefix: '+', rest: trimmed.slice(1).trimStart() }
  if (trimmed.startsWith('>')) return { prefix: '>', rest: trimmed.slice(1).trimStart() }
  return { prefix: null, rest: trimmed }
}

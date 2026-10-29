/**
 * Search Service
 *
 * Full-text search across item titles using SQLite FTS5 (primary) with a
 * LIKE-based fallback pass to bridge hyphenated/punctuation variants.
 *
 * Algorithm:
 * 1. Always run FTS5 pass (if tokens exist) — BM25 ranked, with snippets
 * 2. Always run LIKE pass — supplements FTS5 for hyphenated/punctuation variants
 * 3. Merge, sort by _score ascending (lower = more relevant), limit 20
 * 4. Optionally filter by category
 *
 * SQLite raw access is delegated to SearchRepository; this service handles
 * tokenization, scoring, merging, and category filtering only.
 */

import { searchRepository } from '../repositories/searchRepository'
import type { LikeSearchRow } from '../repositories/searchRepository'
import type { SearchResult } from '@saga/shared/types/api'
import type { Category, Status } from '@saga/shared/types/domain'

type RawSearchResult = {
  id: string
  title: string
  category: Category
  coverImage: string | null
  rating: number | null
  status: Status
  year: number | null
  snippet: string | null
  _score: number
}

export class SearchService {
  /**
   * Tokenize for FTS5: split on word boundaries, lowercase, drop empties.
   * Tokens are NOT quoted — "spider"* matches one token; spider* also matches.
   */
  private tokenize(query: string): string[] {
    return query
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean)
  }

  /**
   * Build an unquoted per-token prefix query for FTS5.
   * e.g. ["spider", "man"] → "spider* AND man*"
   */
  private buildFtsQuery(tokens: string[]): string {
    return tokens.map(t => `${t}*`).join(' AND ')
  }

  /**
   * Snippet synthesizer for LIKE results. Finds the first match of `needle`
   * (case-insensitive) inside `title` and wraps it in <mark>.
   * Falls back to null if no match found.
   */
  private makeSnippet(title: string, searchTerm: string, tokens: string[]): string | null {
    if (!title || !searchTerm) return null
    const lower = title.toLowerCase()
    const candidates = [searchTerm, ...tokens].filter(Boolean)
    for (const cand of candidates) {
      const i = lower.indexOf(cand.toLowerCase())
      if (i < 0) continue
      const start = Math.max(0, i - 10)
      const end = Math.min(title.length, i + cand.length + 15)
      const slice = title.slice(start, end)
      const matchStartInSlice = i - start
      const matchEndInSlice = matchStartInSlice + cand.length
      const before = slice.slice(0, matchStartInSlice)
      const hit = slice.slice(matchStartInSlice, matchEndInSlice)
      const after = slice.slice(matchEndInSlice)
      return `${start > 0 ? '…' : ''}${before}<mark>${hit}</mark>${after}${end < title.length ? '…' : ''}`
    }
    return null
  }

  /**
   * Search items by title.
   */
  async search(query: string, category?: Category, categories?: Category[]): Promise<SearchResult[]> {
    if (!query.trim()) return []

    const searchTerm = query.trim()
    const tokens = this.tokenize(searchTerm)
    const seen = new Map<string, RawSearchResult>()
    // When both wire forms are supplied, the multi-category scope is authoritative.
    const categoryScope = categories?.length ? categories : category ? [category] : undefined

    // ── FTS5 pass — always runs when there are tokens ───────────────────────
    if (tokens.length) {
      const ftsQuery = this.buildFtsQuery(tokens)
      try {
        const ftsRows = await searchRepository.ftsSearch(ftsQuery, categoryScope)
        for (const row of ftsRows) seen.set(row.id, row)
      } catch (e) {
        console.warn('[search] FTS error:', e instanceof Error ? e.message : e)
      }
    }

    // ── LIKE pass — always runs, supplements FTS5 ─────────────────────────
    const strip = (s: string) => s.replace(/[-_.''"`]+/g, '').toLowerCase()
    const strippedQuery = strip(searchTerm)

    if (strippedQuery) {
      try {
        const likeRows: LikeSearchRow[] = await searchRepository.likeSearch(strippedQuery, categoryScope)
        for (const row of likeRows) {
          if (seen.has(row.id)) continue
          // LIKE results: position-based scoring offset to always rank below FTS
          const prefixBonus = row._pos === 1 ? 0 : 100
          const score = 1000 + prefixBonus + row._pos
          seen.set(row.id, {
            id: row.id,
            title: row.title,
            category: row.category,
            coverImage: row.coverImage,
            rating: row.rating,
            status: row.status,
            year: row.year ?? null,
            snippet: this.makeSnippet(row.title, searchTerm, tokens),
            _score: score,
          })
        }
      } catch (e) {
        console.warn('[search] LIKE error:', e instanceof Error ? e.message : e)
      }
    }

    // Merge, sort, strip internal score, limit 20
    return Array.from(seen.values())
      .sort((a, b) => a._score - b._score)
      .slice(0, 20)
      .map(({ _score: _s, ...rest }) => rest)
  }
}

export const searchService = new SearchService()

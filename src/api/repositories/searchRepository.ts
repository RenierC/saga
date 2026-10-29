/**
 * Search Repository
 *
 * Low-level SQLite access for item search: FTS5 full-text pass and LIKE
 * fallback pass. All raw rows are parsed through Zod at runtime before
 * returning — no `as`-casts on sqlite results.
 *
 * The service layer (`searchService.ts`) owns tokenization, snippet synthesis,
 * scoring, merging, and category filtering.
 */

import { sqlite } from '../../db/index'
import { z } from 'zod'
import { CategoryEnum, StatusEnum } from '@saga/shared/types/api'

// ─── Row schemas ───────────────────────────────────────────────────────────────

const BaseSearchRowSchema = z.object({
  id: z.string(),
  title: z.string(),
  category: CategoryEnum,
  coverImage: z.string().nullable(),
  rating: z.number().nullable(),
  status: StatusEnum,
  year: z.number().nullable(),
})

const FtsSearchRowSchema = BaseSearchRowSchema.extend({
  snippet: z.string().nullable(),
  _score: z.number(),
})

const LikeSearchRowSchema = BaseSearchRowSchema.extend({
  _pos: z.number(),
})

export type FtsSearchRow = z.infer<typeof FtsSearchRowSchema>
export type LikeSearchRow = z.infer<typeof LikeSearchRowSchema>

// ─── Repository ───────────────────────────────────────────────────────────────

export class SearchRepository {
  /**
   * Run the FTS5 pass and return parsed rows.
   * Returns an empty array if tokens are empty or FTS throws.
   */
  async ftsSearch(ftsQuery: string, categories?: string[]): Promise<FtsSearchRow[]> {
    if (!ftsQuery.trim()) return []

    const stmt = sqlite.prepare(`
      SELECT items.id AS id,
             items.title AS title,
             items.category AS category,
             items.cover_image AS coverImage,
             items.rating AS rating,
             items.status AS status,
             items.year AS year,
             bm25(items_fts) AS _score,
             snippet(items_fts, 1, '<mark>', '</mark>', '...', 12) AS snippet
      FROM items_fts
      JOIN items ON items.id = items_fts.id
      WHERE items_fts MATCH ? AND items.category IN ('movies', 'books', 'series', 'anime', 'games')
        AND (? IS NULL OR items.category IN (SELECT value FROM json_each(?)))
      ORDER BY rank
      LIMIT 40
    `)

    const categoryJson = categories?.length ? JSON.stringify(categories) : null
    const raw = stmt.all(ftsQuery, categoryJson, categoryJson)
    const parsed = z.array(FtsSearchRowSchema).safeParse(raw)
    if (!parsed.success) {
      console.warn('[search] FTS row parse error:', parsed.error.message)
      return []
    }
    return parsed.data
  }

  /**
   * Run the LIKE pass and return parsed rows.
   * Uses INSTR for positional scoring.
   */
  async likeSearch(strippedQuery: string, categories?: string[]): Promise<LikeSearchRow[]> {
    if (!strippedQuery) return []

    const pattern = `%${strippedQuery}%`
    const stmt = sqlite.prepare(`
      SELECT id, title, category, cover_image AS coverImage,
             rating, status, year,
             INSTR(LOWER(title), ?) AS _pos
      FROM items
      WHERE category IN ('movies', 'books', 'series', 'anime', 'games')
        AND (? IS NULL OR category IN (SELECT value FROM json_each(?)))
        AND (REPLACE(LOWER(normalized_title), '-', '') LIKE ?
         OR LOWER(REPLACE(REPLACE(REPLACE(title, '-', ''), '_', ''), '.', '')) LIKE ?)
      ORDER BY _pos ASC
      LIMIT 40
    `)

    const categoryJson = categories?.length ? JSON.stringify(categories) : null
    const raw = stmt.all(strippedQuery, categoryJson, categoryJson, pattern, pattern)
    const parsed = z.array(LikeSearchRowSchema).safeParse(raw)
    if (!parsed.success) {
      console.warn('[search] LIKE row parse error:', parsed.error.message)
      return []
    }
    return parsed.data
  }
}

export const searchRepository = new SearchRepository()

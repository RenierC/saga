// Genre backfill: one page of items per call. Items with no genres get them from their provider source;
// nothing else on the item is read for writing. Safe to run on any library and to repeat.
import { internal } from './_generated/api'
import type { ActionCtx } from './_generated/server'
import type { Category } from './shared/categories'
import type { ProviderDetails } from './providers/types'

type Ctx = Pick<ActionCtx, 'runQuery' | 'runMutation'>

export type BackfillRow = {
  title: string
  category: Category
  /** Had genres before this page ran. */
  before: boolean
  /** Has genres now. */
  after: boolean
  /** Why it is still empty. */
  reason?: string
}

export async function backfillPage(
  ctx: Ctx,
  lookup: (provider: string, id: string) => Promise<ProviderDetails | null> | undefined,
  cursor: string | null,
  numItems = 25,
): Promise<{ cursor: string; done: boolean; rows: BackfillRow[] }> {
  const page = await ctx.runQuery(internal.items.genreBatch, { cursor, numItems })
  const rows: BackfillRow[] = []
  for (const item of page.items) {
    const { title, category } = item
    if (item.hasGenres) {
      rows.push({ title, category, before: true, after: true })
      continue
    }
    const empty = (reason: string) => rows.push({ title, category, before: false, after: false, reason })
    if (!item.source) {
      empty('no provider source')
      continue
    }
    const found = lookup(item.source.provider, item.source.id)
    if (!found) {
      empty(`unknown provider "${item.source.provider}"`)
      continue
    }
    try {
      const genres = (await found)?.genres ?? []
      if (genres.length && (await ctx.runMutation(internal.items.fillGenres, { id: item.id, genres })))
        rows.push({ title, category, before: false, after: true })
      else empty('the provider lists none')
    } catch (error) {
      empty(`lookup failed: ${error instanceof Error ? error.message : 'unknown error'}`)
    }
  }
  return { cursor: page.cursor, done: page.done, rows }
}

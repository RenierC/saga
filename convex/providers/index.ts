// The providers seam: one search action for the palette, one details fill from the source after an item is added,
// and the TVmaze episode guide. Everything provider-specific lives in the sibling files.
import { v } from 'convex/values'
import { internal } from '../_generated/api'
import { action, internalAction } from '../_generated/server'
import { category, type Category } from '../shared/categories'
import { backfillPage } from '../genreBackfill'
import { createCinemeta } from './cinemeta'
import { searchGames } from './games'
import { createKitsu } from './kitsu'
import { createOpenLibrary } from './openLibrary'
import { createSteam } from './steam'
import { createTvmaze } from './tvmaze'
import type { Source } from '../shared/sources'
import * as valid from '../shared/validators'
import type { Hit, Provider } from './types'
import { createWikidata } from './wikidata'
import type { Guide } from './tvmaze'

const cinemeta = createCinemeta()
const tvmaze = createTvmaze()
const kitsu = createKitsu()
const steam = createSteam()
const wikidata = createWikidata()
const openLibrary = createOpenLibrary()

/** What each category's search runs. Games ask Wikidata and Steam together. */
const SEARCH: Record<Category, (text: string) => Promise<Hit[]>> = {
  movies: (text) => cinemeta.search(text),
  series: (text) => tvmaze.search(text),
  anime: (text) => kitsu.search(text),
  games: (text) => searchGames(text, { wikidata, steam }),
  books: (text) => openLibrary.search(text),
}
/** Providers by the name stored in `items.source.provider`. */
const BY_NAME: Record<string, Provider> = { cinemeta, tvmaze, kitsu, steam, wikidata, openlibrary: openLibrary }

/** A provider's failure, as a sentence for the person (`valid.fail`). */
function failure(error: unknown, fallback: string): never {
  valid.fail(error instanceof Error ? error.message : fallback)
}

/** Search the category's provider. Failures reach the UI as a readable message. */
export const search = action({
  args: { category, text: v.string() },
  handler: async (_ctx, { category, text }) => {
    try {
      return await SEARCH[category](text)
    } catch (error) {
      failure(error, 'Search could not complete')
    }
  },
})

/** One result's full details, for the preview in "Find on a provider" (search hits carry only a title, year and
 * cover, and Wikidata's not even a cover). Null when the provider no longer has it. */
export const lookup = action({
  args: { provider: v.string(), id: v.string() },
  handler: async (_ctx, { provider, id }) => {
    const source = BY_NAME[provider]
    if (!source || !id || id.length > 200) valid.fail('Unknown provider result')
    try {
      return await source.lookup(id)
    } catch (error) {
      failure(error, 'Lookup could not complete')
    }
  },
})

/** Runs once after an item with a provider source is added. Fills only what is still empty. */
export const fillFromSource = internalAction({
  args: { itemId: v.id('items') },
  handler: async (ctx, { itemId }): Promise<void> => {
    const source: Source | null = await ctx.runQuery(internal.items.sourceOf, { id: itemId })
    const provider = source && BY_NAME[source.provider]
    if (!source || !provider) return
    const found = await provider.lookup(source.id)
    if (found) await ctx.runMutation(internal.items.fillDetails, { id: itemId, found })
  },
})

/** "Refresh details" on a linked item: looks its source up again and fills only what is still empty. Returns the
 * fields filled (empty when nothing was missing) and writes one History event when there are any. Null when no
 * provider here can refresh it (no source, or one that came from an import such as RAWG): the caller searches. */
export const refresh = action({
  args: { itemId: v.id('items') },
  handler: async (ctx, { itemId }): Promise<string[] | null> => {
    const source: Source | null = await ctx.runQuery(internal.items.sourceOf, { id: itemId })
    const provider = source && BY_NAME[source.provider]
    if (!source || !provider) return null
    let found
    try {
      found = await provider.lookup(source.id)
    } catch (error) {
      failure(error, 'Refresh could not complete')
    }
    if (!found) valid.fail('The provider no longer lists this')
    return ctx.runMutation(internal.items.refreshDetails, { id: itemId, found })
  },
})

/** One page of the genre backfill; `scripts/backfill-genres.ts` loops it. Only fills items with no genres. */
export const backfillGenres = internalAction({
  args: { cursor: v.union(v.string(), v.null()) },
  handler: (ctx, { cursor }) => backfillPage(ctx, (provider, id) => BY_NAME[provider]?.lookup(id), cursor),
})

/** Seasons and episode names for a series added from TVmaze. */
export const guide = action({
  args: { itemId: v.id('items') },
  handler: async (ctx, { itemId }): Promise<Guide> => {
    const source: Source | null = await ctx.runQuery(internal.items.sourceOf, { id: itemId })
    if (source?.provider !== 'tvmaze') valid.fail('This series has no TVmaze guide')
    try {
      return await tvmaze.guide(source.id)
    } catch (error) {
      failure(error, 'TVmaze guide failed')
    }
  },
})

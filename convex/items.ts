import { paginationOptsValidator } from 'convex/server'
import { v } from 'convex/values'
import { internalMutation, internalQuery, mutation, query } from './_generated/server'
import { details } from './schema'
import { category } from './shared/categories'
import { status } from './shared/status'
import * as items from './model/items'
import * as itemDetails from './model/details'
import * as shelf from './model/shelf'
import * as palette from './model/palette'
import * as covers from './model/covers'

const source = v.object({ provider: v.string(), id: v.string(), url: v.optional(v.string()) })
/** What a provider lookup can fill (`providers/types.ts` → ProviderDetails). */
const providerDetails = {
  url: v.optional(v.string()),
  year: v.optional(v.number()),
  description: v.optional(v.string()),
  genres: v.optional(v.array(v.string())),
  coverUrl: v.optional(v.string()),
  details: v.optional(details),
  providerRating: v.optional(v.object({ label: v.string(), value: v.number() })),
}

const shelfArgs = {
  category: v.optional(category), // absent = the All shelf
  exclude: v.optional(v.array(category)),
  status: v.optional(status),
  genre: v.optional(v.string()),
  revisit: v.optional(v.boolean()),
}

/** A shelf (one category, or All) filtered by status, genre and revisit, ordered by an index. */
export const browse = query({
  args: { ...shelfArgs, sort: v.optional(shelf.browseSort), paginationOpts: paginationOptsValidator },
  handler: (ctx, args) => shelf.browse(ctx, args),
})

/** Counts and genres for the shelf's controls. */
export const browseFacets = query({
  args: shelfArgs,
  handler: (ctx, args) => shelf.browseFacets(ctx, args),
})

export const get = query({
  args: { id: v.string() },
  handler: async (ctx, { id }) => {
    const itemId = ctx.db.normalizeId('items', id)
    const item = itemId ? await items.getItem(ctx, itemId) : null
    return item ? await items.toDetail(ctx, item) : null
  },
})

/** Which provider results are already in the library. */
export const bySource = query({
  args: { category: category, sources: v.array(v.object({ provider: v.string(), id: v.string() })) },
  handler: (ctx, args) => palette.bySource(ctx, args),
})

export const create = mutation({
  args: {
    category: category,
    title: v.string(),
    year: v.optional(v.union(v.number(), v.null())),
    status: v.optional(status),
    note: v.optional(v.string()),
    source: v.optional(source),
    coverUrl: v.optional(v.string()),
    details: v.optional(details),
  },
  handler: (ctx, args) => items.create(ctx, args),
})

export const update = mutation({
  args: {
    id: v.id('items'),
    change: v.union(
      v.object({ field: v.literal('status'), value: status }),
      v.object({ field: v.literal('rating'), value: v.union(v.number(), v.null()) }),
      v.object({ field: v.literal('note'), value: v.string() }),
      v.object({ field: v.literal('revisit'), value: v.union(v.boolean(), v.null()) }),
    ),
  },
  handler: async (ctx, { id, change }) => items.update(ctx, await items.requireItem(ctx, id), change),
})

export const editDetails = mutation({
  args: {
    id: v.id('items'),
    title: v.string(),
    year: v.union(v.number(), v.null()),
    description: v.union(v.string(), v.null()),
    genres: v.array(v.string()),
    details,
  },
  handler: async (ctx, { id, ...edit }) => items.editDetails(ctx, await items.requireItem(ctx, id), edit),
})

export const setCover = mutation({
  args: {
    id: v.id('items'),
    choice: v.union(
      v.object({ kind: v.literal('url'), url: v.string() }),
      v.object({ kind: v.literal('upload'), storageId: v.id('_storage') }),
      v.object({ kind: v.literal('provider') }),
      v.object({ kind: v.literal('none') }),
    ),
  },
  handler: async (ctx, { id, choice }) => covers.setCover(ctx, await items.requireItem(ctx, id), choice),
})

/** "Find on a provider": the picked result becomes the item's source. Empty fields are filled; `replace` names the
 * filled ones to overwrite. Notes and personal state are never touched. */
export const link = mutation({
  args: {
    id: v.id('items'),
    source,
    found: v.object({ title: v.string(), ...providerDetails }),
    replace: v.array(v.string()),
  },
  handler: async (ctx, { id, ...args }) => itemDetails.link(ctx, await items.requireItem(ctx, id), args),
})

export const generateCoverUploadUrl = mutation({
  args: {},
  handler: async (ctx) => covers.sameOrigin(await ctx.storage.generateUploadUrl()),
})

export const remove = mutation({
  args: { id: v.id('items') },
  handler: async (ctx, { id }) => {
    const item = await items.getItem(ctx, id)
    if (item) await items.remove(ctx, item)
  },
})

export const removeHistory = internalMutation({
  args: { itemId: v.id('items') },
  handler: (ctx, { itemId }) => items.removeHistory(ctx, itemId),
})

// The provider source of an item, read by the provider actions (fillFromSource, refresh, guide).

export const sourceOf = internalQuery({
  args: { id: v.id('items') },
  handler: async (ctx, { id }) => (await items.getItem(ctx, id))?.source ?? null,
})

// The genre backfill (genreBackfill.ts): a bounded page of items, and the write for one.

export const genreBatch = internalQuery({
  args: { cursor: v.union(v.string(), v.null()), numItems: v.number() },
  handler: (ctx, args) => items.genrePage(ctx, args),
})

export const fillGenres = internalMutation({
  args: { id: v.id('items'), genres: v.array(v.string()) },
  handler: async (ctx, { id, genres }) => {
    const item = await items.getItem(ctx, id)
    return item ? items.fillGenres(ctx, item, genres) : false
  },
})

export const fillDetails = internalMutation({
  args: {
    id: v.id('items'),
    found: v.object(providerDetails),
  },
  handler: async (ctx, { id, found }) => {
    const item = await items.getItem(ctx, id)
    if (item) await itemDetails.fillDetails(ctx, item, found)
  },
})

/** "Refresh details": the same fill-only-blanks, returning what it filled and logging it. */
export const refreshDetails = internalMutation({
  args: { id: v.id('items'), found: v.object(providerDetails) },
  handler: async (ctx, { id, found }) => {
    const item = await items.getItem(ctx, id)
    return item ? itemDetails.fillDetails(ctx, item, found, { log: true }) : []
  },
})

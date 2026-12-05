import { v } from 'convex/values'
import { mutation, query } from './_generated/server'
import * as items from './model/items'
import * as progress from './model/progress'
import * as episodes from './model/episodes'

/** One more time through the item ("Log watch", "Log read", "Log playthrough"); marks it completed. */
export const logCompletion = mutation({
  args: { id: v.id('items') },
  handler: async (ctx, { id }) => items.finish(ctx, await items.requireItem(ctx, id)),
})

/** Corrects how many times the item was finished. */
export const setCompletions = mutation({
  args: { id: v.id('items'), count: v.number() },
  handler: async (ctx, { id, count }) => items.setCompletions(ctx, await items.requireItem(ctx, id), count),
})

/** Books: the page the reader is on. */
export const setPage = mutation({
  args: { id: v.id('items'), page: v.number() },
  handler: async (ctx, { id, page }) => progress.setPage(ctx, await items.requireItem(ctx, id), page),
})

/** Games: total playtime and where it was played. */
export const logPlay = mutation({
  args: { id: v.id('items'), playtimeMinutes: v.union(v.number(), v.null()), playedOn: v.union(v.string(), v.null()) },
  handler: async (ctx, { id, ...play }) => progress.logPlay(ctx, await items.requireItem(ctx, id), play),
})

/** Games: the platforms you've played on, most-used first, with how many games each. */
export const platforms = query({
  args: {},
  handler: async (ctx) => {
    const games = await ctx.db
      .query('items')
      .withIndex('by_category_added', (q) => q.eq('category', 'games'))
      .take(2000)
    const counts = new Map<string, number>()
    for (const game of games)
      if (game.progress.kind === 'play' && game.progress.playedOn)
        counts.set(game.progress.playedOn, (counts.get(game.progress.playedOn) ?? 0) + 1)
    return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count)
  },
})

/** Series and anime: one change to the episodes watched. */
export const episodeCommand = mutation({
  args: {
    id: v.id('items'),
    command: v.union(
      v.object({ type: v.literal('next') }),
      v.object({
        type: v.union(v.literal('only'), v.literal('through'), v.literal('unmark')),
        episode: v.number(),
        season: v.optional(v.number()),
      }),
      v.object({ type: v.literal('newViewing') }),
      v.object({ type: v.literal('undo') }),
    ),
  },
  handler: async (ctx, { id, command }) => progress.episodes(ctx, await items.requireItem(ctx, id), command),
})

/** The newest viewing of a series or anime, and how many there have been. */
export const viewing = query({
  args: { id: v.id('items') },
  handler: async (ctx, { id }) => {
    const latest = await episodes.latest(ctx, id)
    if (!latest) return null
    const { marks, season, number, startedAt } = latest
    return {
      number,
      season,
      marks,
      startedAt,
      canUndo: (await episodes.recentEvents(ctx, id)).some(episodes.isUndoable),
    }
  },
})

import { v } from 'convex/values'
import { mutation, query } from './_generated/server'
import * as items from './model/items'
import * as shelf from './model/shelf'
import * as progress from './model/progress'
import * as finishes from './model/finishes'
import * as episodes from './model/episodes'
import * as dates from './model/dates'

// A past date: 'YYYY-MM-DD', 'YYYY-MM' or 'YYYY' (model/dates.ts checks it's real and not in the future).
const on = v.string()

/** One more time through the item ("Log watch", "Log read", "Log finish"); marks it completed. */
export const logCompletion = mutation({
  args: { id: v.id('items') },
  handler: async (ctx, { id }) => finishes.move(ctx, await items.requireItem(ctx, id), { kind: 'finish' }),
})

/** A start or a finish on a past date, known to the day, the month or the year (the agent CLI's `--on`). */
export const logDate = mutation({
  args: { id: v.id('items'), milestone: v.union(v.literal('started'), v.literal('finished')), on },
  handler: async (ctx, { id, milestone, on }) =>
    finishes.move(ctx, await items.requireItem(ctx, id), { kind: 'date', milestone, when: await dates.parse(ctx, on) }),
})

/** Takes a start or a finish out of History ("Remove this date"), with the status and count it set. */
export const removeDate = mutation({
  args: { id: v.id('items'), eventId: v.id('events') },
  handler: async (ctx, { id, eventId }) => finishes.removeDate(ctx, await items.requireItem(ctx, id), eventId),
})

/** Corrects how many times the item was finished. */
export const setCompletions = mutation({
  args: { id: v.id('items'), count: v.number() },
  handler: async (ctx, { id, count }) => finishes.setCount(ctx, await items.requireItem(ctx, id), count),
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
  handler: (ctx) => shelf.platforms(ctx),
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

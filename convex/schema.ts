import { defineSchema, defineTable } from 'convex/server'
import { v } from 'convex/values'
import { status } from './shared/status'
import { category } from './shared/categories'
import { source } from './shared/sources'

const range = v.object({ from: v.number(), to: v.number() })

// Details the user edits in "Edit details". The provider fills it; user edits win.
export const details = v.union(
  v.object({ category: v.literal('movies'), runtime: v.optional(v.number()), director: v.optional(v.string()) }),
  v.object({
    category: v.literal('series'),
    network: v.optional(v.string()),
    airingStatus: v.optional(v.string()),
    totalSeasons: v.optional(v.number()),
    totalEpisodes: v.optional(v.number()),
  }),
  v.object({
    category: v.literal('anime'),
    studio: v.optional(v.string()),
    format: v.optional(v.string()),
    airingStatus: v.optional(v.string()),
    totalEpisodes: v.optional(v.number()),
  }),
  v.object({
    category: v.literal('books'),
    author: v.optional(v.string()),
    publisher: v.optional(v.string()),
    totalPages: v.optional(v.number()),
    isbn: v.optional(v.string()),
  }),
  v.object({ category: v.literal('games'), platform: v.optional(v.string()) }),
)
// Personal progress that isn't episodes.
export const progress = v.union(
  v.object({ kind: v.literal('none') }),
  v.object({ kind: v.literal('page'), page: v.number() }),
  v.object({
    kind: v.literal('play'),
    playtimeMinutes: v.optional(v.number()),
    playedOn: v.optional(v.string()),
  }),
)
export const cover = v.union(
  v.object({ kind: v.literal('url'), url: v.string() }), // the provider's, or one the user pasted
  v.object({ kind: v.literal('upload'), storageId: v.id('_storage') }),
  v.null(),
)
// The provider's score for the item (not the user's rating), normalised to 0–10.
export const providerRating = v.union(v.object({ label: v.string(), value: v.number() }), v.null())
// One Activity event.
export const change = v.union(
  v.object({ type: v.literal('added') }),
  v.object({ type: v.literal('status'), from: status, to: status }),
  v.object({ type: v.literal('rating'), to: v.union(v.number(), v.null()) }),
  v.object({ type: v.literal('note'), action: v.union(v.literal('added'), v.literal('edited'), v.literal('removed')) }),
  v.object({ type: v.literal('details') }),
  v.object({ type: v.literal('source'), provider: v.string() }), // linked to a provider ("Find on a provider")
  v.object({
    type: v.literal('progress'),
    page: v.optional(v.number()),
    playtimeMinutes: v.optional(v.number()),
  }),
  v.object({
    type: v.literal('episodes'),
    viewing: v.number(),
    season: v.number(),
    added: v.array(range),
    removed: v.array(range),
  }),
  v.object({ type: v.literal('viewing_started'), viewing: v.number() }),
  // A Finish in the glossary; the stored type stays 'completed' (the owner's call: a rename would need a migration).
  v.object({ type: v.literal('completed'), count: v.number() }), // count after; also written when status → completed
  v.object({ type: v.literal('started') }), // a past start logged on an item already past Queued
)

export default defineSchema({
  items: defineTable({
    category,
    title: v.string(),
    titleSort: v.string(),
    searchText: v.string(),
    year: v.union(v.number(), v.null()),
    description: v.union(v.string(), v.null()),
    genres: v.array(v.string()),
    details,
    progress,
    providerRating,
    status,
    rating: v.union(v.number(), v.null()),
    revisit: v.union(v.boolean(), v.null()),
    note: v.string(),
    // The glossary's Count; the stored name stays (the owner's call: a rename would need a library migration).
    completions: v.number(), // times finished
    source: v.union(source, v.null()),
    sourceKey: v.union(v.string(), v.null()), // `${category}:${provider}:${id}`, unique per library
    cover,
    providerCoverUrl: v.union(v.string(), v.null()), // providerCoverUrl backs "Use provider artwork"
    // When the details were last filled from the source (stored name; "enrich" is the old word for the fill).
    enrichedAt: v.union(v.number(), v.null()),
    addedAt: v.number(),
    updatedAt: v.number(), // addedAt survives the milestone 6 import (not _creationTime)
  })
    .index('by_added', ['addedAt'])
    .index('by_status_added', ['status', 'addedAt'])
    .index('by_category_added', ['category', 'addedAt'])
    .index('by_category_status_added', ['category', 'status', 'addedAt'])
    .index('by_category_title', ['category', 'titleSort'])
    .index('by_category_status_title', ['category', 'status', 'titleSort'])
    .index('by_category_rating', ['category', 'rating'])
    .index('by_category_status_rating', ['category', 'status', 'rating'])
    .index('by_category_year', ['category', 'year'])
    .index('by_category_status_year', ['category', 'status', 'year'])
    .index('by_source', ['sourceKey'])
    .searchIndex('search', { searchField: 'searchText', filterFields: ['category'] }),

  // One row per time through an episodic title (anime = season 1 only).
  viewings: defineTable({
    itemId: v.id('items'),
    number: v.number(),
    startedAt: v.number(),
    endedAt: v.union(v.number(), v.null()),
    season: v.number(), // the season being watched now
    marks: v.array(v.object({ season: v.number(), ranges: v.array(range) })),
  }).index('by_item_number', ['itemId', 'number']),

  // The Activity log. Append-only, except "undo" removes the event it reverses, a note's writing session keeps
  // replacing its one event. Only `at` is ever shown.
  events: defineTable({
    itemId: v.id('items'),
    category,
    at: v.number(), // when it happened: now, or a past date at local noon (model/dates.ts)
    precision: v.optional(v.union(v.literal('month'), v.literal('year'))), // left out: known to the day
    // When it was entered. Left out on events from before past dates, which were entered as they happened (`at`);
    // `_creationTime` can't say it, since the library's older events came in by import.
    enteredAt: v.optional(v.number()),
    change,
  })
    .index('by_item_at', ['itemId', 'at'])
    .index('by_at', ['at'])
    .index('by_category_at', ['category', 'at']),

  // Library-wide settings, one row. `timeZone` (an IANA name, captured from the browser) decides which day an
  // event belongs to in `days`. `demo` is set only by the demo's reset (model/demo.ts): the second lock it needs, with
  // SAGA_DEMO=1, before it wipes a library that isn't empty.
  settings: defineTable({ timeZone: v.string(), demo: v.optional(v.literal(true)) }),

  // The Activity rollup: one row per local day, with what each title did that day. Written by `model/days.ts`
  // in the mutation that records or removes an event, so the heatmaps read at most 366 rows a year.
  days: defineTable({
    day: v.string(), // 'YYYY-MM-DD' in the settings time zone; 'YYYY-MM' or 'YYYY' for events known only that far
    entries: v.array(
      v.object({
        itemId: v.id('items'),
        category,
        events: v.number(),
        added: v.number(), // events that are only "added to the library"
        episodes: v.number(), // episodes watched
        finished: v.boolean(), // completed, or marked Completed
        progress: v.boolean(), // watched, read or played something, or finished
      }),
    ),
  }).index('by_day', ['day']),
})

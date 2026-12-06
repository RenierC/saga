// Milestone 6, one shot: brings the old Hono/SQLite library into an empty Convex library.
// `scripts/import-old-library.ts` reads the old file and sends its rows here in batches.
// This is the one writer of `items` outside `model/items.ts`; delete this file, its test and the
// script once the imported library has been accepted.
import { v, type Infer } from 'convex/values'
import { internalMutation, internalQuery, type MutationCtx } from './_generated/server'
import type { Status } from './shared/status'
import { CATEGORIES } from './shared/categories'
import { record, remove, type Change } from './model/events'
import { searchText, titleSort, type Details } from './model/items'
import { MAX_EPISODE, MAX_SEASON, mark } from './model/episodes'
import * as valid from './model/validators'
import { htmlText } from './providers/util'

/** One old item with the rows that hang off it, already flattened by the script. Times are ms. */
export const oldItem = v.object({
  category: v.union(...CATEGORIES.map((c) => v.literal(c))),
  title: v.string(),
  status: v.union(
    v.literal('watchlist'),
    v.literal('in_progress'),
    v.literal('paused'),
    v.literal('completed'),
    v.literal('dropped'),
  ),
  notes: v.string(),
  rating: v.union(v.number(), v.null()),
  count: v.number(),
  revisit: v.union(v.number(), v.null()),
  year: v.union(v.number(), v.null()),
  coverUrl: v.union(v.string(), v.null()),
  createdAt: v.number(),
  updatedAt: v.number(),
  source: v.union(v.object({ provider: v.string(), id: v.string(), url: v.optional(v.string()) }), v.null()),
  // Details columns from the category's *_details table.
  description: v.union(v.string(), v.null()),
  genres: v.array(v.string()),
  runtime: v.optional(v.number()),
  director: v.optional(v.string()),
  imdbRating: v.optional(v.number()),
  network: v.optional(v.string()),
  showStatus: v.optional(v.string()),
  totalSeasons: v.optional(v.number()),
  totalEpisodes: v.optional(v.number()),
  tvmazeRating: v.optional(v.number()),
  studio: v.optional(v.string()),
  animeType: v.optional(v.string()),
  airingStatus: v.optional(v.string()),
  author: v.optional(v.string()),
  publisher: v.optional(v.string()),
  isbn: v.optional(v.string()),
  totalPages: v.optional(v.number()),
  currentPage: v.optional(v.number()),
  platform: v.optional(v.string()),
  playtime: v.optional(v.number()),
  // The anime_progress / series_progress row: the last episode watched (1 is also the untouched default).
  position: v.union(v.object({ season: v.number(), episode: v.number() }), v.null()),
  // activity_log rows, oldest first. `payload` is the stored JSON text.
  activity: v.array(v.object({ type: v.string(), at: v.number(), payload: v.string() })),
})
export type OldItem = Infer<typeof oldItem>

const STATUS: Record<OldItem['status'], Status> = {
  watchlist: 'queued',
  in_progress: 'active',
  paused: 'paused',
  completed: 'completed',
  dropped: 'dropped',
}

// The old app's platform picker stored where you played, which is `playedOn` now.
const PLAYED_ON: Record<string, string> = {
  pc: 'PC',
  playstation3: 'PlayStation 3',
  playstation4: 'PlayStation 4',
  playstation5: 'PlayStation 5',
  'xbox-one': 'Xbox One',
  'xbox-series': 'Xbox Series',
  switch: 'Switch',
}

function details(old: OldItem): Details {
  const lower = (value?: string) => value?.toLowerCase()
  switch (old.category) {
    case 'movies':
      return { category: 'movies', runtime: old.runtime, director: old.director }
    case 'series':
      return {
        category: 'series',
        network: old.network,
        airingStatus: lower(old.showStatus),
        totalSeasons: old.totalSeasons,
        totalEpisodes: old.totalEpisodes,
      }
    case 'anime':
      return {
        category: 'anime',
        studio: old.studio,
        format: old.animeType,
        airingStatus: lower(old.airingStatus),
        totalEpisodes: old.totalEpisodes,
      }
    case 'books':
      return {
        category: 'books',
        author: old.author,
        publisher: old.publisher,
        totalPages: old.totalPages,
        isbn: old.isbn,
      }
    case 'games':
      return { category: 'games' }
  }
}

function progress(old: OldItem) {
  if (old.category === 'books') return { kind: 'page' as const, page: old.currentPage ?? 0 }
  if (old.category === 'games') {
    const playedOn = old.platform ? (PLAYED_ON[old.platform] ?? old.platform) : undefined
    return {
      kind: 'play' as const,
      playtimeMinutes: old.playtime ? Math.round(old.playtime * 60) : undefined,
      playedOn,
    }
  }
  return { kind: 'none' as const }
}

function providerRating(old: OldItem) {
  if (old.imdbRating !== undefined) return { label: 'IMDb', value: old.imdbRating }
  if (old.tvmazeRating !== undefined) return { label: 'TVmaze', value: old.tvmazeRating }
  return null
}

const inBounds = (season: number, episode: number) =>
  Number.isSafeInteger(season) &&
  Number.isSafeInteger(episode) &&
  season >= 1 &&
  season <= MAX_SEASON &&
  episode >= 0 &&
  episode <= MAX_EPISODE

type Replay = { events: { at: number; change: Change }[]; seasons: Map<number, number>; firstMark: number | null }

/** Turns the old activity rows into events, and follows episode positions per season. */
function replay(old: OldItem, completions: number, skipped: Record<string, number>): Replay {
  const events: Replay['events'] = [{ at: old.createdAt, change: { type: 'added' } }]
  const seasons = new Map<number, number>()
  let firstMark: number | null = null
  let completedLeft = old.activity.filter((row) => row.type === 'completed').length
  for (const row of old.activity) {
    const payload = JSON.parse(row.payload) as Record<string, unknown>
    const push = (change: Change) => events.push({ at: row.at, change })
    switch (row.type) {
      case 'status_changed': {
        const from = STATUS[payload.from as OldItem['status']]
        const to = STATUS[payload.to as OldItem['status']]
        if (from && to && from !== to) push({ type: 'status', from, to })
        break
      }
      case 'completed':
        completedLeft--
        push({ type: 'completed', count: Math.max(1, completions - completedLeft) })
        break
      case 'rated':
        push({ type: 'rating', to: valid.rating(payload.rating as number) })
        break
      case 'rating_cleared':
        push({ type: 'rating', to: null })
        break
      case 'note_added':
        push({ type: 'note', action: 'added' })
        break
      case 'note_edited':
        push({ type: 'note', action: 'edited' })
        break
      case 'note_deleted':
        push({ type: 'note', action: 'removed' })
        break
      case 'progressed': {
        const season = old.category === 'series' ? Number(payload.season) : 1
        const episode = Number(payload.episode)
        if (!(old.category === 'series' || old.category === 'anime') || !inBounds(season, episode)) {
          skipped.progressed = (skipped.progressed ?? 0) + 1
          break
        }
        const before = seasons.get(season) ?? 0
        if (episode === before) break
        seasons.set(season, episode)
        firstMark ??= row.at
        const range = episode > before ? { from: before + 1, to: episode } : { from: episode + 1, to: before }
        push({
          type: 'episodes',
          viewing: 1,
          season,
          added: episode > before ? [range] : [],
          removed: episode > before ? [] : [range],
        })
        break
      }
      // started/dropped/paused/resumed repeat a status_changed row; added_to_queue is the item's createdAt.
      case 'started':
      case 'dropped':
      case 'paused':
      case 'resumed':
      case 'added_to_queue':
        break
      default:
        skipped[row.type] = (skipped[row.type] ?? 0) + 1
    }
  }
  return { events, seasons, firstMark }
}

async function insert(ctx: MutationCtx, old: OldItem, report: Report) {
  const status = STATUS[old.status]
  const itemDetails = valid.details(details(old))
  const title = valid.title(old.title)
  // At least the finishes the old app logged, and at least one for a completed item.
  const logged = old.activity.filter((row) => row.type === 'completed').length
  const completions = valid.count(Math.max(old.count, logged, status === 'completed' ? 1 : 0))
  let source = old.source ? valid.source(old.source) : null
  let key = source ? `${old.category}:${source.provider}:${source.id}` : null
  if (key) {
    const taken = await ctx.db
      .query('items')
      .withIndex('by_source', (q) => q.eq('sourceKey', key))
      .first()
    if (taken) {
      report.sourceDropped.push(`${old.title} (shares ${key} with ${taken.title})`)
      source = null
      key = null
    }
  }
  const cover = old.coverUrl ? valid.httpsUrl(old.coverUrl) : null
  const id = await ctx.db.insert('items', {
    category: old.category,
    title,
    titleSort: titleSort(title),
    searchText: searchText(title, itemDetails),
    year: valid.year(old.year),
    description: valid.description(old.description),
    genres: valid.genres(old.genres),
    details: itemDetails,
    progress: progress(old),
    providerRating: providerRating(old),
    status,
    rating: valid.rating(old.rating),
    // 0 was the old column's default, so it only means "No" when the owner toggled it.
    revisit:
      old.revisit === 1
        ? true
        : old.revisit === 0 && old.activity.some((row) => row.type === 'revisit_toggled')
          ? false
          : null,
    note: valid.note(old.notes),
    completions,
    source,
    sourceKey: key,
    cover: cover ? { kind: 'url', url: cover } : null,
    providerCoverUrl: source ? cover : null,
    enrichedAt: null,
    addedAt: old.createdAt,
    updatedAt: old.updatedAt,
  })
  const item = { _id: id, category: old.category }
  const { events, seasons, firstMark } = replay(old, completions, report.skipped)
  for (const event of events) await record(ctx, item, event.change, event.at)
  report.events += events.length

  // The stored position wins over the replayed one for its season. A queued item at episode 1 is the untouched default.
  const position = old.position
  if (
    position &&
    inBounds(position.season, position.episode) &&
    !(old.status === 'watchlist' && position.episode <= 1 && !seasons.size)
  )
    seasons.set(position.season, position.episode)
  const marks = [...seasons]
    .filter(([, episode]) => episode > 0)
    .sort(([a], [b]) => a - b)
    .map(([season, episode]) => ({ season, ranges: mark([], 1, episode) }))
  // Episode events name viewing 1, so it exists whenever they do.
  if (marks.length || events.some((event) => event.change.type === 'episodes')) {
    await ctx.db.insert('viewings', {
      itemId: id,
      number: 1,
      startedAt: firstMark ?? old.createdAt,
      endedAt: null,
      season: position?.season ?? marks[marks.length - 1]?.season ?? 1,
      marks,
    })
    report.viewings++
  }
  report.items++
}

type Report = {
  items: number
  events: number
  viewings: number
  skipped: Record<string, number>
  sourceDropped: string[]
}

export const batch = internalMutation({
  args: { items: v.array(oldItem) },
  handler: async (ctx, args) => {
    const report: Report = { items: 0, events: 0, viewings: 0, skipped: {}, sourceDropped: [] }
    for (const old of args.items) await insert(ctx, old, report)
    return report
  },
})

/** Items per category in the new library. */
export const counts = internalQuery({
  args: {},
  handler: async (ctx) => {
    const result: Record<string, number> = {}
    for (const category of CATEGORIES)
      result[category] = (
        await ctx.db
          .query('items')
          .withIndex('by_category_added', (q) => q.eq('category', category))
          .take(10_000)
      ).length
    return result
  },
})

/** Library clean-up, one shot: synopses imported with provider markup (`<br>`, `<i>`, entities) become plain text, the
 * way the provider seam stores new ones. A page at a time; writes no History, since nothing happened to the title. */
export const cleanSynopses = internalMutation({
  args: { cursor: v.union(v.string(), v.null()) },
  handler: async (ctx, { cursor }) => {
    const page = await ctx.db.query('items').paginate({ cursor, numItems: 100 })
    let cleaned = 0
    for (const item of page.page) {
      if (!item.description || !/<[a-z/!]|&(#?\w+);/i.test(item.description)) continue
      await ctx.db.patch('items', item._id, { description: valid.description(htmlText(item.description)) })
      cleaned += 1
    }
    return { cursor: page.continueCursor, done: page.isDone, cleaned }
  },
})

/** Library clean-up, one shot: drops the History the clean-up itself wrote (relinks, edits, merged notes), so the
 * reimported library reads as if it came in clean. Removes events at or after `since`, a batch per call, recounting
 * their days; item state is untouched. Returns how many it removed (0 when done). */
export const dropEventsSince = internalMutation({
  args: { since: v.number() },
  handler: async (ctx, { since }) => {
    const batch = await ctx.db
      .query('events')
      .withIndex('by_at', (q) => q.gte('at', since))
      .take(100)
    for (const event of batch) await remove(ctx, event)
    return batch.length
  },
})

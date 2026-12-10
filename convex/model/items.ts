// The item lifecycle: create, personal changes, details, completions, removal,
// and the shapes the UI reads. The only code that writes `items`.
import { v, type Infer } from 'convex/values'
import type { PaginationOptions } from 'convex/server'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import type { Doc, Id } from '../_generated/dataModel'
import { internal } from '../_generated/api'
import type { Status } from '../shared/status'
import { CATEGORIES } from '../shared/categories'
import type { details as detailsValidator } from '../schema'
import { all as allEvents, latest, recount, record, remove as removeEvent, type Change } from './events'
import type { PastDate } from './dates'
import { coverUrl, deleteUpload } from './covers'
import { positionLabel } from './episodes'
import * as valid from './validators'
import type { Metadata } from '../providers/types'

export type Item = Doc<'items'>
export type Details = Infer<typeof detailsValidator>
export type Source = { provider: string; id: string; url?: string }

export async function getItem(ctx: QueryCtx, id: Id<'items'>) {
  return ctx.db.get('items', id)
}

export async function requireItem(ctx: QueryCtx, id: Id<'items'>) {
  const item = await getItem(ctx, id)
  if (!item) throw new Error('This item no longer exists')
  return item
}

/** Accent- and case-insensitive key for title ordering. */
export function titleSort(title: string) {
  return title.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
}

/** What the library search matches: the title, plus the author for books. */
export function searchText(title: string, details: Details) {
  return details.category === 'books' && details.author ? `${title} ${details.author}` : title
}

function sourceKey(category: Item['category'], source: { provider: string; id: string }) {
  return `${category}:${source.provider}:${source.id}`
}

// ── create ──────────────────────────────────────────────────────────────────

export type NewItem = {
  category: Item['category']
  title: string
  year?: number | null
  status?: Status
  note?: string
  source?: Source | null
  coverUrl?: string | null
  description?: string | null
  genres?: string[]
  details?: Details
}

/** Adds an item, or returns the existing one when its provider source is already in the library. */
export async function create(ctx: MutationCtx, input: NewItem): Promise<{ id: Id<'items'>; created: boolean }> {
  const source = input.source ? valid.source(input.source) : null
  const key = source ? sourceKey(input.category, source) : null
  if (key) {
    const existing = await ctx.db
      .query('items')
      .withIndex('by_source', (q) => q.eq('sourceKey', key))
      .first()
    if (existing) return { id: existing._id, created: false }
  }
  const title = valid.title(input.title)
  const details = valid.details(input.details ?? { category: input.category })
  if (details.category !== input.category) throw new Error('Details are for another category')
  const status = input.status ?? 'queued'
  const cover = input.coverUrl ? valid.httpsUrl(input.coverUrl) : null
  const now = Date.now()
  const id = await ctx.db.insert('items', {
    category: input.category,
    title,
    titleSort: titleSort(title),
    searchText: searchText(title, details),
    year: valid.year(input.year ?? null),
    description: valid.description(input.description ?? null),
    genres: valid.genres(input.genres ?? []),
    details,
    progress:
      input.category === 'books'
        ? { kind: 'page', page: 0 }
        : input.category === 'games'
          ? { kind: 'play' }
          : { kind: 'none' },
    providerRating: null,
    status,
    rating: null,
    revisit: null,
    note: valid.note(input.note ?? ''),
    completions: status === 'completed' ? 1 : 0,
    source,
    sourceKey: key,
    cover: cover ? { kind: 'url', url: cover } : null,
    providerCoverUrl: source ? cover : null,
    enrichedAt: null,
    addedAt: now,
    updatedAt: now,
  })
  const item = { _id: id, category: input.category }
  await record(ctx, item, { type: 'added' }, now)
  if (status === 'completed') await record(ctx, item, { type: 'completed', count: 1 }, now)
  if (source) await ctx.scheduler.runAfter(0, internal.providers.index.enrich, { itemId: id })
  return { id, created: true }
}

// ── personal fields ─────────────────────────────────────────────────────────

/** Note saves this close together are one writing session. */
const NOTE_SESSION_MS = 10 * 60_000

/** The note autosaves as you type, so a session keeps one event: it replaces its own, which moves it to now (and to
 * today's rollup). It stays "added" while a note started in this session has text. */
async function recordNote(ctx: MutationCtx, item: Item, note: string, now: number) {
  const last = await latest(ctx, item._id)
  const session = last?.change.type === 'note' && now - last.at < NOTE_SESSION_MS ? last.change : null
  const isNew = session ? session.action === 'added' : !item.note.trim()
  if (last && session) await removeEvent(ctx, last)
  const action = !note.trim() ? 'removed' : isNew ? 'added' : 'edited'
  await record(ctx, item, { type: 'note', action }, now)
}

export type PersonalChange =
  | { field: 'status'; value: Status }
  | { field: 'rating'; value: number | null }
  | { field: 'note'; value: string }
  | { field: 'revisit'; value: boolean | null }

/** One personal change. Moving into `completed` counts as one more completion. */
export async function update(ctx: MutationCtx, item: Item, change: PersonalChange) {
  const now = Date.now()
  switch (change.field) {
    case 'status': {
      if (item.status === change.value) return
      if (change.value === 'completed') return finish(ctx, item, now)
      await ctx.db.patch('items', item._id, { status: change.value, updatedAt: now })
      await record(ctx, item, { type: 'status', from: item.status, to: change.value }, now)
      return
    }
    case 'rating': {
      const rating = valid.rating(change.value)
      if (item.rating === rating) return
      await ctx.db.patch('items', item._id, { rating, updatedAt: now })
      await record(ctx, item, { type: 'rating', to: rating }, now)
      return
    }
    case 'note': {
      const note = valid.note(change.value)
      if (item.note === note) return
      await ctx.db.patch('items', item._id, { note, updatedAt: now })
      await recordNote(ctx, item, note, now)
      return
    }
    case 'revisit':
      if (item.revisit !== change.value)
        await ctx.db.patch('items', item._id, { revisit: change.value, updatedAt: now })
      return
  }
}

/** Logs one more time through the item and marks it completed. */
export async function finish(ctx: MutationCtx, item: Item, now = Date.now()) {
  const count = item.completions + 1
  await ctx.db.patch('items', item._id, { status: 'completed', completions: count, updatedAt: now })
  if (item.status !== 'completed') await record(ctx, item, { type: 'status', from: item.status, to: 'completed' }, now)
  await record(ctx, item, { type: 'completed', count }, now)
}

/** Corrects the completion count. A correction is not a finish, so it records no event. */
export async function setCompletions(ctx: MutationCtx, item: Item, count: number) {
  await ctx.db.patch('items', item._id, { completions: valid.count(count), updatedAt: Date.now() })
}

// ── past dates ──────────────────────────────────────────────────────────────

export type Milestone = 'started' | 'finished'

const isFinish = (change: Change) =>
  change.type === 'completed' || (change.type === 'status' && change.to === 'completed')

/** Logs a start or a finish on a past date. A finish is one more time through (a replay is another finished date),
 * unless the item has finishes without a date (imported counts, "dates unknown"): then it dates one of those. A
 * Queued item moves on as of that date, to Active for a start or Completed for a finish. A finish also completes an
 * item whose status was last set before that date (a start logged first), but a status set later stays: you're
 * replaying it, paused it or dropped it since. */
export async function logDate(ctx: MutationCtx, item: Item, milestone: Milestone, date: PastDate) {
  const queued = item.status === 'queued'
  if (milestone === 'started') {
    if (queued) {
      await ctx.db.patch('items', item._id, { status: 'active', updatedAt: Date.now() })
      await record(ctx, item, { type: 'status', from: 'queued', to: 'active' }, date)
    } else await record(ctx, item, { type: 'started' }, date)
    return
  }
  const events = await allEvents(ctx, item._id)
  const finishes = new Set(events.filter((event) => isFinish(event.change)).map((event) => event.at))
  const count = Math.max(item.completions, finishes.size + 1)
  // When the status was last set: its latest change, or (with none) the item being added with it.
  const changes = events.filter((event) => event.change.type === 'status')
  const statusSet = changes[changes.length - 1] ?? events.find((event) => event.change.type === 'added')
  const completes = item.status !== 'completed' && (queued || !statusSet || statusSet.at <= date.at)
  await ctx.db.patch('items', item._id, {
    completions: count,
    ...(completes ? { status: 'completed' as const } : {}),
    updatedAt: Date.now(),
  })
  if (completes) await record(ctx, item, { type: 'status', from: item.status, to: 'completed' }, date)
  await record(ctx, item, { type: 'completed', count }, date)
  await numberFinishes(ctx, item._id, count)
}

/** Which date an event is: a start (Started, or a move to Active) or a finish (Finished, or a move to Completed). */
function milestoneOf(change: Change): Milestone | null {
  if (change.type === 'started' || (change.type === 'status' && change.to === 'active')) return 'started'
  return isFinish(change) ? 'finished' : null
}

/** Removes a start or a finish from History (a date logged by mistake). A finish goes with the move to Completed it
 * made at the same moment, and counts one time fewer. When the removed date made the item's current status (its
 * latest status change) and no other start or finish of its kind is left, the item goes back to the status before it. Activity follows, as for any removed event. */
export async function removeDate(ctx: MutationCtx, item: Item, eventId: Id<'events'>) {
  const target = await ctx.db.get('events', eventId)
  const milestone = target && target.itemId === item._id ? milestoneOf(target.change) : null
  if (!target || !milestone) throw new Error('Only a start or a finish in this item’s History can be removed')
  const events = await allEvents(ctx, item._id)
  const gone = events.filter((event) => event.at === target.at && milestoneOf(event.change) === milestone)
  const statuses = events.filter((event) => event.change.type === 'status')
  const current = statuses[statuses.length - 1]
  const others = events.some((event) => !gone.includes(event) && milestoneOf(event.change) === milestone)
  const revert =
    current &&
    gone.includes(current) &&
    !others &&
    current.change.type === 'status' &&
    current.change.to === item.status
      ? current.change.from
      : null
  const finishes = gone.filter((event) => event.change.type === 'completed').length
  const completions = Math.max(0, item.completions - finishes)
  for (const event of gone) await removeEvent(ctx, event)
  await ctx.db.patch('items', item._id, {
    completions,
    ...(revert ? { status: revert } : {}),
    updatedAt: Date.now(),
  })
  if (finishes) await numberFinishes(ctx, item._id, completions)
}

/** Numbers the finishes in date order, the latest being the item's count ("1st time" in 2019, "2nd" in 2024).
 * Finishes without a date (imported counts) come before the first one with a date. */
async function numberFinishes(ctx: MutationCtx, itemId: Id<'items'>, completions: number) {
  const finishes = (await allEvents(ctx, itemId)).filter((event) => event.change.type === 'completed')
  const undated = Math.max(completions, finishes.length) - finishes.length
  for (const [index, event] of finishes.entries()) await recount(ctx, event, undated + index + 1)
}

// ── details ─────────────────────────────────────────────────────────────────

export type DetailsEdit = {
  title: string
  year: number | null
  description: string | null
  genres: string[]
  details: Details
}

export async function editDetails(ctx: MutationCtx, item: Item, edit: DetailsEdit) {
  if (edit.details.category !== item.category) throw new Error('Details are for another category')
  const title = valid.title(edit.title)
  const next = {
    title,
    titleSort: titleSort(title),
    searchText: searchText(title, edit.details),
    year: valid.year(edit.year),
    description: valid.description(edit.description),
    genres: valid.genres(edit.genres),
    details: valid.details(edit.details),
  }
  const changed = (Object.keys(next) as (keyof typeof next)[]).some(
    (key) => canonical(item[key]) !== canonical(next[key]),
  )
  if (!changed) return
  const now = Date.now()
  await ctx.db.patch('items', item._id, { ...next, updatedAt: now })
  await record(ctx, item, { type: 'details' }, now)
}

// Stored objects come back with sorted keys, so compare independent of key order.
function canonical(value: unknown) {
  return JSON.stringify(value, (_key, field: unknown) =>
    field && typeof field === 'object' && !Array.isArray(field)
      ? Object.fromEntries(Object.entries(field).sort(([a], [b]) => a.localeCompare(b)))
      : field,
  )
}

/** Backfill: sets genres on an item that has none. Touches nothing else, so notes and personal state are safe. */
export async function fillGenres(ctx: MutationCtx, item: Item, genres: string[]) {
  const next = valid.genres(genres)
  if (item.genres.length || !next.length) return false
  await ctx.db.patch('items', item._id, { genres: next })
  return true
}

/** Provider enrichment: fills only what is still empty, so user edits always win. A provider field that fails
 * validation is skipped. Returns what was filled ('year', 'description', 'genres', 'cover', 'rating' or a details
 * key). With `log`, a refill that changed something is one `details` History event; one that changed nothing writes none. */
export async function applyMetadata(ctx: MutationCtx, item: Item, metadata: Metadata, { log = false } = {}) {
  const details =
    metadata.details?.category === item.category
      ? lenient(() => valid.details({ ...metadata.details, ...stripUndefined(item.details) } as Details), item.details)
      : item.details
  const cover = metadata.coverUrl ? lenient(() => valid.httpsUrl(metadata.coverUrl!), null) : null
  const year = item.year ?? lenient(() => valid.year(metadata.year ?? null), null)
  const description = item.description ?? lenient(() => valid.description(metadata.description ?? null), null)
  const genres = item.genres.length ? item.genres : lenient(() => valid.genres(metadata.genres ?? []), [])
  const providerRating =
    item.providerRating ?? lenient(() => valid.providerRating(metadata.providerRating ?? null), null)
  const mine = stripUndefined(item.details) as Record<string, unknown>
  const filled = [
    ...(year !== item.year ? ['year'] : []),
    ...(description !== item.description ? ['description'] : []),
    ...(!item.genres.length && genres.length ? ['genres'] : []),
    ...(cover && !item.cover && !item.providerCoverUrl ? ['cover'] : []),
    ...(providerRating !== item.providerRating ? ['rating'] : []),
    ...Object.keys(stripUndefined(details)).filter((key) => key !== 'category' && mine[key] === undefined),
  ]
  const now = Date.now()
  await ctx.db.patch('items', item._id, {
    year,
    description,
    genres,
    details,
    providerRating,
    ...(cover && !item.providerCoverUrl
      ? { providerCoverUrl: cover, ...(item.cover ? {} : { cover: { kind: 'url' as const, url: cover } }) }
      : {}),
    enrichedAt: now,
    ...(log && filled.length ? { updatedAt: now } : {}),
  })
  if (log && filled.length) await record(ctx, item, { type: 'details' }, now)
  return filled
}

/** What "Find on a provider" previewed: the picked result's title plus its lookup. */
export type Found = Metadata & { title: string }

/** Makes a provider result the item's source ("Find on a provider"). An empty field is filled; one that has a value
 * is replaced only when named in `replace` ('cover', 'title', 'year', 'description', 'genres' or a details key).
 * The personal layer (note, status, rating, progress, history) is never touched; the link is one History event. */
export async function relink(
  ctx: MutationCtx,
  item: Item,
  { source, found, replace }: { source: Source; found: Found; replace: string[] },
) {
  if (replace.length > 20) throw new Error('Too many fields to replace')
  const linked = valid.source(source)
  const key = sourceKey(item.category, linked)
  const owner = await ctx.db
    .query('items')
    .withIndex('by_source', (q) => q.eq('sourceKey', key))
    .first()
  if (owner && owner._id !== item._id) throw new Error(`“${owner.title}” already has this source`)
  const take = (field: string, filled: boolean) => !filled || replace.includes(field)

  // A provider value that is missing or fails validation keeps the item's own.
  const title = take('title', true) ? lenient(() => valid.title(found.title), item.title) : item.title
  const year = take('year', item.year !== null) ? lenient(() => valid.year(found.year ?? null), null) : null
  const description = take('description', item.description !== null)
    ? lenient(() => valid.description(found.description ?? null), null)
    : null
  const genres = take('genres', item.genres.length > 0) ? lenient(() => valid.genres(found.genres ?? []), []) : []
  const mine = stripUndefined(item.details) as Record<string, unknown>
  const theirs =
    found.details?.category === item.category
      ? Object.fromEntries(
          Object.entries(stripUndefined(found.details)).filter(([field]) => take(field, mine[field] !== undefined)),
        )
      : {}
  const details = lenient(() => valid.details({ ...mine, ...theirs } as Details), item.details)
  const cover = found.coverUrl ? lenient(() => valid.httpsUrl(found.coverUrl!), null) : null
  const newCover = cover !== null && take('cover', item.cover !== null)
  const now = Date.now()
  await ctx.db.patch('items', item._id, {
    title,
    titleSort: titleSort(title),
    searchText: searchText(title, details),
    year: year ?? item.year,
    description: description ?? item.description,
    genres: genres.length ? genres : item.genres,
    details,
    providerRating: lenient(() => valid.providerRating(found.providerRating ?? null), null),
    source: linked,
    sourceKey: key,
    providerCoverUrl: cover,
    ...(newCover ? { cover: { kind: 'url' as const, url: cover } } : {}),
    enrichedAt: now,
    updatedAt: now,
  })
  if (newCover) await deleteUpload(ctx, item)
  await record(ctx, item, { type: 'source', provider: linked.provider }, now)
}

function lenient<T>(check: () => T, fallback: T) {
  try {
    return check()
  } catch {
    return fallback
  }
}

function stripUndefined<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, field]) => field !== undefined)) as Partial<T>
}

// ── remove ──────────────────────────────────────────────────────────────────

const CASCADE_BATCH = 500

/** Removes the item with its uploaded cover, viewings and events. */
export async function remove(ctx: MutationCtx, item: Item) {
  await deleteUpload(ctx, item)
  await ctx.db.delete('items', item._id)
  await removeHistory(ctx, item._id)
}

/** Deletes an item's events and viewings, rescheduling itself if there are more than one mutation should touch. */
export async function removeHistory(ctx: MutationCtx, itemId: Id<'items'>) {
  const events = await ctx.db
    .query('events')
    .withIndex('by_item_at', (q) => q.eq('itemId', itemId))
    .take(CASCADE_BATCH)
  const viewings = await ctx.db
    .query('viewings')
    .withIndex('by_item_number', (q) => q.eq('itemId', itemId))
    .take(CASCADE_BATCH)
  for (const row of events) await removeEvent(ctx, row)
  for (const row of viewings) await ctx.db.delete('viewings', row._id)
  if (events.length === CASCADE_BATCH || viewings.length === CASCADE_BATCH) {
    await ctx.scheduler.runAfter(0, internal.items.removeHistory, { itemId })
  }
}

// ── reads ───────────────────────────────────────────────────────────────────

export const browseSort = v.union(v.literal('added'), v.literal('title'), v.literal('rating'), v.literal('year'))
type Shelf = {
  /** Absent = the All shelf. */
  category?: Item['category']
  /** Categories left out of All (the ones hidden in Settings). */
  exclude?: Item['category'][]
  status?: Status
}
type BrowseArgs = Shelf & {
  sort?: Infer<typeof browseSort>
  genre?: string
  /** Only items marked as ones to revisit. */
  again?: boolean
  paginationOpts: PaginationOptions
}

/** What stays on the shelf once it is read: not in a hidden category, and matching the genre and revisit filters. */
function onShelf(
  item: Item,
  { exclude = [], genre, again }: Pick<Shelf, 'exclude'> & { genre?: string; again?: boolean },
) {
  return (
    !exclude.includes(item.category) && (!genre || item.genres.includes(genre)) && (!again || item.revisit === true)
  )
}

/** The shelf's rows in one index order. A category shelf uses the per-category indexes; All has only `addedAt`. */
function shelfRows(
  ctx: QueryCtx,
  { category, status, sort = 'added' }: Pick<Shelf, 'category' | 'status'> & { sort?: string },
) {
  const table = ctx.db.query('items')
  if (!category) {
    const rows = status
      ? table.withIndex('by_status_added', (q) => q.eq('status', status))
      : table.withIndex('by_added')
    return rows.order('desc')
  }
  const order = sort === 'title' ? 'asc' : 'desc'
  switch (sort) {
    case 'title':
      return status
        ? table
            .withIndex('by_category_status_title', (q) => q.eq('category', category).eq('status', status))
            .order(order)
        : table.withIndex('by_category_title', (q) => q.eq('category', category)).order(order)
    case 'rating':
      return status
        ? table
            .withIndex('by_category_status_rating', (q) => q.eq('category', category).eq('status', status))
            .order(order)
        : table.withIndex('by_category_rating', (q) => q.eq('category', category)).order(order)
    case 'year':
      return status
        ? table
            .withIndex('by_category_status_year', (q) => q.eq('category', category).eq('status', status))
            .order(order)
        : table.withIndex('by_category_year', (q) => q.eq('category', category)).order(order)
    default:
      return status
        ? table
            .withIndex('by_category_status_added', (q) => q.eq('category', category).eq('status', status))
            .order(order)
        : table.withIndex('by_category_added', (q) => q.eq('category', category)).order(order)
  }
}

/** One shelf of cards, a bounded page at a time. Hidden categories, genre and revisit are filtered after the page is
 * read, so a page can come back short; the client keeps loading until the shelf is exhausted. */
export async function browse(ctx: QueryCtx, { genre, again, paginationOpts, ...shelf }: BrowseArgs) {
  valid.pageSize(paginationOpts.numItems)
  const page = await shelfRows(ctx, shelf).paginate(paginationOpts)
  const kept = page.page.filter((item) => onShelf(item, { exclude: shelf.exclude, genre, again }))
  return { ...page, page: await Promise.all(kept.map((item) => toCard(ctx, item))) }
}

const FACET_ROWS = 1000

/** What the browse controls need to know about a shelf: item counts per status, and for the chosen status the
 * genres with their counts and how many items have a genre at all. Reads at most FACET_ROWS items. */
export async function browseFacets(
  ctx: QueryCtx,
  { genre, again, ...shelf }: Shelf & { genre?: string; again?: boolean },
) {
  const everything = (await shelfRows(ctx, { ...shelf, status: undefined }).take(FACET_ROWS)).filter((item) =>
    onShelf(item, { exclude: shelf.exclude }),
  )
  const byStatus: Partial<Record<Status, number>> = {}
  for (const item of everything) byStatus[item.status] = (byStatus[item.status] ?? 0) + 1
  const inStatus = shelf.status ? everything.filter((item) => item.status === shelf.status) : everything
  const genres = new Map<string, number>()
  for (const item of inStatus) for (const name of item.genres) genres.set(name, (genres.get(name) ?? 0) + 1)
  const matching = inStatus.filter(
    (item) => (!genre || item.genres.includes(genre)) && (!again || item.revisit === true),
  )
  return {
    total: everything.length,
    byStatus,
    count: matching.length,
    genres: [...genres].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
    withGenres: inStatus.filter((item) => item.genres.length > 0).length,
    inStatus: inStatus.length,
  }
}

export async function bySource(
  ctx: QueryCtx,
  { category, sources }: { category: Item['category']; sources: { provider: string; id: string }[] },
) {
  if (sources.length > 50) throw new Error('Too many sources')
  const found = await Promise.all(
    sources.map(async (source) => {
      const key = sourceKey(category, source)
      const item = await ctx.db
        .query('items')
        .withIndex('by_source', (q) => q.eq('sourceKey', key))
        .first()
      return item ? { ...source, itemId: item._id, status: item.status, rating: item.rating } : null
    }),
  )
  return found.filter((match) => match !== null)
}

// ── library lookups ─────────────────────────────────────────────────────────

/** One bounded page of a category's items, reduced to its size so a count never ships documents. */
export async function countPage(ctx: QueryCtx, category: Item['category'], paginationOpts: PaginationOptions) {
  const page = await ctx.db
    .query('items')
    .withIndex('by_category_added', (q) => q.eq('category', category))
    .paginate(paginationOpts)
  return { ...page, page: [page.page.length] }
}

/** Games: the platforms played on, most-used first, with how many games each. */
export async function platforms(ctx: QueryCtx) {
  const games = await ctx.db
    .query('items')
    .withIndex('by_category_added', (q) => q.eq('category', 'games'))
    .take(2000)
  const counts = new Map<string, number>()
  for (const game of games)
    if (game.progress.kind === 'play' && game.progress.playedOn)
      counts.set(game.progress.playedOn, (counts.get(game.progress.playedOn) ?? 0) + 1)
  return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count)
}

// Words that never make a match on their own ("call of duty" must not find every title with "of").
const STOP_WORDS = new Set(['a', 'an', 'and', 'at', 'for', 'in', 'is', 'of', 'on', 'or', 'the', 'to'])
const words = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []

/** Lower is better: 0 exact title, 1 title starts with the search, 2 every word is in the title, 3+ some are; null is no match. */
function matchRank(title: string, term: string): number | null {
  const wanted = words(term)
  if (wanted.length === 0) return null
  const own = words(title)
  const [ownText, wantedText] = [own.join(' '), wanted.join(' ')]
  if (ownText === wantedText) return 0
  if (ownText.startsWith(wantedText)) return 1
  const keys = wanted.filter((word) => !STOP_WORDS.has(word))
  if (keys.length === 0) return null
  // The last word is still being typed, so it may be a prefix.
  const last = wanted[wanted.length - 1]
  const hit = (word: string) =>
    own.some((candidate) => (word === last ? candidate.startsWith(word) : candidate === word))
  const found = keys.filter(hit).length
  if (found === 0) return null
  return found === keys.length ? 2 : 3 + (keys.length - found)
}

/** Library items for the palette. A search ranks across the categories (best match first, then the search
 * index's own relevance); a blank one gives the ten most recently added. */
export async function searchLibrary(ctx: QueryCtx, text: string, categories: Item['category'][]) {
  const term = text.trim()
  if (term.length > 120 || new Set(categories).size !== categories.length) throw new Error('Invalid palette search')
  const selected: Item['category'][] = categories.length ? categories : [...CATEGORIES]
  const found = (
    await Promise.all(
      selected.map((name) =>
        term
          ? ctx.db
              .query('items')
              .withSearchIndex('search', (q) => q.search('searchText', term).eq('category', name))
              .take(50)
          : ctx.db
              .query('items')
              .withIndex('by_category_added', (q) => q.eq('category', name))
              .order('desc')
              .take(10),
      ),
    )
  ).flat()
  const ranked = term
    ? found
        .map((item, order) => ({ item, order, rank: matchRank(item.searchText, term) }))
        .flatMap((entry) => (entry.rank === null ? [] : [{ ...entry, rank: entry.rank }]))
        .sort((a, b) => a.rank - b.rank || a.order - b.order)
        .map((entry) => entry.item)
    : found.sort((a, b) => b.addedAt - a.addedAt || String(a._id).localeCompare(String(b._id))).slice(0, 10)
  return Promise.all(
    ranked.map(async (item) => ({
      id: item._id,
      category: item.category,
      title: item.title,
      created: item.addedAt,
      year: item.year,
      status: item.status,
      rating: item.rating,
      coverImage: await coverUrl(ctx, item.cover),
    })),
  )
}

// ── read shapes ─────────────────────────────────────────────────────────────

/** What a gallery card needs. */
export async function toCard(ctx: QueryCtx, item: Item) {
  return {
    _id: item._id,
    category: item.category,
    title: item.title,
    year: item.year,
    status: item.status,
    rating: item.rating,
    completions: item.completions,
    coverUrl: await coverUrl(ctx, item.cover),
    position: await positionLabel(ctx, item),
  }
}

/** What the detail page needs. */
export async function toDetail(ctx: QueryCtx, item: Item) {
  const {
    titleSort: _sort,
    searchText: _search,
    sourceKey: _key,
    providerCoverUrl,
    cover,
    _creationTime: _created,
    ...rest
  } = item
  return {
    ...rest,
    coverKind: cover?.kind ?? null,
    coverUrl: await coverUrl(ctx, cover),
    hasProviderCover: providerCoverUrl !== null,
  }
}

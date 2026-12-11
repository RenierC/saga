// The item lifecycle: adding an item, its personal changes, editing its details, and removing it with its history,
// plus the shape the item page reads. Other writers to `items`: a start, a finish and the count are
// `model/finishes.ts`'s, progress is `model/progress.ts`'s, the cover `model/covers.ts`'s, and filling details from
// a provider (linking, filling, refresh) is `model/details.ts`'s. The shelf and the palette read in `model/shelf.ts`
// and `model/palette.ts`.
import type { MutationCtx, QueryCtx } from '../_generated/server'
import type { Doc, Id } from '../_generated/dataModel'
import { internal } from '../_generated/api'
import type { Status } from '../shared/status'
import type { Details } from '../shared/details'
import { added } from '../shared/finishes'
import { categoryFacts, initialProgress } from '../shared/categories'
import { sourceKey } from '../shared/sources'
import { titleSort } from '../shared/titles'
import * as valid from '../shared/validators'
import { latest, record, remove as removeEvent } from './events'
import * as finishes from './finishes'
import { coverUrl, deleteUpload } from './covers'

export type Item = Doc<'items'>
export type Source = { provider: string; id: string; url?: string }

export async function getItem(ctx: QueryCtx, id: Id<'items'>) {
  return ctx.db.get('items', id)
}

export async function requireItem(ctx: QueryCtx, id: Id<'items'>) {
  const item = await getItem(ctx, id)
  if (!item) throw new Error('This item no longer exists')
  return item
}

/** What the library search matches: the title, plus the details fields its category is searched by (a book's
 * author). */
export function searchText(title: string, details: Details) {
  const fields = details as Record<string, unknown>
  const extra = categoryFacts(details.category).searchedBy.flatMap((field) =>
    typeof fields[field] === 'string' && fields[field] ? [fields[field]] : [],
  )
  return [title, ...extra].join(' ')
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
  const start = added(status, now)
  const id = await ctx.db.insert('items', {
    category: input.category,
    title,
    titleSort: titleSort(title),
    searchText: searchText(title, details),
    year: valid.year(input.year ?? null),
    description: valid.description(input.description ?? null),
    genres: valid.genres(input.genres ?? []),
    details,
    progress: initialProgress(input.category),
    providerRating: null,
    status,
    rating: null,
    revisit: null,
    note: valid.note(input.note ?? ''),
    completions: start.count,
    source,
    sourceKey: key,
    cover: cover ? { kind: 'url', url: cover } : null,
    providerCoverUrl: source ? cover : null,
    enrichedAt: null,
    addedAt: now,
    updatedAt: now,
  })
  const item = { _id: id, category: input.category }
  for (const { change } of start.events) await record(ctx, item, change, now)
  if (source) await ctx.scheduler.runAfter(0, internal.providers.index.fillFromSource, { itemId: id })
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

/** One personal change. A status goes through `model/finishes.ts`: moving into Completed is a finish. */
export async function update(ctx: MutationCtx, item: Item, change: PersonalChange) {
  const now = Date.now()
  switch (change.field) {
    case 'status': {
      await finishes.move(ctx, item, { kind: 'status', to: change.value }, now)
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

/** The genre backfill (`genreBackfill.ts`): a bounded page of items, with what it needs to look each one up. */
export async function genrePage(ctx: QueryCtx, { cursor, numItems }: { cursor: string | null; numItems: number }) {
  valid.pageSize(numItems)
  const page = await ctx.db.query('items').paginate({ cursor, numItems })
  return {
    cursor: page.continueCursor,
    done: page.isDone,
    items: page.page.map((item) => ({
      id: item._id,
      title: item.title,
      category: item.category,
      source: item.source ? { provider: item.source.provider, id: item.source.id } : null,
      hasGenres: item.genres.length > 0,
    })),
  }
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

// ── read shape ──────────────────────────────────────────────────────────────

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

/**
 * Item Repository
 *
 * Single source of truth for all item data access.
 * All DB queries for items live here — routes call repository methods,
 * never db.select() directly.
 */

import { createHash } from 'node:crypto'
import { db } from '../../db/index'
import {
  items,
  movieDetails,
  bookDetails,
  seriesDetails,
  animeDetails,
  gameDetails,
  externalIds,
  seriesProgress,
  bookProgress,
  animeProgress,
  itemSubmissions,
  itemCovers,
  trackingState,
  trackingActions,
} from '../../db/schema'
import { nanoid } from 'nanoid'
import { summarizeTrackingCompletions } from './trackingActionSummary'
import { eq, like, desc, and, inArray } from 'drizzle-orm'
import type { Item, Category, GalleryItem } from '@saga/shared/types/domain'
import type {
  SeriesDetail,
  BookDetail,
  AnimeDetail,
  SeriesProgress,
  BookProgress,
  AnimeProgress,
} from '../../db/schema'
import { normalizeTitle } from '../shared/utils'
import type {
  CreateItemInput,
  UpdateItemInput,
} from '@saga/shared/types/api'
import { activityLogRepository } from './activityLogRepository'
import type { DecodedLocalCover } from '../services/localCoverService'
import { localCoverUrl } from '../services/localCoverService'

// ─── Item Repository ─────────────────────────────────────────────────────────

export class IdempotencyConflictError extends Error {
  constructor() { super('Idempotency key reused with different payload') }
}

export class IdempotentItemDeletedError extends Error {
  constructor() { super('Original item for this submission no longer exists') }
}
export class LegacyProgressConflictError extends Error { constructor() { super('Scalar progress cannot be edited after episodic tracking starts') } }
export class CompletionBaselineConflictError extends Error { constructor() { super('Completion total cannot be lower than explicit completion logs') } }

function canonicalJson(value: unknown): string {
  const sortKeys = (input: unknown): unknown => {
    if (Array.isArray(input)) return input.map(sortKeys)
    if (input !== null && typeof input === 'object') {
      return Object.fromEntries(Object.entries(input).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0).map(([key, child]) => [key, sortKeys(child)]))
    }
    return input
  }
  return JSON.stringify(sortKeys(value))
}

export class ItemRepository {
  /**
   * Fetch a single item by ID with its category-specific details.
   */
  async findById(id: string) {
    const item = await db.select().from(items).where(eq(items.id, id)).get()
    if (!item) return null

    const details = await this.getDetailsForCategory(item.category as Category, id)
    return { item: item as Item, details }
  }

  /**
   * Fetch all items, optionally filtered by category.
   */
  async findAll(category?: Category) {
    if (category) {
      return db.select().from(items).where(eq(items.category, category)).orderBy(desc(items.updatedAt)).all() as Item[]
    }
    return db.select().from(items).where(inArray(items.category, ['movies', 'books', 'series', 'anime', 'games'])).orderBy(desc(items.updatedAt)).all() as Item[]
  }

  /** Category list plus one joined canonical-progress read; no per-item detail calls or ID-list parameter cap. */
  async findGalleryItems(category?: Category, status?: Item['status']): Promise<GalleryItem[]> {
    if (!category) {
      const listed = await this.findAll()
      return status ? listed.filter(item => item.status === status) : listed
    }
    const filters = status
      ? and(eq(items.category, category), eq(items.status, status))
      : eq(items.category, category)

    if (category === 'anime') {
      const rows = await db.select({ item: items, progress: animeProgress, totalEpisodes: animeDetails.totalEpisodes })
        .from(items)
        .leftJoin(animeProgress, eq(items.id, animeProgress.itemId))
        .leftJoin(animeDetails, eq(items.id, animeDetails.itemId))
        .where(filters)
        .orderBy(desc(items.updatedAt))
        .all()
      return rows.map(({ item, progress, totalEpisodes }) => ({
        ...item,
        category: 'anime',
        notes: item.notes ?? '',
        tags: item.tags ?? '[]',
        ...(progress ? { galleryProgress: { category: 'anime' as const, currentEpisode: progress.episode, totalEpisodes: totalEpisodes ?? null } } : {}),
      }))
    }
    if (category === 'series') {
      const rows = await db.select({ item: items, progress: seriesProgress })
        .from(items)
        .leftJoin(seriesProgress, eq(items.id, seriesProgress.itemId))
        .where(filters)
        .orderBy(desc(items.updatedAt))
        .all()
      return rows.map(({ item, progress }) => ({
        ...item,
        category: 'series',
        notes: item.notes ?? '',
        tags: item.tags ?? '[]',
        ...(progress ? { galleryProgress: { category: 'series' as const, currentSeason: progress.season, currentEpisode: progress.episode } } : {}),
      }))
    }
    if (category === 'books') {
      const rows = await db.select({ item: items, progress: bookProgress })
        .from(items)
        .leftJoin(bookProgress, eq(items.id, bookProgress.itemId))
        .where(filters)
        .orderBy(desc(items.updatedAt))
        .all()
      return rows.map(({ item, progress }) => ({
        ...item,
        category: 'books',
        notes: item.notes ?? '',
        tags: item.tags ?? '[]',
        ...(progress ? { galleryProgress: {
          category: 'books' as const,
          currentPage: progress.currentPage,
          totalPages: progress.totalPages,
          currentChapter: progress.currentChapter ?? null,
          totalChapters: progress.totalChapters ?? null,
        } } : {}),
      }))
    }
    const listed = await this.findAll(category)
    return status ? listed.filter(item => item.status === status) : listed
  }

  /**
   * Create a new item. When a submission key is supplied, its payload fingerprint
   * and original item ID are committed with the item, identity, and queue event.
   */
  create(data: CreateItemInput, submissionKey?: string, localCover?: DecodedLocalCover | null, libraryMode?: string) {
    const fingerprintData = { ...data, localCover: localCover ? { mimeType: localCover.mimeType, digest: localCover.digest } : data.localCover === null ? null : undefined }
    const fingerprint = createHash('sha256').update(canonicalJson(fingerprintData)).digest('hex')
    const outcome = db.transaction((tx) => {
      if (submissionKey) {
        const prior = tx.select().from(itemSubmissions)
          .where(eq(itemSubmissions.submissionKey, submissionKey)).get()
        if (prior) {
          if (prior.payloadFingerprint !== fingerprint) return { kind: 'conflict' as const }
          const original = tx.select().from(items).where(eq(items.id, prior.itemId)).get()
          if (!original) return { kind: 'deleted' as const }
          return { kind: 'item' as const, item: original as Item }
        }
      }

      const id = nanoid()
      const now = new Date().toISOString()
      tx.insert(items).values({
        id,
        category: data.category,
        title: data.title,
        normalizedTitle: normalizeTitle(data.title),
        status: data.status,
        notes: data.notes ?? '',
        rating: data.rating ?? null,
        tags: JSON.stringify(data.tags ?? []),
        coverImage: localCover ? localCoverUrl(id, localCover.digest, libraryMode) : data.coverImage ?? null,
        year: data.year ?? null,
        revisit: null,
        createdAt: now,
        updatedAt: now,
      }).run()

      if (localCover) tx.insert(itemCovers).values({ itemId: id, mimeType: localCover.mimeType, digest: localCover.digest, bytes: localCover.bytes }).run()

      if (data.providerIdentity) {
        tx.insert(externalIds).values({
          id: nanoid(),
          itemId: id,
          source: data.providerIdentity.source,
          externalId: data.providerIdentity.externalId,
          canonicalUrl: data.providerIdentity.canonicalUrl ?? null,
        }).run()
      }

      if (submissionKey) {
        tx.insert(itemSubmissions).values({
          submissionKey,
          payloadFingerprint: fingerprint,
          itemId: id,
        }).run()
      }

      activityLogRepository.logEventInTransaction(tx, {
        itemId: id,
        eventType: 'added_to_queue',
        payload: { title: data.title, category: data.category },
        source: 'direct',
      })

      const item = tx.select().from(items).where(eq(items.id, id)).get() as Item
      return { kind: 'item' as const, item }
    }, { behavior: 'immediate' })

    if (outcome.kind === 'conflict') throw new IdempotencyConflictError()
    if (outcome.kind === 'deleted') throw new IdempotentItemDeletedError()
    return outcome.item
  }

  /**
   * Patch arbitrary fields on an existing item (partial update).
   * Returns the updated item.
   */
  async patchItem(id: string, data: Record<string, unknown>) {
    const now = new Date().toISOString()
    await db.update(items).set({ ...data, updatedAt: now }).where(eq(items.id, id))
    return db.select().from(items).where(eq(items.id, id)).get()
  }

  /** Upgrade only the exact provider header observed by enrichment; never replace a concurrent user edit. */
  async upgradeSteamHeaderCover(id: string, expectedHeader: string, portraitUrl: string): Promise<boolean> {
    const result = await db.update(items)
      .set({ coverImage: portraitUrl, updatedAt: new Date().toISOString() })
      .where(and(eq(items.id, id), eq(items.coverImage, expectedHeader)))
      .returning({ id: items.id })
    return result.length > 0
  }

  /**
   * Update an existing item.
   */
  async update(id: string, data: UpdateItemInput, localCover?: DecodedLocalCover | null, libraryMode?: string) {
    const now = new Date().toISOString()

    // Fetch existing item to diff changes for activity logging
    const existing = await db.select().from(items).where(eq(items.id, id)).get()
    if (!existing) return null

    const prevStatus = existing.status as Item['status']
    const prevRating = existing.rating
    const prevCategory = existing.category as Category
    const prevNotes = existing.notes ?? ''
    const prevTags = existing.tags ?? '[]'
    const prevCoverImage = existing.coverImage
    const prevRevisit = existing.revisit

    const updates: Record<string, unknown> = { updatedAt: now }

    if (data.title !== undefined) {
      updates.title = data.title
      updates.normalizedTitle = normalizeTitle(data.title)
    }
    if (data.status !== undefined) updates.status = data.status
    if (data.notes !== undefined) updates.notes = data.notes
    if (data.rating !== undefined) updates.rating = data.rating
    if (data.tags !== undefined) updates.tags = JSON.stringify(data.tags)
    if (data.coverImage !== undefined) updates.coverImage = data.coverImage
    if (data.year !== undefined) updates.year = data.year
    if (data.consumptionCount !== undefined) updates.consumptionCount = data.consumptionCount
    if (data.revisit !== undefined) updates.revisit = data.revisit

    const coverUrl = localCover ? localCoverUrl(id, localCover.digest, libraryMode) : data.coverImage
    if (coverUrl !== undefined || localCover !== undefined) {
      updates.coverImage = coverUrl ?? null
      db.transaction((tx) => {
        this.applyItemCountCorrection(tx, id, data.consumptionCount)
        tx.update(items).set(updates).where(eq(items.id, id)).run()
        if (localCover) {
          tx.insert(itemCovers).values({ itemId: id, mimeType: localCover.mimeType, digest: localCover.digest, bytes: localCover.bytes, updatedAt: now })
            .onConflictDoUpdate({ target: itemCovers.itemId, set: { mimeType: localCover.mimeType, digest: localCover.digest, bytes: localCover.bytes, updatedAt: now } }).run()
        } else {
          tx.delete(itemCovers).where(eq(itemCovers.itemId, id)).run()
        }
      }, { behavior: 'immediate' })
    } else if (data.consumptionCount !== undefined) {
      db.transaction(tx => {
        this.applyItemCountCorrection(tx, id, data.consumptionCount)
        tx.update(items).set(updates).where(eq(items.id, id)).run()
      }, { behavior: 'immediate' })
    } else {
      await db.update(items).set(updates).where(eq(items.id, id))
    }

    // ── Emit activity events based on diff ──────────────────────────────────

    // Status transitions
    if (data.status !== undefined && data.status !== prevStatus) {
      const category = existing.category as Item['category']
      if (data.status === 'in_progress' && prevStatus === 'watchlist') {
        await activityLogRepository.logEvent({
          itemId: id, eventType: 'started',
          payload: { fromStatus: prevStatus, category },
          source: 'direct',
        })
      } else if (data.status === 'completed') {
        await activityLogRepository.logEvent({
          itemId: id, eventType: 'completed',
          payload: { category, rating: data.rating ?? prevRating, rewatchNumber: null },
          source: 'direct',
        })
      } else if (data.status === 'dropped') {
        await activityLogRepository.logEvent({
          itemId: id, eventType: 'dropped',
          payload: { category, rating: data.rating ?? prevRating },
          source: 'direct',
        })
      } else if (data.status === 'paused') {
        await activityLogRepository.logEvent({
          itemId: id, eventType: 'paused',
          payload: { category },
          source: 'direct',
        })
      } else if (data.status === 'in_progress' && prevStatus === 'paused') {
        await activityLogRepository.logEvent({
          itemId: id, eventType: 'resumed',
          payload: { category },
          source: 'direct',
        })
      }
      // Generic status_changed (covers any other transition)
      await activityLogRepository.logEvent({
        itemId: id, eventType: 'status_changed',
        payload: { from: prevStatus, to: data.status, category },
        source: 'direct',
      })
    }

    // Notes change
    if (data.notes !== undefined && data.notes !== prevNotes) {
      const isDelete = data.notes === ''
      const isEdit = prevNotes.length > 0
      if (isDelete) {
        await activityLogRepository.logEvent({
          itemId: id, eventType: 'note_deleted',
          payload: { prevLength: prevNotes.length },
          source: 'direct',
        })
      } else if (isEdit) {
        await activityLogRepository.logEvent({
          itemId: id, eventType: 'note_edited',
          payload: { contentLength: (data.notes ?? '').length, prevLength: prevNotes.length },
          source: 'direct',
        })
      } else {
        await activityLogRepository.logEvent({
          itemId: id, eventType: 'note_added',
          payload: { contentLength: (data.notes ?? '').length },
          source: 'direct',
        })
      }
    }

    // Tag changes — diff tags array
    if (data.tags !== undefined) {
      const newTags: string[] = data.tags
      const prevArr: string[] = JSON.parse(prevTags || '[]')
      const added = newTags.filter(t => !prevArr.includes(t))
      const removed = prevArr.filter(t => !newTags.includes(t))
      for (const tag of added) {
        await activityLogRepository.logEvent({
          itemId: id, eventType: 'tag_added', payload: { tag }, source: 'direct',
        })
      }
      for (const tag of removed) {
        await activityLogRepository.logEvent({
          itemId: id, eventType: 'tag_removed', payload: { tag }, source: 'direct',
        })
      }
    }

    // Cover change
    if ((data.coverImage !== undefined || localCover !== undefined) && (coverUrl ?? null) !== (prevCoverImage ?? null)) {
      await activityLogRepository.logEvent({
        itemId: id, eventType: 'cover_changed',
        payload: { coverUrl: coverUrl ?? null, prevUrl: prevCoverImage ?? null },
        source: 'direct',
      })
    }

    // Rating change — distinguish cleared vs updated
    if (data.rating !== undefined && data.rating !== prevRating) {
      if (data.rating === null) {
        await activityLogRepository.logEvent({
          itemId: id, eventType: 'rating_cleared',
          payload: { prevRating },
          source: 'direct',
        })
      } else {
        await activityLogRepository.logEvent({
          itemId: id, eventType: 'rated',
          payload: { category: prevCategory, rating: data.rating, prevRating, isFirst: prevRating === null },
          source: 'direct',
        })
      }
    }

    // Revisit toggle
    if (data.revisit !== undefined && data.revisit !== prevRevisit) {
      await activityLogRepository.logEvent({
        itemId: id, eventType: 'revisit_toggled',
        payload: {
          revisit: Boolean(data.revisit),
          prevRevisit: prevRevisit !== null ? Boolean(prevRevisit) : null,
        },
        source: 'direct',
      })
    }

    return (await db.select().from(items).where(eq(items.id, id)).get()) as Item
  }

  /**
   * Delete an item (cascade deletes details via FK).
   */
  async delete(id: string) {
    await db.delete(items).where(eq(items.id, id))
  }

  /**
   * Full-text search across titles.
   */
  async searchItems(query: string, category?: Category) {
    const pattern = `%${query}%`
    const conditions = [like(items.normalizedTitle, pattern)]
    if (category) conditions.push(eq(items.category, category))

    return db
      .select()
      .from(items)
      .where(and(...conditions))
      .orderBy(desc(items.updatedAt))
      .all() as Item[]
  }

  /**
   * Get category-specific details for an item.
   * Returns the raw detail row — caller decides how to use it.
   */
  async getDetailsForCategory(category: Category, itemId: string) {
    switch (category) {
      case 'movies':
        return db.select().from(movieDetails).where(eq(movieDetails.itemId, itemId)).get()
      case 'books': {
        const base = await db.select().from(bookDetails).where(eq(bookDetails.itemId, itemId)).get()
        const progress = await db.select().from(bookProgress).where(eq(bookProgress.itemId, itemId)).get()
        return { ...(base || {}), ...(progress || {}), metadataTotalPages: base?.totalPages ?? null }
      }
      case 'series': {
        const base = await db.select().from(seriesDetails).where(eq(seriesDetails.itemId, itemId)).get()
        const progress = await db.select().from(seriesProgress).where(eq(seriesProgress.itemId, itemId)).get()
        return { ...(base || {}), ...(progress || {}) }
      }
      case 'anime': {
        const base = await db.select().from(animeDetails).where(eq(animeDetails.itemId, itemId)).get()
        const progress = await db.select().from(animeProgress).where(eq(animeProgress.itemId, itemId)).get()
        return { ...(base || {}), ...(progress || {}) }
      }
      case 'games':
        return db.select().from(gameDetails).where(eq(gameDetails.itemId, itemId)).get()
      default:
        return null
    }
  }

  /**
   * Upsert category-specific details for an item.
   */
  async upsertDetails(category: Category, itemId: string, details: Record<string, unknown>) {
    const id = nanoid()

    switch (category) {
      case 'movies':
        await db.delete(movieDetails).where(eq(movieDetails.itemId, itemId))
        await db.insert(movieDetails).values({ id, itemId, ...details } as typeof movieDetails.$inferInsert)
        break
      case 'books':
        await db.delete(bookDetails).where(eq(bookDetails.itemId, itemId))
        await db.insert(bookDetails).values({ id, itemId, ...details } as typeof bookDetails.$inferInsert)
        break
      case 'series':
        await db.delete(seriesDetails).where(eq(seriesDetails.itemId, itemId))
        await db.insert(seriesDetails).values({ id, itemId, ...details } as typeof seriesDetails.$inferInsert)
        break
      case 'anime':
        await db.delete(animeDetails).where(eq(animeDetails.itemId, itemId))
        await db.insert(animeDetails).values({ id, itemId, ...details } as typeof animeDetails.$inferInsert)
        break
      case 'games':
        await this.patchDetail('games', itemId, details)
        break
    }
  }

  /**
   * Get all unique tags across all items.
   */
  async getAllTags(): Promise<string[]> {
    const all = await db.select({ tags: items.tags }).from(items).where(inArray(items.category, ['movies', 'books', 'series', 'anime', 'games'])).all()
    const tagSet = new Set<string>()
    for (const row of all) {
      try {
        const parsed = JSON.parse(row.tags || '[]')
        for (const tag of parsed) tagSet.add(tag)
      } catch { /* skip malformed tags */ }
    }
    return Array.from(tagSet).sort()
  }

  // ─── Simple item lookup (no details join) ─────────────────────────────────

  async findCover(itemId: string) {
    return db.select().from(itemCovers).where(eq(itemCovers.itemId, itemId)).get()
  }

  /**
   * Fetch a single item by ID without category-specific details.
   */
  async findItemOnly(id: string) {
    return db.select().from(items).where(eq(items.id, id)).get()
  }

  // ─── Detail row lookup (no progress merge) ────────────────────────────────

  /**
   * Get category-specific detail row only (no progress merge).
   * Unlike getDetailsForCategory which merges progress for books/series/anime,
   * this returns just the detail table row.
   */
  async getDetail(category: Category, itemId: string) {
    switch (category) {
      case 'movies':
        return db.select().from(movieDetails).where(eq(movieDetails.itemId, itemId)).get()
      case 'books':
        return db.select().from(bookDetails).where(eq(bookDetails.itemId, itemId)).get()
      case 'series':
        return db.select().from(seriesDetails).where(eq(seriesDetails.itemId, itemId)).get()
      case 'anime':
        return db.select().from(animeDetails).where(eq(animeDetails.itemId, itemId)).get()
      case 'games':
        return db.select().from(gameDetails).where(eq(gameDetails.itemId, itemId)).get()
      default:
        return null
    }
  }

  // ─── Typed detail shortcuts ────────────────────────────────────────────────

  /**
   * Get series-specific detail row (typed).
   */
  async getSeriesDetail(itemId: string): Promise<SeriesDetail | undefined> {
    return this.getDetail('series', itemId) as Promise<SeriesDetail | undefined>
  }

  /**
   * Get book-specific detail row (typed).
   */
  async getBookDetail(itemId: string): Promise<BookDetail | undefined> {
    return this.getDetail('books', itemId) as Promise<BookDetail | undefined>
  }

  /**
   * Get anime-specific detail row (typed).
   */
  async getAnimeDetail(itemId: string): Promise<AnimeDetail | undefined> {
    return this.getDetail('anime', itemId) as Promise<AnimeDetail | undefined>
  }

  async patchGameTracking(itemId: string, data: { playtime?: number | null; playedOn?: string | null }) {
    return this.patchDetail('games', itemId, data)
  }

  /**
   * Patch category-specific details — update existing or insert if not exists.
   * Unlike upsertDetails (which deletes+reinserts), this preserves existing fields
   * and only sets the passed ones. Returns the detail row.
   */
  async patchDetail(category: Category, itemId: string, data: Record<string, unknown>) {
    const existing = await this.getDetail(category, itemId)
    if (existing) {
      switch (category) {
        case 'movies':
          await db.update(movieDetails).set(data).where(eq(movieDetails.itemId, itemId))
          break
        case 'books':
          await db.update(bookDetails).set(data).where(eq(bookDetails.itemId, itemId))
          break
        case 'series':
          await db.update(seriesDetails).set(data).where(eq(seriesDetails.itemId, itemId))
          break
        case 'anime':
          await db.update(animeDetails).set(data).where(eq(animeDetails.itemId, itemId))
          break
        case 'games':
          await db.update(gameDetails).set(data).where(eq(gameDetails.itemId, itemId))
          break
      }
    } else {
      const id = nanoid()
      switch (category) {
        case 'movies':
          await db.insert(movieDetails).values({ id, itemId, ...data } as typeof movieDetails.$inferInsert)
          break
        case 'books':
          await db.insert(bookDetails).values({ id, itemId, ...data } as typeof bookDetails.$inferInsert)
          break
        case 'series':
          await db.insert(seriesDetails).values({ id, itemId, ...data } as typeof seriesDetails.$inferInsert)
          break
        case 'anime':
          await db.insert(animeDetails).values({ id, itemId, ...data } as typeof animeDetails.$inferInsert)
          break
        case 'games':
          await db.insert(gameDetails).values({ id, itemId, ...data } as typeof gameDetails.$inferInsert)
          break
      }
    }
    return this.getDetail(category, itemId)
  }

  // ─── Progress ─────────────────────────────────────────────────────────────

  /**
   * Get progress row for an item by category.
   */
  async getProgress(category: 'series' | 'book' | 'anime', itemId: string) {
    switch (category) {
      case 'series':
        return db.select().from(seriesProgress).where(eq(seriesProgress.itemId, itemId)).get()
      case 'book':
        return db.select().from(bookProgress).where(eq(bookProgress.itemId, itemId)).get()
      case 'anime':
        return db.select().from(animeProgress).where(eq(animeProgress.itemId, itemId)).get()
    }
  }

  // ─── Typed progress shortcuts ───────────────────────────────────────────────

  /**
   * Get series progress row (typed).
   */
  async getSeriesProgress(itemId: string): Promise<SeriesProgress | undefined> {
    return this.getProgress('series', itemId) as Promise<SeriesProgress | undefined>
  }

  /**
   * Get book progress row (typed).
   */
  async getBookProgress(itemId: string): Promise<BookProgress | undefined> {
    return this.getProgress('book', itemId) as Promise<BookProgress | undefined>
  }

  /**
   * Get anime progress row (typed).
   */
  async getAnimeProgress(itemId: string): Promise<AnimeProgress | undefined> {
    return this.getProgress('anime', itemId) as Promise<AnimeProgress | undefined>
  }



  /**
   * Upsert progress — update existing or insert if not exists. Returns the progress row.
   */
  async upsertProgress(category: 'series', itemId: string, data: Record<string, unknown>): Promise<SeriesProgress | undefined>
  async upsertProgress(category: 'book', itemId: string, data: Record<string, unknown>): Promise<BookProgress | undefined>
  async upsertProgress(category: 'anime', itemId: string, data: Record<string, unknown>): Promise<AnimeProgress | undefined>
  async upsertProgress(
    category: 'series' | 'book' | 'anime',
    itemId: string,
    data: Record<string, unknown>,
  ): Promise<SeriesProgress | BookProgress | AnimeProgress | undefined> {
    if (category === 'series' || category === 'anime') {
      db.transaction(tx => {
        const tracked = tx.select({ itemId: trackingState.itemId }).from(trackingState).where(eq(trackingState.itemId, itemId)).get()
        if (tracked) throw new LegacyProgressConflictError()
        if (category === 'series') {
          const existing = tx.select().from(seriesProgress).where(eq(seriesProgress.itemId, itemId)).get()
          if (existing) tx.update(seriesProgress).set(data).where(eq(seriesProgress.itemId, itemId)).run()
          else tx.insert(seriesProgress).values({ id: nanoid(), itemId, ...data } as typeof seriesProgress.$inferInsert).run()
        } else {
          const existing = tx.select().from(animeProgress).where(eq(animeProgress.itemId, itemId)).get()
          if (existing) tx.update(animeProgress).set(data).where(eq(animeProgress.itemId, itemId)).run()
          else tx.insert(animeProgress).values({ id: nanoid(), itemId, ...data } as typeof animeProgress.$inferInsert).run()
        }
      }, { behavior: 'immediate' })
      return this.getProgress(category, itemId)
    }
    const existing = await this.getProgress(category, itemId)
    if (existing) {
      await db.update(bookProgress).set(data).where(eq(bookProgress.itemId, itemId))
    } else {
      await db.insert(bookProgress).values({ id: nanoid(), itemId, ...data } as typeof bookProgress.$inferInsert)
    }
    return this.getProgress(category, itemId)
  }

  private applyItemCountCorrection(tx: Parameters<Parameters<typeof db.transaction>[0]>[0], id: string, requested?: number) {
    if (requested === undefined) return
    const state = tx.select().from(trackingState).where(eq(trackingState.itemId, id)).get()
    if (!state) return
    const actions = tx.select().from(trackingActions).where(eq(trackingActions.itemId, id)).all()
    const explicit = summarizeTrackingCompletions(actions).count
    if (requested < explicit) throw new CompletionBaselineConflictError()
    tx.update(trackingState).set({ completionBaseline: requested - explicit }).where(eq(trackingState.itemId, id)).run()
  }

  // ─── External IDs ─────────────────────────────────────────────────────────

  /**
   * Find an external ID link by item ID and source.
   */
  async findExternalId(itemId: string, source: string) {
    return db.select().from(externalIds)
      .where(and(eq(externalIds.itemId, itemId), eq(externalIds.source, source)))
      .get()
  }

  /**
   * Find all external IDs for an item.
   */
  async findExternalIdsByItemId(itemId: string) {
    return db.select().from(externalIds).where(eq(externalIds.itemId, itemId)).all()
  }

  /**
   * Create an external ID for an item. Returns the inserted record.
   */
  async createExternalId(data: { itemId: string; source: string; externalId: string; canonicalUrl: string | null }) {
    const id = nanoid()
    await db.insert(externalIds).values({
      id,
      itemId: data.itemId,
      source: data.source,
      externalId: data.externalId,
      canonicalUrl: data.canonicalUrl,
    })
    return { id, ...data }
  }

  // ─── External IDs (all sources) ──────────────────────────────────────────

  /**
   * Find all external ID links for an item (all sources).
   */
  async findAllExternalIds(itemId: string) {
    return db.select().from(externalIds).where(eq(externalIds.itemId, itemId)).all()
  }
}

export const itemRepository = new ItemRepository()

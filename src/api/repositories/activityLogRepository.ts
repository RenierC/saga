/**
 * Activity Log Repository
 *
 * Single source of truth for all activity log access.
 * Every meaningful interaction with an item is recorded as an immutable event row.
 * The items table stays as the fast snapshot; activity_log is the append-only history.
 */

import { db } from '../../db/index'
import { activityLog, items } from '../../db/schema'
import { nanoid } from 'nanoid'
import { eq, desc, and, gte, lte } from 'drizzle-orm'
import type {
  ActivityEventType,
  ActivitySource,
  ActivityPayload,
  ProgressPayload,
} from '@saga/shared/types'
import type { ActivityLogEntry, ActivityLogEntryJoined } from '../../db/schema'

export type LogEventOptions = {
  itemId: string
  eventType: ActivityEventType
  payload: ActivityPayload
  source?: ActivitySource
  sourceId?: string
  eventTime?: string  // ISO 8601 — defaults to now
}

type ActivityTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0]

export class ActivityLogRepository {
  /**
   * Emit a single activity event.
   * Returns the created log entry.
   */
  async logEvent(opts: LogEventOptions): Promise<ActivityLogEntry> {
    const id = nanoid()
    const now = opts.eventTime ?? new Date().toISOString()

    await db.insert(activityLog).values({
      id,
      itemId: opts.itemId,
      eventType: opts.eventType,
      eventTime: now,
      payload: JSON.stringify(opts.payload),
      source: opts.source ?? 'direct',
      sourceId: opts.sourceId ?? null,
      createdAt: now,
    })

    return (await db.select().from(activityLog).where(eq(activityLog.id, id)).get())!
  }

  /** Append an event using the caller's synchronous SQLite transaction. */
  logEventInTransaction(tx: ActivityTransaction, opts: LogEventOptions): ActivityLogEntry {
    const id = nanoid()
    const now = opts.eventTime ?? new Date().toISOString()
    const row = {
      id,
      itemId: opts.itemId,
      eventType: opts.eventType,
      eventTime: now,
      payload: JSON.stringify(opts.payload),
      source: opts.source ?? 'direct',
      sourceId: opts.sourceId ?? null,
      createdAt: now,
    }
    tx.insert(activityLog).values(row).run()
    return row as ActivityLogEntry
  }

  /**
   * Log a progress event with the correct payload shape for the category.
   */
  async logProgress(opts: {
    itemId: string
    category: 'anime' | 'books' | 'series' | 'games' | 'movies'
    episode?: number
    chapter?: number
    season?: number
    total?: number | null
    totalKnown: boolean
    currentPage?: number
    totalPages?: number | null
    pagesRead?: number
    playtimeHours?: number
    runtimeMinutes?: number | null
    source?: ActivitySource
    eventTime?: string
  }): Promise<ActivityLogEntry> {
    const payload: ProgressPayload = (() => {
      switch (opts.category) {
        case 'anime':
          return {
            category: 'anime',
            episode: opts.episode ?? 1,
            total: opts.total ?? null,
            totalKnown: opts.totalKnown,
          }
        case 'books':
          if (opts.currentPage !== undefined) return {
            category: 'books',
            currentPage: opts.currentPage,
            totalPages: opts.totalPages ?? null,
            pagesRead: opts.currentPage,
          }
          return {
            category: 'books',
            chapter: opts.chapter ?? 1,
            total: opts.total ?? null,
            totalKnown: opts.totalKnown,
            pagesRead: opts.pagesRead ?? 0,
          }
        case 'series':
          return {
            category: 'series',
            season: opts.season ?? 1,
            episode: opts.episode ?? 1,
            total: opts.total ?? null,
          }
        case 'games':
          return {
            category: 'games',
            playtimeHours: opts.playtimeHours ?? 0,
          }
        case 'movies':
          return {
            category: 'movies',
            runtimeMinutes: opts.runtimeMinutes ?? null,
          }
      }
    })()

    return this.logEvent({
      itemId: opts.itemId,
      eventType: 'progressed',
      payload,
      source: opts.source,
      eventTime: opts.eventTime,
    })
  }

  /**
   * Get the activity history for a single item.
   */
  async getForItem(itemId: string): Promise<ActivityLogEntry[]> {
    return db
      .select()
      .from(activityLog)
      .where(eq(activityLog.itemId, itemId))
      .orderBy(desc(activityLog.eventTime))
      .all()
  }

  /**
   * Get activity within a date range, optionally filtered.
   */
  async query(opts: {
    from?: string      // ISO date
    to?: string        // ISO date
    category?: string
    eventType?: ActivityEventType
    itemId?: string
    limit?: number
  }): Promise<ActivityLogEntryJoined[]> {
    const conditions = []

    if (opts.from) conditions.push(gte(activityLog.eventTime, opts.from))
    if (opts.to)   conditions.push(lte(activityLog.eventTime, opts.to))
    if (opts.itemId) conditions.push(eq(activityLog.itemId, opts.itemId))
    if (opts.eventType) conditions.push(eq(activityLog.eventType, opts.eventType))
    if (opts.category) conditions.push(eq(items.category, opts.category as typeof items.category.enumValues[number]))

    const rows = db
      .select({
        // activity_log columns
        id: activityLog.id,
        itemId: activityLog.itemId,
        eventType: activityLog.eventType,
        eventTime: activityLog.eventTime,
        payload: activityLog.payload,
        source: activityLog.source,
        sourceId: activityLog.sourceId,
        createdAt: activityLog.createdAt,
        // joined item category as fallback when payload.category is missing
        itemCategory: items.category,
      })
      .from(activityLog)
      .leftJoin(items, eq(activityLog.itemId, items.id))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(activityLog.eventTime))
      .limit(opts.limit ?? 200)
      .all()

    return rows
  }

  /**
   * Get activity summary stats for a date range.
   */
  async getSummary(from: string, to: string, category?: string) {
    const rows = await this.query({ from, to: `${to}T23:59:59.999Z`, category })

    const byCategory: Record<string, number> = {}
    const byType: Record<string, number> = {}

    // Group by category from payload
    for (const row of rows) {
      byType[row.eventType] = (byType[row.eventType] ?? 0) + 1
      try {
        const p = JSON.parse(row.payload)
        const cat = p.category ?? (row as any).itemCategory ?? 'unknown'
        byCategory[cat] = (byCategory[cat] ?? 0) + 1
      } catch {
        byCategory['unknown'] = (byCategory['unknown'] ?? 0) + 1
      }
    }

    // Streak: count consecutive days with activity
    const daySet = new Set<string>()
    for (const row of rows) {
      daySet.add(row.eventTime.slice(0, 10))
    }
    const sortedDays = [...daySet].sort().reverse()
    let streak = 0
    const today = new Date().toISOString().slice(0, 10)
    let check = today
    while (sortedDays.includes(check)) {
      streak++
      const d = new Date(check)
      d.setDate(d.getDate() - 1)
      check = d.toISOString().slice(0, 10)
    }

    return {
      totalEvents: rows.length,
      byCategory,
      byType,
      streakDays: streak,
    }
  }
}

export const activityLogRepository = new ActivityLogRepository()

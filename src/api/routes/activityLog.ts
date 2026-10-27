/**
 * Activity Log routes — GET /activity-log
 *
 * Query heat map, calendar, and per-item timelines from the activity_log table.
 */
import { Hono } from 'hono'
import { activityLogRepository } from '../repositories/activityLogRepository'
import type { ActivityEventType } from '@saga/shared/types'
import { ActivityEventTypeEnum, CategoryEnum } from '@saga/shared/types'

const api = new Hono()

// ─── GET /activity-log ────────────────────────────────────────────────────────

api.get('/', async (c) => {
  const itemId       = c.req.query('item_id')
  const category     = c.req.query('category')
  const eventType    = c.req.query('event_type') as ActivityEventType | undefined
  const from         = c.req.query('from')
  const to           = c.req.query('to')
  const limit        = parseInt(c.req.query('limit') ?? '200', 10)
  const group        = c.req.query('group') as 'day' | 'week' | 'month' | undefined

  // Validate enum values
  if (eventType && !ActivityEventTypeEnum.options.includes(eventType as any)) {
    return c.json({ error: `Invalid event_type. Options: ${ActivityEventTypeEnum.options.join(', ')}` }, 400)
  }
  if (category && !CategoryEnum.options.includes(category as any)) {
    return c.json({ error: `Invalid category. Options: ${CategoryEnum.options.join(', ')}` }, 400)
  }
  if (group && !['day', 'week', 'month'].includes(group)) {
    return c.json({ error: 'group must be day | week | month' }, 400)
  }

  // ── Heat map / calendar aggregation ────────────────────────────────────────
  // When group is specified, return a date-keyed aggregation grid
  if (group) {
    const fromDate = from ?? new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
    const toDate   = to   ?? new Date().toISOString().slice(0, 10)

    const rows = await activityLogRepository.query({ from: fromDate, to: `${toDate}T23:59:59.999Z`, category: category ?? undefined, limit: 1000 })

    // Build a map: date → { count, categories: Record<string,number> }
    const dayMap: Record<string, { count: number; categories: Record<string, number> }> = {}
    for (const row of rows) {
      const date = groupDate(row.eventTime, group)
      if (!dayMap[date]) dayMap[date] = { count: 0, categories: {} }
      dayMap[date].count++
      try {
        const p = JSON.parse(row.payload)
        const cat = (p as any).category ?? (row as any).itemCategory ?? 'unknown'
        dayMap[date].categories[cat] = (dayMap[date].categories[cat] ?? 0) + 1
      } catch { /* noop */ }
    }

    // Determine primary category for each day (most events)
    const grid = Object.entries(dayMap).map(([date, { count, categories }]) => {
      const primary = (Object.entries(categories) as [string, number][])
        .sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
      return { date, count, primaryCategory: primary, categories }
    })

    // Fill in missing days in the range with zero-activity entries
    const filled = fillDateRange(fromDate, toDate, group, grid)
    return c.json({ group, from: fromDate, to: toDate, entries: filled })
  }

  // ── Summary (always returned alongside events when from/to provided) ─────────
  let summary = null
  if (from && to) {
    summary = await activityLogRepository.getSummary(from, to, category)
  }

  // ── Plain event list ────────────────────────────────────────────────────────
  const events = await activityLogRepository.query({
    itemId: itemId ?? undefined,
    eventType,
    category,
    from,
    to: to ? `${to}T23:59:59.999Z` : undefined,
    limit,
  })

  // Parse payload JSON for each row
  const parsed = events.map(row => ({
    ...row,
    payload: (() => { try { return JSON.parse(row.payload) } catch { return null } })(),
  }))

  return c.json({ events: parsed, summary })
})

// ─── Heat map helper: fill gaps in date range ─────────────────────────────────

type HeatMapEntry = {
  date: string
  count: number
  primaryCategory: string | null
  categories: Record<string, number>
}

function groupDate(iso: string, group: 'day' | 'week' | 'month'): string {
  const date = new Date(iso)
  if (group === 'month') return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-01`
  if (group === 'week') {
    const day = date.getUTCDay()
    date.setUTCDate(date.getUTCDate() - (day === 0 ? 6 : day - 1))
    return date.toISOString().slice(0, 10)
  }
  return iso.slice(0, 10)
}

function fillDateRange(
  from: string,
  to: string,
  group: 'day' | 'week' | 'month',
  data: HeatMapEntry[],
): HeatMapEntry[] {
  const map = new Map(data.map(d => [d.date, d]))
  const result: HeatMapEntry[] = []
  // The activity buckets are keyed by UTC dates in groupDate. Parse the
  // requested YYYY-MM-DD range as UTC midnights and keep every cursor
  // operation in UTC as well; otherwise the result depends on the host TZ.
  const cursor = new Date(`${from}T00:00:00.000Z`)
  const end = new Date(`${to}T00:00:00.000Z`)

  while (cursor <= end) {
    const key = cursor.toISOString().slice(0, 10)
    if (group === 'week') {
      // Snap to Monday of the week
      const day = cursor.getUTCDay()
      const diff = (day === 0 ? -6 : 1 - day)
      cursor.setUTCDate(cursor.getUTCDate() + diff)
      const monday = cursor.toISOString().slice(0, 10)
      if (!map.has(monday)) {
        result.push({ date: monday, count: 0, primaryCategory: null, categories: {} })
      } else {
        result.push(map.get(monday)!)
      }
      cursor.setUTCDate(cursor.getUTCDate() + 7) // advance past the week
      continue
    } else if (group === 'month') {
      // Snap to 1st of month
      const monthKey = `${cursor.getUTCFullYear()}-${String(cursor.getUTCMonth() + 1).padStart(2, '0')}-01`
      if (!map.has(monthKey)) {
        result.push({ date: monthKey, count: 0, primaryCategory: null, categories: {} })
      } else {
        result.push(map.get(monthKey)!)
      }
      // Normalize before changing month so dates like March 31 do not
      // overflow April and skip a bucket.
      cursor.setUTCDate(1)
      cursor.setUTCMonth(cursor.getUTCMonth() + 1)
      continue
    } else {
      // day — no snapping
      result.push(map.get(key) ?? { date: key, count: 0, primaryCategory: null, categories: {} })
      cursor.setUTCDate(cursor.getUTCDate() + 1)
    }
  }

  return result
}

export default api

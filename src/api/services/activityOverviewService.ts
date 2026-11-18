import { CategoryEnum, type ActivityOverviewQuery, type ActivityOverviewTitleQuery, type ActivityOverview, type ActivityOverviewRecord } from '@saga/shared/types'
import { normalizeGenres } from './genreMetadata'
import { activityOverviewRepository } from '../repositories/activityOverviewRepository'

type Query = ActivityOverviewQuery | ActivityOverviewTitleQuery
type Data = ReturnType<typeof activityOverviewRepository.read>
type Item = Data['titles'][number]
const previewLimit = 3

function objectPayload(raw: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(raw)
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
  } catch { return {} }
}
function iso(value: string | null | undefined): string | null {
  return value && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null
}
function inPeriod(at: string | null, query: Query): boolean {
  if (!query.from || !query.to) return true
  return at !== null && at >= new Date(query.from).toISOString() && at < new Date(query.to).toISOString()
}
function validatePeriod(query: Query) {
  if ((query.from === undefined) !== (query.to === undefined) || (query.from && query.to && (!Number.isFinite(Date.parse(query.from)) || !Number.isFinite(Date.parse(query.to)) || Date.parse(query.from) >= Date.parse(query.to)))) throw new Error('Invalid activityOverview period')
}
function sorted(records: ActivityOverviewRecord[]) {
  return records.sort((a, b) => (b.recordedAt ?? '').localeCompare(a.recordedAt ?? '') || a.id.localeCompare(b.id))
}
function numberValue(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}
function positive(value: unknown): value is number { return numberValue(value) && value > 0 }
function episodeNumbers(value: unknown): number[] {
  return Array.isArray(value) && value.every(n => typeof n === 'number' && Number.isInteger(n) && n > 0) ? value : []
}
function identity(item: Item) {
  return { itemId: item.id, title: item.title, category: CategoryEnum.parse(item.category), coverImage: item.coverImage, rating: item.rating, recordsEndpoint: `/api/activity/titles/${encodeURIComponent(item.id)}/records` }
}
function appreciation(items: Item[]) {
  const counts = new Map<number, number>()
  let sum = 0
  for (const item of items) {
    if (item.rating !== null && item.rating >= 0 && item.rating <= 10) {
      sum += item.rating
      counts.set(item.rating, (counts.get(item.rating) ?? 0) + 1)
    }
  }
  const ratedCount = [...counts.values()].reduce((a, b) => a + b, 0)
  return { ratedCount, unratedCount: items.length - ratedCount, meanRating: ratedCount ? sum / ratedCount : null, distribution: [...counts].sort(([a], [b]) => a - b).map(([rating, count]) => ({ rating, count })) }
}

function titleSummary(records: ActivityOverviewRecord[], counts: Record<string, number>, retainedMarks: number): string {
  const parts: string[] = []
  if (counts.completion) parts.push(counts.completion === 1 ? 'Completion logged' : `${counts.completion} completion logs`)
  if (retainedMarks) parts.push(`${retainedMarks} episode${retainedMarks === 1 ? '' : 's'} marked watched`)

  const position = records.find(record => record.kind === 'progress' && record.context && (
    numberValue(record.context.currentPage) || numberValue(record.context.pagesRead) ||
    numberValue(record.context.chapter) || numberValue(record.context.playtimeHours) ||
    (numberValue(record.context.episode) && !('seasonKey' in record.context))
  ))?.context
  if (position) {
    if (numberValue(position.currentPage) || numberValue(position.pagesRead)) {
      parts.push(`At page ${numberValue(position.currentPage) ? position.currentPage : position.pagesRead}`)
    } else if (numberValue(position.chapter)) parts.push(`At chapter ${position.chapter}`)
    else if (numberValue(position.playtimeHours)) parts.push(`${position.playtimeHours} h recorded total`)
    else if (numberValue(position.episode)) {
      parts.push(positive(position.season) ? `At S${position.season} E${position.episode}` : `At episode ${position.episode}`)
    }
  } else if (!retainedMarks && counts.progress) {
    parts.push(records.find(record => record.kind === 'progress')!.description)
  }

  const status = records.find(record => record.kind === 'status')
  if (status) parts.push(status.description)
  if (counts.reflection) parts.push('Reflection changed')
  if (counts.rating) parts.push('Rating changed')
  if (counts.correction) parts.push('Tracking corrected')
  return parts.join(' · ') || records[0]?.description || 'Recorded activity'
}

function reconcile(data: Data, query: Query) {
  validatePeriod(query)
  const journal = new Map<string, ActivityOverviewRecord[]>()
  const eligible = new Set<string>()
  const actionKey = (itemId: string, actionId: string) => `${itemId}\0${actionId}`
  const actions = new Map(data.actions.map(action => [actionKey(action.itemId, action.actionId), action]))
  const reversed = new Set(data.actions.flatMap(action => action.reversesActionId ? [actionKey(action.itemId, action.reversesActionId)] : []))
  const marks = new Map<string, typeof data.actions[number]>()
  const retainedMarkCounts = new Map<string, number>()
  const totals = { progressRecords: 0, completionLogs: 0, completedStatusRecords: 0, episodeMarksAdded: 0, additions: 0 }
  const add = (itemId: string, record: ActivityOverviewRecord) => {
    if (!inPeriod(record.recordedAt, query)) return
    const records = journal.get(itemId) ?? []
    records.push(record)
    journal.set(itemId, records)
  }
  for (const action of [...data.actions].sort((a, b) => a.itemId.localeCompare(b.itemId) || a.revision - b.revision || a.id.localeCompare(b.id))) {
    const key = actionKey(action.itemId, action.actionId)
    const payload = objectPayload(action.payload)
    const recordedAt = iso(action.recordedAt)
    if (action.type === 'undo') {
      add(action.itemId, { id: action.id, recordedAt, kind: 'correction', description: 'Reversed an earlier action', context: { targetActionId: action.reversesActionId } })
      continue
    }
    if (reversed.has(key)) {
      add(action.itemId, { id: action.id, recordedAt, kind: 'correction', description: `Later reversed: ${action.type.replace(/_/g, ' ')}`, context: { actionId: action.actionId, occurredAt: iso(action.occurredAt) } })
      continue
    }
    if (action.type === 'log_completion') {
      if (inPeriod(recordedAt, query)) { totals.completionLogs++; eligible.add(action.itemId) }
      add(action.itemId, { id: action.id, recordedAt, kind: 'completion', description: 'Completion logged', context: { occurredAt: iso(action.occurredAt) } })
    } else if (['mark_only', 'mark_next', 'mark_through', 'unmark'].includes(action.type)) {
      const season = typeof payload.seasonKey === 'string' ? payload.seasonKey : null
      const additions = episodeNumbers(payload.additions)
      const removals = episodeNumbers(payload.removals)
      if (season) {
        const prefix = `${action.itemId}\0${action.runId}\0${season}\0`
        for (const number of removals) marks.delete(prefix + number)
        for (const number of additions) if (!marks.has(prefix + number)) marks.set(prefix + number, action)
      }
      const verb = action.type === 'unmark' ? 'Unmarked' : action.type === 'mark_through' ? 'Marked through' : 'Marked'
      const episode = numberValue(payload.episode) ? ` episode ${payload.episode}` : ' episode marks'
      add(action.itemId, { id: action.id, recordedAt, kind: 'progress', description: `${verb}${episode}${season?.startsWith('s:') ? ` in season ${season.slice(2)}` : ''}`, context: { seasonKey: season, episode: payload.episode, additions, removals, occurredAt: iso(action.occurredAt) } })
    } else if (action.type === 'start_new_run') {
      add(action.itemId, { id: action.id, recordedAt, kind: 'progress', description: 'Started a new viewing' })
    }
  }
  for (const action of marks.values()) if (inPeriod(iso(action.recordedAt), query)) {
    totals.episodeMarksAdded++
    eligible.add(action.itemId)
    retainedMarkCounts.set(action.itemId, (retainedMarkCounts.get(action.itemId) ?? 0) + 1)
  }

  // New transitions share a sourceId; pair these exact causal identities first.
  const lifecycleTypes: Record<string, string> = { completed: 'completed', started: 'in_progress', resumed: 'in_progress', dropped: 'dropped', paused: 'paused' }
  const activity = [...data.activity].sort((a, b) => (iso(a.createdAt) ?? '').localeCompare(iso(b.createdAt) ?? '') || a.id.localeCompare(b.id))
  const paired = new Set<string>()
  const identifiedLifecycle = new Map<string, string[]>()
  const identifiedStatus = new Map<string, string[]>()
  const transitionKey = (itemId: string, sourceId: string, to: string) => `${itemId}\\0${sourceId}\\0${to}`
  for (const row of activity) {
    const sourceId = row.sourceId
    if (!sourceId) continue
    if (lifecycleTypes[row.eventType]) {
      const key = transitionKey(row.itemId, sourceId, lifecycleTypes[row.eventType]!)
      identifiedLifecycle.set(key, [...(identifiedLifecycle.get(key) ?? []), row.id])
    } else if (row.eventType === 'status_changed') {
      const to = objectPayload(row.payload).to
      if (typeof to !== 'string') continue
      const key = transitionKey(row.itemId, sourceId, to)
      identifiedStatus.set(key, [...(identifiedStatus.get(key) ?? []), row.id])
    }
  }
  for (const [key, lifecycleIds] of identifiedLifecycle) {
    const statusIds = identifiedStatus.get(key) ?? []
    for (let i = 0; i < Math.min(lifecycleIds.length, statusIds.length); i++) paired.add(lifecycleIds[i]!)
  }

  // Old rows have no causal link; retain the historical 5s heuristic only for those rows.
  const legacyLifecycle = new Map<string, { type: string; at: number; id: string }>()
  for (const row of activity) {
    if (row.sourceId) continue
    const at = iso(row.createdAt) ?? iso(row.eventTime)
    const timestamp = at ? Date.parse(at) : NaN
    if (lifecycleTypes[row.eventType]) {
      legacyLifecycle.set(row.itemId, { type: lifecycleTypes[row.eventType]!, at: timestamp, id: row.id })
    } else if (row.eventType === 'status_changed') {
      const payload = objectPayload(row.payload)
      const previous = legacyLifecycle.get(row.itemId)
      if (previous && previous.type === payload.to && Number.isFinite(timestamp) && timestamp - previous.at >= 0 && timestamp - previous.at <= 5000) paired.add(previous.id)
      legacyLifecycle.delete(row.itemId)
    }
  }
  for (const row of activity) {
    const payload = objectPayload(row.payload)
    const recordedAt = iso(row.createdAt) ?? iso(row.eventTime)
    if (typeof payload.actionId === 'string' && actions.has(actionKey(row.itemId, payload.actionId))) continue
    if (paired.has(row.id)) continue
    const record = (kind: ActivityOverviewRecord['kind'], description: string, context?: Record<string, unknown>) => add(row.itemId, { id: row.id, recordedAt, kind, description, ...(context ? { context } : {}) })
    switch (row.eventType) {
      case 'progressed': {
        if (inPeriod(recordedAt, query)) totals.progressRecords++
        let description = 'Progress context recorded'
        if (numberValue(payload.currentPage) || numberValue(payload.pagesRead)) {
          const page = numberValue(payload.currentPage) ? payload.currentPage : payload.pagesRead
          description = `Recorded page position: ${page}`
          if (positive(page) && inPeriod(recordedAt, query)) eligible.add(row.itemId)
        } else if (numberValue(payload.chapter)) {
          description = `Recorded chapter position: ${payload.chapter}`
          if (positive(payload.chapter) && inPeriod(recordedAt, query)) eligible.add(row.itemId)
        } else if (numberValue(payload.episode)) {
          description = `Recorded ${positive(payload.season) ? `season ${payload.season}, ` : ''}episode position: ${payload.episode}`
          if (positive(payload.episode) && inPeriod(recordedAt, query)) eligible.add(row.itemId)
        } else if (typeof payload.playtimeHours === 'number' && Number.isFinite(payload.playtimeHours)) description = `Recorded playtime position: ${payload.playtimeHours} hours`
        record('progress', description, payload)
        break
      }
      case 'completed':
        if (inPeriod(recordedAt, query)) { totals.completedStatusRecords++; eligible.add(row.itemId) }
        record('status', 'Status changed to completed', payload)
        break
      case 'status_changed': {
        const to = typeof payload.to === 'string' ? payload.to : 'unknown'
        if (to === 'completed' && inPeriod(recordedAt, query)) { totals.completedStatusRecords++; eligible.add(row.itemId) }
        record('status', `Status changed to ${to.replace(/_/g, ' ')}`, payload)
        break
      }
      case 'started': case 'dropped': case 'paused': case 'resumed':
        record('status', `Status ${row.eventType}`, payload)
        break
      case 'added_to_queue':
        if (inPeriod(recordedAt, query)) totals.additions++
        record('addition', 'Added to library')
        break
      case 'note_added': case 'note_edited': case 'note_deleted':
        record('reflection', 'Reflection changed (historical text is not retained)', { contentLength: payload.contentLength })
        break
      case 'rated': case 'rating_cleared':
        record('rating', 'Saved rating changed', payload)
        break
    }
  }
  for (const records of journal.values()) sorted(records)
  return { journal, eligible, totals, retainedMarkCounts }
}

export class ActivityOverviewService {
  overview(query: ActivityOverviewQuery): ActivityOverview {
    const data = activityOverviewRepository.read(query.category)
    const { journal, eligible, totals, retainedMarkCounts } = reconcile(data, query)
    const byId = new Map(data.titles.map(item => [item.id, item]))
    const eligibleItems = data.titles.filter(item => eligible.has(item.id))
    const genreMap = new Map(data.details.map(detail => [detail.itemId, normalizeGenres(detail.genres)]))
    const groups = new Map<string, { labels: Set<string>; ids: Set<string> }>()
    let missing = 0
    for (const item of eligibleItems) {
      const genres = genreMap.get(item.id) ?? []
      if (!genres.length) missing++
      for (const genre of genres) {
        const key = genre.toLocaleLowerCase('en-US')
        const group = groups.get(key) ?? { labels: new Set<string>(), ids: new Set<string>() }
        group.labels.add(genre)
        group.ids.add(item.id)
        groups.set(key, group)
      }
    }
    const page = (additions: boolean) => {
      const rows = [...journal].flatMap(([itemId, records]) => {
        const item = byId.get(itemId)
        const selected = records.filter(record => (record.kind === 'addition') === additions)
        return item && selected.length ? [{ item, records: selected }] : []
      }).sort((a, b) => (b.records[0]?.recordedAt ?? '').localeCompare(a.records[0]?.recordedAt ?? '') || a.item.id.localeCompare(b.item.id))
      return { total: rows.length, offset: query.offset, limit: query.limit, hasMore: query.offset + query.limit < rows.length, titles: rows.slice(query.offset, query.offset + query.limit).map(({ item, records }) => {
        const counts: Record<string, number> = {}
        for (const record of records) counts[record.kind] = (counts[record.kind] ?? 0) + 1
        const summary = titleSummary(records, counts, retainedMarkCounts.get(item.id) ?? 0)
        return { ...identity(item), records: records.slice(0, previewLimit), recordCount: records.length, firstRecordedAt: records[records.length - 1]?.recordedAt ?? null, latestRecordedAt: records[0]?.recordedAt ?? null, summary, counts }
      }) }
    }
    return {
      period: { from: query.from ? new Date(query.from).toISOString() : null, to: query.to ? new Date(query.to).toISOString() : null, basis: 'recordedAt', category: query.category ?? null },
      totals, appreciation: appreciation(eligibleItems),
      genreCoverage: { basis: 'retained episode marks, completion evidence, and positive recorded positions', eligibleTitleCount: eligibleItems.length, missingGenreTitleCount: missing, genres: [...groups.values()].map(group => {
        const items = [...group.ids].flatMap(id => { const item = byId.get(id); return item ? [item] : [] }).sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id))
        return { genre: [...group.labels].sort((a, b) => a.localeCompare(b))[0]!, titleCount: items.length, appreciation: appreciation(items), titles: items.map(identity) }
      }).sort((a, b) => a.genre.localeCompare(b.genre)) },
      journal: page(false), additions: page(true),
    }
  }
  titleRecords(itemId: string, query: ActivityOverviewTitleQuery) {
    const data = activityOverviewRepository.read(query.category, itemId)
    const records = (reconcile(data, query).journal.get(itemId) ?? []).filter(record => query.scope === 'all' || (record.kind === 'addition') === (query.scope === 'additions'))
    return { itemId, total: records.length, offset: query.offset, limit: query.limit, hasMore: query.offset + query.limit < records.length, records: records.slice(query.offset, query.offset + query.limit) }
  }
}
export const activityOverviewService = new ActivityOverviewService()

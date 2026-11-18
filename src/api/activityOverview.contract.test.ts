import { beforeAll, describe, expect, test } from 'bun:test'
import { ActivityOverviewSchema, ActivityOverviewTitleRecordsSchema, type Category } from '@saga/shared/types'
import { app } from './app'
import { ensureDatabaseReady, db } from '../db'
import { activityLog, animeDetails, bookDetails, gameDetails, items, movieDetails, seriesDetails, trackingActions, trackingRuns } from '../db/schema'
import { eq } from 'drizzle-orm'
import { activityOverviewRepository } from './repositories/activityOverviewRepository'

beforeAll(() => ensureDatabaseReady())
const id = () => crypto.randomUUID()
function title(category: Category, rating: number | null = null, genres?: string[]) {
  const itemId = id()
  db.insert(items).values({ id: itemId, category, title: itemId, normalizedTitle: itemId, rating }).run()
  if (genres) {
    const values = { id: id(), itemId, genres: JSON.stringify(genres) }
    switch (category) {
      case 'movies': db.insert(movieDetails).values(values).run(); break
      case 'books': db.insert(bookDetails).values(values).run(); break
      case 'games': db.insert(gameDetails).values(values).run(); break
      case 'anime': db.insert(animeDetails).values(values).run(); break
      case 'series': db.insert(seriesDetails).values(values).run(); break
    }
  }
  return itemId
}
function event(itemId: string, eventType: string, payload: unknown, at: string, eventId: string = id(), sourceId: string | null = null) {
  db.insert(activityLog).values({ id: eventId, itemId, eventType, payload: JSON.stringify(payload), createdAt: at, eventTime: at, sourceId }).run()
}
function run(itemId: string) {
  const runId = id()
  db.insert(trackingRuns).values({ id: runId, itemId, sequence: 1, startedAt: '2050-01-01T00:00:00Z', activeSeasonKey: 's:1' }).run()
  return runId
}
function action(itemId: string, runId: string, actionId: string, type: string, revision: number, at: string, payload: unknown, reversesActionId: string | null = null) {
  db.insert(trackingActions).values({ id: id(), itemId, runId, actionId, type, revision, recordedAt: at, occurredAt: null, payload: JSON.stringify(payload), fingerprint: id(), reversesActionId }).run()
}
async function overview(params: Record<string, string> = {}) {
  const response = await app.request(`/api/activity?${new URLSearchParams(params)}`)
  expect(response.status).toBe(200)
  return ActivityOverviewSchema.parse(await response.json())
}
async function records(itemId: string, params: Record<string, string> = {}) {
  const response = await app.request(`/api/activity/titles/${itemId}/records?${new URLSearchParams(params)}`)
  expect(response.status).toBe(200)
  return ActivityOverviewTitleRecordsSchema.parse(await response.json())
}
const range = (year: number) => ({ from: `${year}-01-01T00:00:00Z`, to: `${year + 1}-01-01T00:00:00Z` })

describe('activityOverview data foundation', () => {
  test('validates boundaries, normalizes offsets, and uses inclusive and exclusive recorded times', async () => {
    for (const query of ['from=2020-01-01T00:00:00Z', 'from=2020-02-01T00:00:00Z&to=2020-01-01T00:00:00Z', 'category=food', 'limit=0']) {
      expect((await app.request(`/api/activity?${query}`)).status).toBe(400)
    }
    expect((await app.request('/api/activity/titles/%20/records')).status).toBe(400)
    const itemId = title('books')
    event(itemId, 'progressed', { currentPage: 1 }, '2041-01-01T04:00:00Z')
    event(itemId, 'progressed', { currentPage: 2 }, '2041-02-01T04:00:00Z')
    const result = await overview({ from: '2041-01-01T00:00:00-04:00', to: '2041-02-01T00:00:00-04:00' })
    expect(result.period.from).toBe('2041-01-01T04:00:00.000Z')
    expect(result.totals.progressRecords).toBe(1)
    expect((await records(itemId)).total).toBe(2)
  })
  test('complete aggregation and bounded previews with deterministic title and exact record pagination', async () => {
    const itemId = title('movies')
    for (let i = 0; i < 1001; i++) event(itemId, 'progressed', {}, '2042-01-01T00:00:00Z', `bulk-${String(i).padStart(4, '0')}`)
    for (let i = 0; i < 4; i++) { const other = title('movies'); event(other, 'added_to_queue', {}, '2042-01-01T00:00:00Z'); event(other, 'note_added', { contentLength: 4 }, '2042-01-01T00:00:00Z') }
    const first = await overview({ ...range(2042), limit: '2' })
    const second = await overview({ ...range(2042), limit: '2', offset: '2' })
    const third = await overview({ ...range(2042), limit: '2', offset: '4' })
    expect(first.totals.progressRecords).toBe(1001)
    expect(first.journal.total).toBe(5)
    expect(new Set([...first.journal.titles, ...second.journal.titles, ...third.journal.titles].map(t => t.itemId)).size).toBe(5)
    expect(first.additions.total).toBe(4)
    expect(second.additions.hasMore).toBe(false)
    const all = [...first.journal.titles, ...second.journal.titles, ...third.journal.titles]
    expect(all.find(t => t.itemId === itemId)).toMatchObject({ recordCount: 1001, records: [{ id: 'bulk-0000' }, { id: 'bulk-0001' }, { id: 'bulk-0002' }] })
    expect(await records(itemId, { ...range(2042), offset: '1000' })).toMatchObject({ total: 1001, hasMore: false, records: [{ id: 'bulk-1000' }] })
  })
  test('scopes records before pagination and keeps overview previews aligned', async () => {
    const itemId = title('books', null, ['Drama'])
    for (let i = 0; i < 27; i++) {
      event(itemId, 'added_to_queue', {}, `2051-01-${String(i + 1).padStart(2, '0')}T01:00:00Z`)
      event(itemId, 'progressed', { currentPage: i + 1 }, `2051-01-${String(i + 1).padStart(2, '0')}T02:00:00Z`)
    }
    event(itemId, 'progressed', { currentPage: 99 }, '2052-01-01T00:00:00Z')
    const result = await overview({ ...range(2051), category: 'books' })
    const journal = result.journal.titles.find(item => item.itemId === itemId)!
    const added = result.additions.titles.find(item => item.itemId === itemId)!
    expect(journal.recordCount).toBe(27)
    expect(journal.latestRecordedAt).toBe('2051-01-27T02:00:00.000Z')
    expect(journal.records[0]?.description).toBe('Recorded page position: 27')
    expect(added.recordCount).toBe(27)
    const activity = await records(itemId, { ...range(2051), scope: 'activity', limit: '25' })
    const additions = await records(itemId, { ...range(2051), scope: 'additions', limit: '25', offset: '25' })
    expect(activity).toMatchObject({ total: 27, hasMore: true, offset: 0 })
    expect(activity.records.every(record => record.kind !== 'addition')).toBe(true)
    expect(additions).toMatchObject({ total: 27, hasMore: false, offset: 25 })
    expect(additions.records).toHaveLength(2)
    expect(additions.records.every(record => record.kind === 'addition')).toBe(true)
    expect((await records(itemId, range(2051))).total).toBe(54)
    expect((await records(itemId, { ...range(2051), scope: 'activity', category: 'games' })).total).toBe(0)
    expect((await app.request(`/api/activity/titles/${itemId}/records?scope=wrong`)).status).toBe(400)
  })
  test('reconciles item-scoped actions and outside-period reversals, retaining original mark provenance', async () => {
    const first = title('series', null, ['Drama'])
    const second = title('series', null, ['drama'])
    const firstRun = run(first), secondRun = run(second)
    action(first, firstRun, 'same', 'mark_only', 1, '2043-01-02T00:00:00Z', { seasonKey: 's:1', additions: [1], removals: [] })
    action(first, firstRun, 'remove', 'unmark', 2, '2043-01-03T00:00:00Z', { seasonKey: 's:1', additions: [], removals: [1] })
    action(first, firstRun, 'undo-remove', 'undo', 3, '2044-01-01T00:00:00Z', {}, 'remove')
    action(first, firstRun, 'done', 'log_completion', 4, '2043-01-04T00:00:00Z', {})
    action(first, firstRun, 'undo-done', 'undo', 5, '2044-01-02T00:00:00Z', {}, 'done')
    action(second, secondRun, 'same', 'log_completion', 1, '2043-01-02T00:00:00Z', {})
    event(second, 'progressed', { actionId: 'same' }, '2043-01-02T00:00:00Z')
    const result = await overview(range(2043))
    expect(result.totals).toMatchObject({ episodeMarksAdded: 1, completionLogs: 1, progressRecords: 0 })
    expect(result.journal.titles.find(item => item.itemId === first)?.summary).toContain('1 episode marked watched')
    expect(result.genreCoverage.genres).toHaveLength(1)
    expect(result.genreCoverage.genres[0]?.titleCount).toBe(2)
    const firstRecords = await records(first, range(2043))
    expect(firstRecords.records.filter(r => r.kind === 'correction')).toHaveLength(2)
    const secondRecords = await records(second, range(2043))
    expect(secondRecords.records[0]?.context?.occurredAt).toBeNull()
  })
  test('zero and malformed evidence does not qualify; legacy endpoints and game snapshots remain context', async () => {
    const series = title('series', null, ['Drama']), book = title('books', null, ['Drama']), game = title('games', null, ['Drama'])
    const r = run(series)
    action(series, r, 'start', 'start_new_run', 0, '2045-01-01T00:00:00Z', {})
    action(series, r, 'unmark', 'unmark', 3, '2045-01-01T00:00:02Z', { seasonKey: 's:1', additions: [], removals: [2] })
    action(series, r, 'bad', 'mark_only', 1, '2045-01-01T00:00:00Z', { seasonKey: 's:1', additions: {}, removals: 'bad' })
    action(series, r, 'zero', 'mark_only', 2, '2045-01-01T00:00:01Z', { seasonKey: 's:1', additions: [], removals: [] })
    event(book, 'progressed', { currentPage: 0, pagesRead: 0 }, '2045-01-02T00:00:00Z')
    event(game, 'progressed', { playtimeHours: 123 }, '2045-01-02T00:00:00Z')
    let result = await overview(range(2045))
    expect(result.genreCoverage.eligibleTitleCount).toBe(0)
    expect(result.totals.episodeMarksAdded).toBe(0)
    event(book, 'progressed', { currentPage: 42, pagesRead: 42 }, '2045-01-03T00:00:00Z')
    result = await overview(range(2045))
    expect(result.genreCoverage.eligibleTitleCount).toBe(1)
    expect((await records(book, range(2045))).records[0]?.description).toContain('page position: 42')
    expect(result.journal.titles.find(item => item.itemId === book)?.summary).toBe('At page 42')
    expect(result.journal.titles.find(item => item.itemId === book)?.records[0]).toMatchObject({ recordedAt: '2045-01-03T00:00:00.000Z', description: 'Recorded page position: 42' })
    expect((await records(game, range(2045))).records[0]?.description).toContain('playtime position: 123')
  })
  test('pairs lifecycle rows across milliseconds without erasing later transitions', async () => {
    const itemId = title('movies')
    event(itemId, 'completed', {}, '2046-01-01T00:00:00.000Z')
    event(itemId, 'status_changed', { from: 'watchlist', to: 'completed' }, '2046-01-01T00:00:00.003Z')
    event(itemId, 'status_changed', { from: 'completed', to: 'watchlist' }, '2046-01-02T00:00:00Z')
    event(itemId, 'completed', {}, '2046-01-03T00:00:00Z')
    event(itemId, 'status_changed', { from: 'watchlist', to: 'completed' }, '2046-01-03T00:00:00.002Z')
    const result = await overview(range(2046))
    expect(result.totals).toMatchObject({ completionLogs: 0, completedStatusRecords: 2 })
    expect((await records(itemId, range(2046))).total).toBe(3)
  })
  test('pairs linked transitions by exact identity across interleaving and tied timestamps', async () => {
    const itemId = title('movies')
    const at = '2048-06-01T00:00:00.000Z'
    event(itemId, 'completed', {}, at, 'life-a', 'transition-a')
    event(itemId, 'completed', {}, at, 'life-b', 'transition-b')
    event(itemId, 'status_changed', { from: 'watchlist', to: 'completed' }, at, 'status-b', 'transition-b')
    event(itemId, 'status_changed', { from: 'watchlist', to: 'completed' }, at, 'status-a', 'transition-a')
    event(itemId, 'completed', {}, at, 'life-unmatched', 'transition-unmatched')
    event(itemId, 'status_changed', { from: 'watchlist', to: 'completed' }, at, 'status-other', 'different-transition')
    event(itemId, 'completed', {}, at, 'legacy-life')
    event(itemId, 'status_changed', { from: 'watchlist', to: 'completed' }, at, 'legacy-status')

    const result = await overview(range(2048))
    expect(result.totals.completedStatusRecords).toBe(5)
    expect((await records(itemId, range(2048))).total).toBe(5)
  })
  test('real PATCH writer shares transition identity and timestamp on both lifecycle rows', async () => {
    const created = await app.request('/api/items', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category: 'movies', title: 'Lifecycle writer regression' }),
    })
    expect(created.status).toBe(201)
    const { item } = await created.json()
    const patched = await app.request(`/api/items/${item.id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'completed' }),
    })
    expect(patched.status).toBe(200)
    const rows = db.select().from(activityLog).where(eq(activityLog.itemId, item.id)).all()
    const lifecycle = rows.find(row => row.eventType === 'completed')!
    const status = rows.find(row => row.eventType === 'status_changed')!
    expect(lifecycle.sourceId).toBeTruthy()
    expect(status.sourceId).toBe(lifecycle.sourceId)
    expect(status.createdAt).toBe(lifecycle.createdAt)
    expect(status.eventTime).toBe(lifecycle.eventTime)
    expect((await overview()).totals.completedStatusRecords).toBeGreaterThanOrEqual(1)
    expect((await records(item.id)).records.filter(record => record.kind === 'status')).toHaveLength(1)
  })
  test('five-category genres and current appreciation include only eligible supporting titles', async () => {
    for (const [category, rating] of [['movies', 0], ['books', 10], ['series', null], ['anime', 5], ['games', 5]] as const) {
      const itemId = title(category, rating, ['Drama', 'Mystery'])
      event(itemId, 'completed', {}, '2047-01-01T00:00:00Z')
    }
    const additionOnly = title('movies', 10, ['Drama'])
    event(additionOnly, 'added_to_queue', {}, '2047-01-01T00:00:00Z')
    const unknown = title('books')
    event(unknown, 'completed', {}, '2047-01-01T00:00:00Z')
    const excluded = title('movies', 10, ['Drama'])
    event(excluded, 'added_to_queue', {}, '2047-01-01T00:00:00Z')
    event(excluded, 'rated', {}, '2047-01-01T00:00:00Z')
    event(excluded, 'note_added', { contentLength: 12 }, '2047-01-01T00:00:00Z')
    const result = await overview(range(2047))
    expect(result.genreCoverage.eligibleTitleCount).toBe(6)
    expect(result.journal.titles.some(item => item.itemId === additionOnly)).toBe(false)
    expect(result.additions.titles.some(item => item.itemId === additionOnly)).toBe(true)
    expect((await records(additionOnly, range(2047))).total).toBe(1)
    expect(result.genreCoverage.missingGenreTitleCount).toBe(1)
    expect(result.genreCoverage.genres.map(g => g.titleCount)).toEqual([5, 5])
    expect(result.appreciation).toMatchObject({ ratedCount: 4, unratedCount: 2, meanRating: 5 })
    expect(result.genreCoverage.genres[0]?.appreciation.distribution).toContainEqual({ rating: 0, count: 1 })
    expect((await overview({ ...range(2047), category: 'games' })).genreCoverage.eligibleTitleCount).toBe(1)
  })
  test('unexpected repository failures are server errors without internal details', async () => {
    const original = activityOverviewRepository.read
    activityOverviewRepository.read = () => { throw new Error('private internal failure') }
    try {
      const response = await app.request('/api/activity')
      expect(response.status).toBe(500)
      expect(await response.text()).not.toContain('private internal failure')
    } finally { activityOverviewRepository.read = original }
  })
})

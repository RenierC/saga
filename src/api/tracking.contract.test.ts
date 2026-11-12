import { beforeAll, describe, expect, test } from 'bun:test'
import { db, ensureDatabaseReady, sqlite } from '../db'
import { items } from '../db/schema'
import { eq } from 'drizzle-orm'
import { app } from './app'
import { itemRepository } from './repositories/itemRepository'

async function create(category: 'series' | 'anime' | 'movies' = 'series', consumptionCount?: number) {
  const title = `Tracking fixture ${crypto.randomUUID()}`
  const response = await app.request('/api/items', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ category, title }) })
  expect(response.status).toBe(201)
  const body = await response.json() as { item: { id: string } }
  if (consumptionCount !== undefined) await itemRepository.update(body.item.id, { consumptionCount })
  return body.item.id
}

async function command(itemId: string, body: Record<string, unknown>) {
  return app.request(`/api/items/${itemId}/tracking`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
}

async function tracking(itemId: string) {
  const response = await app.request(`/api/items/${itemId}/tracking`)
  expect(response.status).toBe(200)
  return response.json() as Promise<any>
}

describe('episodic tracking command contract', () => {
  beforeAll(() => ensureDatabaseReady())
  test('first mark is atomic, preserves legacy evidence, and replays without duplication', async () => {
    const id = await create('series')
    expect((await app.request(`/api/items/${id}/series-progress`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ season: 3, episode: 8 }) })).status).toBe(200)
    expect((await tracking(id)).tracked).toBe(false)
    expect((sqlite.query('SELECT count(*) AS n FROM tracking_runs WHERE item_id = ?').get(id) as { n: number }).n).toBe(0)
    expect((sqlite.query('SELECT count(*) AS n FROM tracking_actions WHERE item_id = ?').get(id) as { n: number }).n).toBe(0)
    const first = { actionId: 'first', expectedRevision: 0, type: 'mark_next' }
    expect((await command(id, first)).status).toBe(200)
    expect((await command(id, first)).status).toBe(200)
    expect((await (await app.request(`/api/items/${id}`)).json() as any).details).toMatchObject({ season: 3, episode: 8 })
    const stale = await command(id, { actionId: 'second', expectedRevision: 0, type: 'mark_next' })
    expect(stale.status).toBe(409)
    expect((await command(id, { actionId: 'second', expectedRevision: 1, type: 'mark_next' })).status).toBe(200)
    const view = await tracking(id)
    expect(view).toMatchObject({ revision: 2, frontier: 2, watchedCount: 2, legacyPosition: { season: 3, episode: 8 } })
    expect(view.actions.map((a: any) => a.actionId)).toEqual(['first', 'second'])
    expect(view.marks.map((m: any) => m.episodeNumber)).toEqual([1, 2])
  })
  test('first mark for a fresh item updates compatibility progress', async () => {
    const id = await create('series')
    expect((await command(id, { type: 'mark_next', actionId: 'first', expectedRevision: 0 })).status).toBe(200)
    expect((await (await app.request(`/api/items/${id}`)).json() as any).details).toMatchObject({ season: 1, episode: 1 })
    expect((await tracking(id))).toMatchObject({ frontier: 1, watchedCount: 1, legacyPosition: null })
  })
  test('keeps legacy position as evidence and creates a truly empty first run', async () => {
    const id = await create('series')
    expect((await app.request(`/api/items/${id}/series-progress`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ season: 3, episode: 8 }) })).status).toBe(200)
    const before = await tracking(id)
    expect(before).toMatchObject({ tracked: false, watchedCount: 0, frontier: 0, legacyPosition: { season: 3, episode: 8 } })
    const started = await command(id, { actionId: 'start-1', expectedRevision: 0, type: 'start_tracking' })
    expect(started.status).toBe(200)
    const projection = await tracking(id)
    expect(projection).toMatchObject({ tracked: true, revision: 1, watchedCount: 0, frontier: 0, legacyPosition: { season: 3, episode: 8 }, activeRun: { sequence: 1 } })
    expect(projection.marks).toEqual([])
    expect((await app.request(`/api/items/${id}/series-progress`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ season: 1, episode: 4 }) })).status).toBe(409)
    const detail = await (await app.request(`/api/items/${id}`)).json() as any
    expect(detail.details).toMatchObject({ season: 3, episode: 8 })
    const gallery = await (await app.request('/api/items?category=series')).json() as any
    expect(gallery.items.find((item: any) => item.id === id).galleryProgress).toMatchObject({ currentSeason: 3, currentEpisode: 8 })
  })

  test('derives sparse count/frontier and supports Only, Through, Unmark, season activation and run undo', async () => {
    const id = await create()
    await command(id, { actionId: 'start', expectedRevision: 0, type: 'start_tracking' })
    const through = await command(id, { actionId: 'through4', expectedRevision: 1, type: 'mark_through', season: 1, episode: 4 })
    expect(through.status).toBe(200)
    const sparse = await command(id, { actionId: 'only8', expectedRevision: 2, type: 'mark_only', season: 1, episode: 8 })
    expect(sparse.status).toBe(200)
    let view = await tracking(id)
    expect(view).toMatchObject({ watchedCount: 5, frontier: 4 })
    expect(view.marks.map((mark: any) => mark.episodeNumber)).toEqual([1, 2, 3, 4, 8])
    await command(id, { actionId: 'unmark2', expectedRevision: 3, type: 'unmark', season: 1, episode: 2 })
    view = await tracking(id)
    expect(view).toMatchObject({ watchedCount: 4, frontier: 1 })
    await command(id, { actionId: 'reactivate-prefix', expectedRevision: 4, type: 'mark_through', season: 1, episode: 4 })
    await command(id, { actionId: 'browse-s2', expectedRevision: 5, type: 'activate_season', season: 2 })
    view = await tracking(id)
    expect(view).toMatchObject({ watchedCount: 0, frontier: 0, activeRun: { activeSeasonKey: 's:2' } })
    expect(view.marks.map((mark: any) => mark.episodeNumber)).toEqual([1, 2, 3, 4, 8])
    await command(id, { actionId: 'through-s2', expectedRevision: 6, type: 'mark_through', season: 2, episode: 2 })
    const newRun = await command(id, { actionId: 'new-run', expectedRevision: 7, type: 'start_new_run' })
    expect(newRun.status).toBe(200)
    const undone = await command(id, { actionId: 'undo-run', expectedRevision: 8, type: 'undo', targetActionId: 'new-run' })
    expect(undone.status).toBe(200)
    view = await tracking(id)
    expect(view).toMatchObject({ activeRun: { sequence: 1, activeSeasonKey: 's:2' }, watchedCount: 2, frontier: 2 })
    expect(view.runs).toHaveLength(2)
  })

  test('resolves each semantic next action against the latest sparse active-season frontier', async () => {
    const id = await create()
    await command(id, { actionId: 'semantic-start', expectedRevision: 0, type: 'start_tracking' })
    await command(id, { actionId: 'semantic-one', expectedRevision: 1, type: 'mark_only', season: 1, episode: 1 })
    await command(id, { actionId: 'semantic-gap', expectedRevision: 2, type: 'mark_only', season: 1, episode: 5 })
    const second = await command(id, { actionId: 'semantic-next-2', expectedRevision: 3, type: 'mark_next' })
    expect(second.status).toBe(200)
    const third = await command(id, { actionId: 'semantic-next-3', expectedRevision: 4, type: 'mark_next' })
    expect(third.status).toBe(200)
    const view = await tracking(id)
    expect(view.marks.map((mark: any) => mark.episodeNumber)).toEqual([1, 2, 3, 5])
    expect(view.actions.filter((action: any) => action.type === 'mark_next').map((action: any) => action.payload.episode)).toEqual([2, 3])
    const retry = await command(id, { actionId: 'semantic-next-2', expectedRevision: 3, type: 'mark_next' })
    expect(retry.status).toBe(200)
    const retriedBody = await retry.json() as any
    expect(retriedBody).toMatchObject({ replayed: true, projection: { revision: 5 }, action: { actionId: 'semantic-next-2', payload: { episode: 2 } } })
    expect(retriedBody.projection.marks.map((mark: any) => mark.episodeNumber)).toEqual([1, 2, 3, 5])
  })

  test('keeps explicit cross-season API edits distinct from guide browsing and activation', async () => {
    const id = await create()
    await command(id, { actionId: 'cross-season-start', expectedRevision: 0, type: 'start_tracking' })
    const edit = await command(id, { actionId: 'explicit-season-two', expectedRevision: 1, type: 'mark_only', season: 2, episode: 5 })
    expect(edit.status).toBe(200)
    const view = await tracking(id)
    expect(view.activeRun.activeSeasonKey).toBe('s:1')
    expect(view.marks.map((mark: any) => [mark.seasonKey, mark.episodeNumber])).toEqual([['s:2', 5]])
  })

  test('deduplicates retries before revisions and rejects a reused ID with different intent', async () => {
    const id = await create()
    const start = { actionId: 'retry-start', expectedRevision: 0, type: 'start_tracking' }
    await command(id, start)
    await command(id, { actionId: 'later', expectedRevision: 1, type: 'mark_only', season: 1, episode: 8 })
    const replay = await command(id, start)
    expect(replay.status).toBe(200)
    expect(await replay.json()).toMatchObject({ replayed: true, projection: { revision: 2, watchedCount: 1 } })
    const conflict = await command(id, { ...start, type: 'start_new_run' })
    expect(conflict.status).toBe(409)
  })

  test('appends the exact tracking event once, including on replay', async () => {
    const id = await create()
    const start = { actionId: 'event-start', expectedRevision: 0, type: 'start_tracking' }
    expect((await command(id, start)).status).toBe(200)
    expect((await command(id, start)).status).toBe(200)
    const rows = sqlite.query('SELECT event_type, event_time, created_at, source, source_id, payload FROM activity_log WHERE item_id=? AND source_id=?').all(id, start.actionId) as Array<{ event_type: string; event_time: string; created_at: string; source: string; source_id: string; payload: string }>
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ event_type: 'progressed', source: 'direct', source_id: start.actionId })
    expect(rows[0]!.event_time).toBe(rows[0]!.created_at)
    expect(JSON.parse(rows[0]!.payload)).toEqual({ category: 'series', trackingAction: 'start_tracking', actionId: start.actionId, payload: { legacyPosition: { season: null, episode: null }, completionBaseline: 0 }, occurredAt: null, reversesActionId: null })
  })

  test('serializes revision races and rejects stale episode Undo without overwriting later work', async () => {
    const id = await create()
    await command(id, { actionId: 'start', expectedRevision: 0, type: 'start_tracking' })
    const [left, right] = await Promise.all([
      command(id, { actionId: 'race-left', expectedRevision: 1, type: 'mark_only', season: 1, episode: 1 }),
      command(id, { actionId: 'race-right', expectedRevision: 1, type: 'mark_only', season: 1, episode: 2 }),
    ])
    expect([left.status, right.status].sort()).toEqual([200, 409])
    const successful = left.status === 200 ? 'race-left' : 'race-right'
    const current = await tracking(id)
    const winnerEpisode = current.marks[0].episodeNumber
    await command(id, { actionId: 'later-mark', expectedRevision: current.revision, type: 'mark_only', season: 1, episode: winnerEpisode + 4 })
    const afterLater = await tracking(id)
    const stale = await command(id, { actionId: 'stale-undo', expectedRevision: afterLater.revision, type: 'undo', targetActionId: successful })
    expect(stale.status).toBe(409)
    expect((await tracking(id)).marks.map((mark: any) => mark.episodeNumber).sort((a: number, b: number) => a - b)).toEqual([winnerEpisode, winnerEpisode + 4])
  })

  test('completion logs are independent, repeatable, undated when correcting, and preserve baseline corrections', async () => {
    const id = await create('series', 3)
    await command(id, { actionId: 'start', expectedRevision: 0, type: 'start_tracking' })
    const first = await command(id, { actionId: 'completion-1', expectedRevision: 1, type: 'log_completion', occurredAt: null })
    expect(first.status).toBe(200)
    expect(await itemRepository.findItemOnly(id)).toMatchObject({ consumptionCount: 4 })
    const second = await command(id, { actionId: 'completion-2', expectedRevision: 2, type: 'log_completion' })
    expect(second.status).toBe(200)
    let view = await tracking(id)
    expect(view).toMatchObject({ completionCount: 5, explicitCompletionCount: 2 })
    expect(view.actions.find((action: any) => action.actionId === 'completion-1').occurredAt).toBeNull()
    expect(view.actions.find((action: any) => action.actionId === 'completion-2').occurredAt).not.toBeNull()
    const correction = await app.request(`/api/items/${id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ consumptionCount: 10 }) })
    expect(correction.status).toBe(200)
    view = await tracking(id)
    expect(view.completionCount).toBe(10)
    const belowExplicit = await app.request(`/api/items/${id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ consumptionCount: 1 }) })
    expect(belowExplicit.status).toBe(409)
    const undoLatest = await command(id, { actionId: 'undo-latest', expectedRevision: view.revision, type: 'undo', targetActionId: 'completion-2' })
    expect(undoLatest.status).toBe(200)
    view = await tracking(id)
    expect(view).toMatchObject({ completionCount: 9, explicitCompletionCount: 1 })
    const undoPrior = await command(id, { actionId: 'undo-prior', expectedRevision: view.revision, type: 'undo', targetActionId: 'completion-1' })
    expect(undoPrior.status).toBe(200)
    expect(await itemRepository.findItemOnly(id)).toMatchObject({ consumptionCount: 8 })
  })

  test('keeps completion reversal lookup scoped to its item when action IDs are reused', async () => {
    const firstId = await create()
    const secondId = await create()
    for (const id of [firstId, secondId]) {
      expect((await command(id, { actionId: 'shared-start', expectedRevision: 0, type: 'start_tracking' })).status).toBe(200)
      expect((await command(id, { actionId: 'shared-completion', expectedRevision: 1, type: 'log_completion' })).status).toBe(200)
    }
    expect((await command(firstId, { actionId: 'first-undo', expectedRevision: 2, type: 'undo', targetActionId: 'shared-completion' })).status).toBe(200)
    expect((await command(secondId, { actionId: 'second-undo', expectedRevision: 2, type: 'undo', targetActionId: 'shared-completion' })).status).toBe(200)
    for (const id of [firstId, secondId]) {
      expect(await tracking(id)).toMatchObject({ completionCount: 0, explicitCompletionCount: 0 })
    }
  })

  test('undoes the latest unreversed completion among unrelated actions and prior reversals', async () => {
    const id = await create('series', 2)
    const other = await create()
    await command(id, { actionId: 'start', expectedRevision: 0, type: 'start_tracking' })
    await command(other, { actionId: 'start', expectedRevision: 0, type: 'start_tracking' })
    await command(id, { actionId: 'shared-completion', expectedRevision: 1, type: 'log_completion' })
    await command(other, { actionId: 'shared-completion', expectedRevision: 1, type: 'log_completion' })
    await command(other, { actionId: 'other-undo', expectedRevision: 2, type: 'undo', targetActionId: 'shared-completion' })
    await command(id, { actionId: 'middle-mark', expectedRevision: 2, type: 'mark_next' })
    await command(id, { actionId: 'completion-two', expectedRevision: 3, type: 'log_completion' })
    await command(id, { actionId: 'completion-three', expectedRevision: 4, type: 'log_completion' })
    expect((await command(id, { actionId: 'wrong-undo', expectedRevision: 5, type: 'undo', targetActionId: 'completion-two' })).status).toBe(409)
    expect((await command(id, { actionId: 'undo-three', expectedRevision: 5, type: 'undo', targetActionId: 'completion-three' })).status).toBe(200)
    expect((await command(id, { actionId: 'undo-two', expectedRevision: 6, type: 'undo', targetActionId: 'completion-two' })).status).toBe(200)
    expect(await tracking(id)).toMatchObject({ revision: 7, explicitCompletionCount: 1, completionCount: 3 })
    expect((await command(id, { actionId: 'undo-one', expectedRevision: 7, type: 'undo', targetActionId: 'shared-completion' })).status).toBe(200)
    expect(await tracking(id)).toMatchObject({ explicitCompletionCount: 0, completionCount: 2 })
  })

  test('includes semantic next-episode edits in the stale season Undo guard', async () => {
    const id = await create()
    await command(id, { actionId: 'next-guard-start', expectedRevision: 0, type: 'start_tracking' })
    await command(id, { actionId: 'next-guard-first', expectedRevision: 1, type: 'mark_next' })
    await command(id, { actionId: 'next-guard-second', expectedRevision: 2, type: 'mark_next' })
    expect((await command(id, { actionId: 'next-guard-undo', expectedRevision: 3, type: 'undo', targetActionId: 'next-guard-first' })).status).toBe(409)
    expect((await tracking(id)).marks.map((mark: any) => mark.episodeNumber)).toEqual([1, 2])
  })

  test('rejects a below-explicit mixed-field total without changing any field or baseline', async () => {
    const id = await create('series', 2)
    await app.request(`/api/items/${id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: 'in_progress', notes: 'Original note' }) })
    await command(id, { actionId: 'mixed-start', expectedRevision: 0, type: 'start_tracking' })
    await command(id, { actionId: 'mixed-log-1', expectedRevision: 1, type: 'log_completion' })
    await command(id, { actionId: 'mixed-log-2', expectedRevision: 2, type: 'log_completion' })
    const before = sqlite.query('SELECT status, notes, consumption_count FROM items WHERE id=?').get(id)
    const baselineBefore = sqlite.query('SELECT completion_baseline FROM tracking_state WHERE item_id=?').get(id)
    const response = await app.request(`/api/items/${id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: 'paused', notes: 'Must not persist', consumptionCount: 1 }) })
    expect(response.status).toBe(409)
    expect(sqlite.query('SELECT status, notes, consumption_count FROM items WHERE id=?').get(id)).toEqual(before)
    expect(sqlite.query('SELECT completion_baseline FROM tracking_state WHERE item_id=?').get(id)).toEqual(baselineBefore)
    expect(await tracking(id)).toMatchObject({ completionCount: 4, explicitCompletionCount: 2 })
  })

  test('keeps unknown baseline unknown and rolls back state, action, event and projection together', async () => {
    const id = await create()
    await db.update(items).set({ consumptionCount: null }).where(eq(items.id, id))
    await command(id, { actionId: 'start', expectedRevision: 0, type: 'start_tracking' })
    await command(id, { actionId: 'unknown-log', expectedRevision: 1, type: 'log_completion', occurredAt: null })
    expect(await itemRepository.findItemOnly(id)).toMatchObject({ consumptionCount: null })
    expect(await tracking(id)).toMatchObject({ completionCount: null, explicitCompletionCount: 1 })

    const triggers = [
      "CREATE TRIGGER tracking_action_fail BEFORE INSERT ON tracking_actions WHEN NEW.action_id = 'action-failure' BEGIN SELECT RAISE(ABORT, 'intentional tracking action failure'); END",
      "CREATE TRIGGER tracking_count_fail BEFORE UPDATE OF consumption_count ON items WHEN OLD.id = '" + id + "' BEGIN SELECT RAISE(ABORT, 'intentional tracking projection failure'); END",
      "CREATE TRIGGER tracking_activity_fail BEFORE INSERT ON activity_log WHEN NEW.source_id = 'activity-failure' BEGIN SELECT RAISE(ABORT, 'intentional tracking activity failure'); END",
    ]
    const names = ['tracking_action_fail', 'tracking_count_fail', 'tracking_activity_fail']
    try {
      for (let index = 0; index < triggers.length; index++) {
        const current = await tracking(id)
        const before = {
          revision: current.revision,
          marks: current.marks,
          actions: current.actions.length,
          activity: (sqlite.query('SELECT COUNT(*) AS count FROM activity_log WHERE item_id=?').get(id) as { count: number }).count,
          item: sqlite.query('SELECT consumption_count FROM items WHERE id=?').get(id),
          baseline: sqlite.query('SELECT completion_baseline FROM tracking_state WHERE item_id=?').get(id),
        }
        sqlite.exec(triggers[index]!)
        const actionId = ['action-failure', 'count-failure', 'activity-failure'][index]!
        const failed = await command(id, { actionId, expectedRevision: current.revision, type: index === 1 ? 'log_completion' : 'mark_next' })
        expect(failed.status).toBe(500)
        const after = await tracking(id)
        expect(after.revision).toBe(before.revision)
        expect(after.marks).toEqual(before.marks)
        expect(after.actions).toHaveLength(before.actions)
        expect((sqlite.query('SELECT COUNT(*) AS count FROM activity_log WHERE item_id=?').get(id) as { count: number }).count).toBe(before.activity)
        expect(sqlite.query('SELECT consumption_count FROM items WHERE id=?').get(id)).toEqual(before.item)
        expect(sqlite.query('SELECT completion_baseline FROM tracking_state WHERE item_id=?').get(id)).toEqual(before.baseline)
        sqlite.exec(`DROP TRIGGER ${names[index]}`)
      }
    } finally {
      for (const name of names) sqlite.exec(`DROP TRIGGER IF EXISTS ${name}`)
    }
  })

  test('validates category, ownership, safe bounds, and selected-record anime sequence', async () => {
    const movie = await create('movies')
    expect((await app.request(`/api/items/${movie}/tracking`)).status).toBe(400)
    const anime = await create('anime')
    await command(anime, { actionId: 'start', expectedRevision: 0, type: 'start_tracking' })
    expect((await command(anime, { actionId: 'wrong-season', expectedRevision: 1, type: 'mark_only', season: 2, episode: 1 })).status).toBe(400)
    expect((await command(anime, { actionId: 'too-large', expectedRevision: 1, type: 'mark_only', season: 1, episode: Number.MAX_SAFE_INTEGER + 1 })).status).toBe(400)
    expect((await command('missing', { actionId: 'missing', expectedRevision: 0, type: 'start_tracking' })).status).toBe(404)
    const foreign = await create()
    expect((await command(foreign, { actionId: 'not-your-item-run', expectedRevision: 0, type: 'undo', targetActionId: 'start' })).status).toBe(409)
    expect((await tracking(foreign)).tracked).toBe(false)
  })
})

import { beforeAll, describe, expect, test } from 'bun:test'

Bun.env.SAGA_DB_PATH ??= ':memory:'
const { ensureDatabaseReady, sqlite } = await import('../db')
const { createApp } = await import('./app')
const { ResolveService } = await import('./services/resolveService')
const { itemRepository } = await import('./repositories/itemRepository')

const headers = (key?: string) => ({
  'content-type': 'application/json',
  ...(key ? { 'idempotency-key': key } : {}),
})
const payload = (title = 'Retryable Film') => ({ category: 'movies' as const, title })

async function create(key: string, body: Record<string, unknown> = payload()) {
  return createApp().request('/api/items', {
    method: 'POST',
    headers: headers(key),
    body: JSON.stringify(body),
  })
}

describe('safe create submission contract', () => {
  beforeAll(() => ensureDatabaseReady())

  test('replays the same item, selected identity, and single queue event after a lost response', async () => {
    const body = { ...payload(), providerIdentity: { source: 'omdb', externalId: 'tt0123456', canonicalUrl: 'https://www.imdb.com/title/tt0123456/' } }
    const first = await create('retry-lost-response', body)
    const firstBody = await first.json()
    const retry = await create('retry-lost-response', {
      providerIdentity: { canonicalUrl: 'https://www.imdb.com/title/tt0123456/', externalId: 'tt0123456', source: 'omdb' },
      tags: [], notes: '', status: 'watchlist', title: 'Retryable Film', category: 'movies',
    })
    const retryBody = await retry.json()
    const externalIds = await itemRepository.findExternalIdsByItemId(firstBody.item.id)
    const eventCount = sqlite.query("SELECT count(*) AS count FROM activity_log WHERE item_id = ? AND event_type = 'added_to_queue'").get(firstBody.item.id) as { count: number }

    expect(first.status).toBe(201)
    expect(retry.status).toBe(201)
    expect(retryBody.item.id).toBe(firstBody.item.id)
    expect(externalIds).toHaveLength(1)
    expect(externalIds[0]).toMatchObject({ source: 'omdb', externalId: 'tt0123456', canonicalUrl: 'https://www.imdb.com/title/tt0123456/' })
    expect(eventCount.count).toBe(1)
  })

  test('rejects reuse of a key for a different parsed payload', async () => {
    expect((await create('conflicting-key', payload('First'))).status).toBe(201)
    const response = await create('conflicting-key', payload('Second'))
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ error: 'Idempotency key reused with different payload' })
  })

  test('rolls back item, selected identity, activity event, and key together', async () => {
    const priorActivityCount = (sqlite.query("SELECT count(*) AS count FROM activity_log WHERE event_type = 'added_to_queue'").get() as { count: number }).count
    sqlite.exec("CREATE TRIGGER fail_safe_create_event BEFORE INSERT ON activity_log WHEN NEW.event_type = 'added_to_queue' BEGIN SELECT RAISE(ABORT, 'test abort'); END")
    try {
      const response = await create('rolled-back-key', { ...payload('Atomic Rollback Film'), providerIdentity: { source: 'omdb', externalId: 'tt1111111', canonicalUrl: null } })
      expect(response.status).toBe(500)
      expect(sqlite.query("SELECT count(*) AS count FROM items WHERE title = 'Atomic Rollback Film'").get()).toEqual({ count: 0 })
      expect(sqlite.query("SELECT count(*) AS count FROM external_ids WHERE external_id = 'tt1111111'").get()).toEqual({ count: 0 })
      expect((sqlite.query("SELECT count(*) AS count FROM activity_log WHERE event_type = 'added_to_queue'").get() as { count: number }).count).toBe(priorActivityCount)
      expect(sqlite.query("SELECT count(*) AS count FROM item_submissions WHERE submission_key = 'rolled-back-key'").get()).toEqual({ count: 0 })
    } finally {
      sqlite.exec('DROP TRIGGER fail_safe_create_event')
    }
  })

  test('fresh keys allow intentional duplicate title and provider identity; deleted replay never recreates', async () => {
    const sameIdentity = { ...payload(), providerIdentity: { source: 'omdb', externalId: 'tt7654321', canonicalUrl: 'https://www.imdb.com/title/tt7654321/' } }
    const firstResponse = await create('intentional-one', sameIdentity)
    const first = await firstResponse.json()
    const secondResponse = await create('intentional-two', sameIdentity)
    const second = await secondResponse.json()
    expect(first.item.id).not.toBe(second.item.id)
    expect((await itemRepository.findExternalIdsByItemId(first.item.id))[0].externalId).toBe('tt7654321')
    expect((await itemRepository.findExternalIdsByItemId(second.item.id))[0].externalId).toBe('tt7654321')
    await itemRepository.delete(first.item.id)
    const replay = await create('intentional-one', sameIdentity)
    expect(replay.status).toBe(410)
    expect(await replay.json()).toMatchObject({ error: 'Original item for this submission no longer exists' })
  })
})

describe('resolver outcomes contract', () => {
  const result = {
    source: 'openlibrary', externalId: '/works/OL1W', canonicalUrl: 'https://openlibrary.org/works/OL1W',
    title: 'A Book', year: null, coverImage: null, subtitle: null, details: null,
  }

  test('reports category empty results as successful and provider failures as safe unavailable outcomes', async () => {
    const service = new ResolveService({
      openLibraryService: { searchByTitle: async () => [] },
      cinemetaService: { searchByTitle: async () => { throw new Error('synthetic Cinemeta failure') } },
    })
    const empty = await service.resolveByCategoryWithOutcome('none', 'books')
    const unavailable = await service.resolveByCategoryWithOutcome('secret', 'movies')
    expect(empty).toMatchObject({ outcome: { status: 'success' }, results: [] })
    expect(unavailable).toMatchObject({ outcome: { status: 'unavailable', message: expect.any(String) }, results: [] })
    expect(JSON.stringify(unavailable)).not.toContain('synthetic Cinemeta failure')
  })

  test('preserves successful results and reports partial provider outages in universal search', async () => {
    const service = new ResolveService({
      openLibraryService: { searchByTitle: async () => [result] },
      cinemetaService: { searchByTitle: async () => { throw new Error('private error') } },
      tvMazeService: { searchByTitle: async () => [] },
      kitsuService: { searchByTitle: async () => [] },
      steamStoreService: { searchByTitle: async () => [] },
    })
    const outcomes = await service.resolveAllWithOutcomes('A Book')
    expect(outcomes.results).toMatchObject([{ title: 'A Book', category: 'books' }])
    expect(outcomes.outcomes.find(outcome => outcome.category === 'movies')).toMatchObject({ status: 'unavailable' })
    const categoryResponse = await createApp({ resolveService: service }).request('/api/resolve?q=missing-key&category=movies')
    expect(categoryResponse.status).toBe(200)
    const categoryBody = await categoryResponse.json()
    expect(categoryBody).toMatchObject({
      results: [],
      outcomes: [{ category: 'movies', status: 'unavailable', message: expect.any(String) }],
    })
    expect(JSON.stringify(categoryBody)).not.toContain('private error')

    const universalResponse = await createApp({ resolveService: service }).request('/api/resolve?q=A+Book')
    expect(universalResponse.status).toBe(200)
    const universalBody = await universalResponse.json()
    expect(universalBody.results).toMatchObject([{ title: 'A Book', category: 'books' }])
    expect(universalBody.outcomes.find((outcome: { category: string }) => outcome.category === 'movies')).toMatchObject({ status: 'unavailable' })
  })
})

import { describe, expect, test } from 'bun:test'
import { SteamStoreService } from './services/steamStoreService'
import { ResolveService } from './services/resolveService'
import { savedHadesDetailsFixture, savedHadesSearchFixture } from './fixtures/steam-store-test-fixtures'

const app = (id: number, name: string, type = 'game') => ({ success: true, data: { type, steam_appid: id, name, header_image: `https://cdn.invalid/${id}.jpg`, release_date: { date: 'Jan 1, 2020' }, genres: [{ description: 'Action' }], platforms: { windows: true, mac: false, linux: true }, short_description: 'Store description' } })
const json = (data: unknown, status = 200, headers?: HeadersInit) => new Response(JSON.stringify(data), { status, headers })

describe('Steam Store search adapter', () => {
  test('keeps the real Hades candidate after Hades II, rejects soundtrack, retains other games', async () => {
    const calls: string[] = []
    const service = new SteamStoreService(async input => {
      const url = String(input); calls.push(url)
      if (url.includes('storesearch')) return json(savedHadesSearchFixture)
      const id = Number(new URL(url).searchParams.get('appids'))
      if (id === 1145360) return json(savedHadesDetailsFixture)
      return json({ [id]: app(id, id === 1145350 ? 'Hades II' : id === 1206340 ? 'Hades Original Soundtrack' : id === 755800 ? "Hades' Star" : 'Hades II Original Soundtrack', id === 1206340 || id === 2950840 ? 'music' : 'game') })
    })
    const results = await service.searchByTitle('Hades')
    expect(results.map(r => [r.externalId, r.title])).toEqual([['1145350', 'Hades II'], ['1145360', 'Hades'], ['755800', "Hades' Star"]])
    expect(results[1]).toMatchObject({ source: 'steam', canonicalUrl: 'https://store.steampowered.com/app/1145360', year: 2020, details: { description: 'Defy the god of the dead as you hack and slash out of the Underworld.' } })
    expect(calls).toHaveLength(6)
    expect(await service.searchByTitle('Hades')).toEqual(results)
    expect(calls).toHaveLength(6)
  })

  test('valid empty differs from provider, missing app, parse, and malformed failures', async () => {
    const empty = new SteamStoreService(async () => json({ total: 0, items: [] }))
    expect(await empty.searchByTitle('no match')).toEqual([])
    const failed = new SteamStoreService(async () => json({}, 500))
    await expect(failed.searchByTitle('bad')).rejects.toThrow('Steam request failed')
    const missing = new SteamStoreService(async () => json({}, 404))
    await expect(missing.fetchGameById('991')).rejects.toThrow('Steam request failed (404)')
    const noApp = new SteamStoreService(async () => json({ '992': { success: false } }))
    expect(await noApp.fetchGameById('992')).toBeNull()
    const absentEnvelope = new SteamStoreService(async () => json({ '993': { success: false } }))
    await expect(absentEnvelope.fetchGameById('994')).rejects.toThrow('Steam response validation failed')
    const parse = new SteamStoreService(async () => new Response('not json'))
    await expect(parse.searchByTitle('bad')).rejects.toThrow('Steam response validation failed')
    const malformed = new SteamStoreService(async () => json({ items: {} }))
    await expect(malformed.searchByTitle('bad')).rejects.toThrow('Steam response validation failed')
    const network = new SteamStoreService(async () => { throw Error('secret network') })
    await expect(network.searchByTitle('bad')).rejects.toThrow('Steam request failed')
  })

  test('aborts stalled requests at the configured timeout', async () => {
    const service = new SteamStoreService(async (_input, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
    }), async () => {}, 1)
    await expect(service.searchByTitle('timeout')).rejects.toThrow('Steam request failed')
  })

  test('retries bounded 429 using Retry-After and fails after two retries', async () => {
    let calls = 0; const waits: number[] = []
    const retry = new SteamStoreService(async () => ++calls < 3 ? json({}, 429, { 'Retry-After': '0' }) : json({ items: [] }), async ms => { waits.push(ms) })
    expect(await retry.searchByTitle('retry')).toEqual([])
    expect(calls).toBe(3); expect(waits).toEqual([0, 0])
    calls = 0
    const limited = new SteamStoreService(async () => { calls++; return json({}, 429, { 'Retry-After': '0' }) }, async () => {})
    await expect(limited.searchByTitle('limit')).rejects.toThrow('Steam rate limited')
    expect(calls).toBe(3)
  })

  test('keeps caches isolated per service instance', async () => {
    let callsA = 0; let callsB = 0
    const payload = (name: string) => json({ items: [{ id: 81, name, type: 'app' }] })
    const a = new SteamStoreService(async input => { callsA++; return String(input).includes('storesearch') ? payload('A') : json({ '81': app(81, 'A game') }) })
    const b = new SteamStoreService(async input => { callsB++; return String(input).includes('storesearch') ? payload('B') : json({ '81': app(81, 'B game') }) })
    expect((await a.searchByTitle('shared query'))[0]?.title).toBe('A game')
    expect((await b.searchByTitle('shared query'))[0]?.title).toBe('B game')
    expect(callsA).toBe(2); expect(callsB).toBe(2)
  })

  test('honors Retry-After without retrying early and records long cooldown', async () => {
    let calls = 0; const waits: number[] = []
    const service = new SteamStoreService(async () => { calls++; return json({}, 429, { 'Retry-After': '120' }) }, async ms => { waits.push(ms) })
    await expect(service.searchByTitle('limited')).rejects.toThrow('Steam rate limited')
    expect(calls).toBe(1); expect(waits).toEqual([])
    await expect(service.searchByTitle('other query')).rejects.toThrow('Steam rate limited')
    expect(calls).toBe(1)
  })

  test('parses HTTP-date Retry-After and fails rather than retrying before it', async () => {
    let calls = 0; const waits: number[] = []
    const service = new SteamStoreService(async () => { calls++; return json({}, 429, { 'Retry-After': new Date(Date.now() + 120_000).toUTCString() }) }, async ms => { waits.push(ms) })
    await expect(service.searchByTitle('date limit')).rejects.toThrow('Steam rate limited')
    expect(calls).toBe(1); expect(waits).toEqual([])
  })

  test('caps absurd numeric/date Retry-After cooldowns at one hour and recovers after the bound', async () => {
    let now = 1_800_000_000_000
    let calls = 0
    const service = new SteamStoreService(async () => ++calls === 1
      ? json({}, 429, { 'Retry-After': '9'.repeat(400) })
      : json({ items: [] }), async () => {}, 5_000, () => now)
    await expect(service.searchByTitle('absurd')).rejects.toThrow('Steam rate limited')
    await expect(service.searchByTitle('cooldown')).rejects.toThrow('Steam rate limited')
    expect(calls).toBe(1)
    now += 3_600_001
    await expect(service.searchByTitle('recovered')).resolves.toEqual([])
    expect(calls).toBe(2)
  })

  test('coalesces duplicate in-flight searches and bounds concurrent requests', async () => {
    let active = 0; let maximum = 0; let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    let searchCalls = 0
    const service = new SteamStoreService(async input => {
      active++; maximum = Math.max(maximum, active)
      try {
        await gate
        if (String(input).includes('storesearch')) { searchCalls++; return json({ items: [] }) }
        return json({ items: [] })
      } finally { active-- }
    })
    const same1 = service.searchByTitle('same'); const same2 = service.searchByTitle('same')
    const other1 = service.searchByTitle('one'); const other2 = service.searchByTitle('two')
    await Promise.resolve(); await Promise.resolve(); release()
    await Promise.all([same1, same2, other1, other2])
    expect(maximum).toBeLessThanOrEqual(2)
    expect(searchCalls).toBe(3)
  })

  test('rejects app IDs beyond shared ten-digit format and safely omits malformed optional metadata', async () => {
    const service = new SteamStoreService(async input => {
      const url = String(input)
      if (url.includes('storesearch')) return json({ items: [{ id: 12_345_678_901, name: 'Bad ID', type: 'app' }] })
      return json({ items: [] })
    })
    await expect(service.searchByTitle('bad candidate')).rejects.toThrow('Steam response validation failed')
    await expect(service.fetchGameById('12345678901')).rejects.toThrow('Invalid Steam app ID')
    const invalidOptionals = new SteamStoreService(async input => String(input).includes('storesearch')
      ? json({ items: [{ id: 82, name: 'Safe', type: 'app' }] })
      : json({ '82': { success: true, data: { type: 'game', steam_appid: 82, name: 'Safe', genres: [null], platforms: { windows: 'yes' }, release_date: { date: 5 }, header_image: 'not-a-url' } } }))
    const result = await invalidOptionals.searchByTitle('optional')
    expect(result[0]).toMatchObject({ title: 'Safe', year: null, coverImage: null, subtitle: null, details: { platform: null, genres: [] } })
  })

  test('rejects excess queued requests instead of growing without bound', async () => {
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    const service = new SteamStoreService(async () => { await gate; return json({ items: [] }) })
    const pending = Array.from({ length: 19 }, (_, index) => service.searchByTitle(`queue-${index}`))
    await Promise.resolve(); await Promise.resolve()
    await expect(pending[18]).rejects.toThrow('Steam request queue is full')
    release()
    const settled = await Promise.allSettled(pending.slice(0, 18))
    expect(settled.every(result => result.status === 'fulfilled')).toBe(true)
  })

  test('search request budget is capped and only validated game details survive', async () => {
    let details = 0
    const service = new SteamStoreService(async input => {
      const url = String(input)
      if (url.includes('storesearch')) return json({ total: 20, items: Array.from({ length: 20 }, (_, index) => ({ id: index + 1, name: `Candidate ${index + 1}`, type: 'app' })) })
      details++
      const id = Number(new URL(url).searchParams.get('appids'))
      return json({ [id]: app(id, `Candidate ${id}`, id === 3 ? 'software' : 'game') })
    })
    const results = await service.searchByTitle('budget')
    expect(details).toBe(6) // Five valid game details plus the rejected software app; never above the eight-request budget.
    expect(results).toHaveLength(5)
  })

  test('selected detail uses exact ID and rejects malformed IDs or non-game app', async () => {
    const requested: string[] = []
    const service = new SteamStoreService(async input => {
      const url = String(input); requested.push(url)
      const id = Number(new URL(url).searchParams.get('appids'))
      return json({ [id]: app(id, 'Selected', id === 22 ? 'dlc' : 'game') })
    })
    expect((await service.fetchGameById('21'))?.name).toBe('Selected')
    expect(requested[0]).toContain('appids=21')
    await expect(service.fetchGameById('001')).rejects.toThrow('Invalid Steam app ID')
    expect(await service.fetchGameById('22')).toBeNull()
    expect(requested[1]).toContain('appids=22')
    const wrongIdentity = new SteamStoreService(async () => json({ '23': app(24, 'Wrong ID') }))
    await expect(wrongIdentity.fetchGameById('23')).rejects.toThrow('Steam response validation failed')
  })

  test('Steam is default game resolver and a failed game provider preserves other category successes', async () => {
    const steam = new SteamStoreService(async input => {
      const url = String(input)
      if (url.includes('storesearch')) return json({ items: [{ id: 1, name: 'Game', type: 'app' }] })
      return json({ '1': app(1, 'Game') })
    })
    const service = new ResolveService({ steamStoreService: steam, openLibraryService: { searchByTitle: async () => [] } })
    expect(await service.resolveByCategoryWithOutcome('game', 'games')).toMatchObject({ results: [{ source: 'steam', category: 'games' }], outcome: { status: 'success' } })
    // The mixed-category path fans out to all five providers; none may fall
    // through to a live singleton in this deterministic fixture.
    const mixed = new ResolveService({
      steamStoreService: { searchByTitle: async () => { throw Error('outage') } },
      openLibraryService: { searchByTitle: async () => [] },
      cinemetaService: { searchByTitle: async () => [] },
      kitsuService: { searchByTitle: async () => [] },
      tvMazeService: { searchByTitle: async () => [] },
    })
    const result = await mixed.resolveAllWithOutcomes('name')
    expect(result.outcomes.find(o => o.category === 'games')).toMatchObject({ status: 'unavailable' })
    expect(result.outcomes.find(o => o.category === 'books')).toMatchObject({ status: 'success' })
    expect(result.outcomes.find(o => o.category === 'anime')).toMatchObject({ status: 'success' })
    expect(result.outcomes.find(o => o.category === 'series')).toMatchObject({ status: 'success' })
  })
})

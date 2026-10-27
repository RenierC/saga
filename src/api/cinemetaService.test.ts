import { describe, expect, test } from 'bun:test'
import { CinemetaService } from './services/cinemetaService'
import { ResolveService } from './services/resolveService'

const meta = (id: string, extra: Record<string, unknown> = {}) => ({ id, type: 'movie', name: `Film ${id}`, releaseInfo: '2021', poster: 'https://images.invalid/poster.jpg', ...extra })

describe('Cinemeta keyless movie provider', () => {
  test('search validates candidate identities, caps results, and safely encodes the query', async () => {
    let requested = ''
    const service = new CinemetaService(async (input: RequestInfo | URL) => {
      requested = String(input)
      return Response.json({ metas: [meta('tt1160419'), meta('tt0087182'), meta('tt1234567', { type: 'series' })] })
    })
    const results = await service.searchByTitle('Dune & Dune/1984')
    expect(requested).toBe('https://v3-cinemeta.strem.io/catalog/movie/top/search=Dune%20%26%20Dune%2F1984.json')
    expect(results.map(result => result.externalId)).toEqual(['tt1160419', 'tt0087182'])
    expect(results[0]).toMatchObject({ source: 'cinemeta', title: 'Film tt1160419', year: 2021, subtitle: '2021' })
  })

  test('normalizes only one unambiguous releaseInfo year and validates optional field shapes', async () => {
    const service = new CinemetaService(async () => Response.json({ metas: [
      meta('tt1000001', { name: 'Dune', releaseInfo: '1984' }),
      meta('tt1000002', { name: 'Dune', releaseInfo: '2021' }),
      meta('tt1000003', { releaseInfo: '1984–2021', year: 1984 }),
      meta('tt1000004', { releaseInfo: '1984 (2021)' }),
      meta('tt1000005', { releaseInfo: 'not a year', imdbRating: null, runtime: '' }),
      meta('tt1000006', { releaseInfo: 2021, imdbRating: 'not numeric' }),
    ] }))
    const results = await service.searchByTitle('Dune')
    expect(results.slice(0, 2).map(result => [result.title, result.year])).toEqual([['Dune', 1984], ['Dune', 2021]])
    expect(results.slice(2).every(result => result.year === null)).toBe(true)
    await expect(new CinemetaService(async () => Response.json({ metas: [meta('tt1000007', { poster: 4 })] })).searchByTitle('bad'))
      .rejects.toThrow()
  })

  test('accepts captured catalog null genres and detail string country without falsifying identity', async () => {
    const service = new CinemetaService(async (input: RequestInfo | URL) => Response.json(String(input).includes('/catalog/')
      ? { metas: [meta('tt1160419', { name: 'Dune', genres: null })] }
      : { meta: meta('tt1160419', { name: 'Dune', country: 'Canada, United States', description: 'Original fictional fixture plot.' }) }))
    expect(await service.searchByTitle('Dune')).toMatchObject([{ source: 'cinemeta', externalId: 'tt1160419', title: 'Dune', year: 2021 }])
    expect(await service.getMovieById('tt1160419')).toMatchObject({ id: 'tt1160419', country: 'Canada, United States' })
  })

  test('empty is success; malformed, wrong-type and provider errors fail distinctly', async () => {
    expect(await new CinemetaService(async () => Response.json({ metas: [] })).searchByTitle('none')).toEqual([])
    for (const body of [{}, { metas: {} }, { metas: [{ id: 'tt1234567', name: 'Missing type' }] }, { error: 'no' }]) {
      await expect(new CinemetaService(async () => Response.json(body)).searchByTitle('x')).rejects.toThrow()
    }
    expect(await new CinemetaService(async () => Response.json({ metas: [meta('tt1234567', { type: 'series' })] })).searchByTitle('x')).toEqual([])
    await expect(new CinemetaService(async () => new Response('bad', { status: 503 })).searchByTitle('x')).rejects.toThrow()
    await expect(new CinemetaService(async () => { throw new Error('network') }).searchByTitle('x')).rejects.toThrow()
  })

  test('exact details reject invalid IDs and mismatched response identity before returning', async () => {
    let calls = 0
    const service = new CinemetaService(async (input: RequestInfo | URL) => { calls++; return Response.json({ meta: meta(String(input).split('/').pop()?.replace('.json', '') ?? '') }) })
    await expect(service.getMovieById('tt12/345')).rejects.toThrow()
    expect(calls).toBe(0)
    await expect(new CinemetaService(async () => Response.json({ meta: meta('tt7654321') })).getMovieById('tt1234567')).rejects.toThrow()
    await expect(new CinemetaService(async () => Response.json({ meta: meta('tt1234567', { type: 'series' }) })).getMovieById('tt1234567')).rejects.toThrow()
    const found = await new CinemetaService(async () => Response.json({ meta: meta('tt1234567') })).getMovieById('tt1234567')
    expect(found.id).toBe('tt1234567')
  })

  test('invalid response envelopes are not cached; a recovered retry fetches again', async () => {
    let calls = 0
    const service = new CinemetaService(async () => {
      calls++
      return calls === 1 ? Response.json({ metas: {} }) : Response.json({ metas: [meta('tt1234567')] })
    })
    await expect(service.searchByTitle('retry')).rejects.toThrow()
    expect(await service.searchByTitle('retry')).toHaveLength(1)
    expect(calls).toBe(2)
  })

  test('stalled and oversized provider responses fail within bounded limits', async () => {
    const stalled = new CinemetaService(async (_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
    }), 5)
    await expect(stalled.searchByTitle('stall')).rejects.toThrow()
    const oversized = new CinemetaService(async () => new Response(`{"metas":[],"padding":"${'x'.repeat(1_000_001)}"}`))
    await expect(oversized.searchByTitle('large')).rejects.toThrow('size limit')
  })

  test('honors full numeric and HTTP-date cooldowns without sleeping or fetching during cooldown', async () => {
    let now = Date.UTC(2026, 0, 1)
    let calls = 0
    const service = new CinemetaService(async () => {
      calls++
      return new Response(null, { status: 429, headers: { 'Retry-After': calls === 1 ? '120' : new Date(now + 120_000).toUTCString() } })
    }, 100, () => now)
    await expect(service.searchByTitle('first')).rejects.toThrow()
    await expect(service.searchByTitle('during-numeric')).rejects.toThrow('cooldown')
    expect(calls).toBe(1)
    now += 120_001
    await expect(service.searchByTitle('second')).rejects.toThrow()
    await expect(service.searchByTitle('during-date')).rejects.toThrow('cooldown')
    expect(calls).toBe(2)
  })

  test('queued requests recheck cooldown when a concurrency slot opens', async () => {
    let calls = 0
    const service = new CinemetaService(async (input: RequestInfo | URL) => {
      calls++
      if (String(input).includes('cooldown')) return new Response(null, { status: 429, headers: { 'Retry-After': '120' } })
      if (String(input).includes('slow')) return Response.json({ metas: [] })
      return Response.json({ metas: [] })
    }, 500)
    const first = service.searchByTitle('cooldown')
    const second = service.searchByTitle('slow')
    const queued = service.searchByTitle('must-not-fetch')
    const results = await Promise.allSettled([first, second, queued])
    expect(results[0].status).toBe('rejected')
    expect(results[2].status).toBe('rejected')
    expect(calls).toBe(2)
  })

  test('bounds queued work and refuses redirects without following them', async () => {
    let fetches = 0
    const service = new CinemetaService(async (_input, init) => {
      fetches++
      await new Promise<void>((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true }))
      return Response.json({ metas: [] })
    }, 100)
    const pending = [service.searchByTitle('active one'), service.searchByTitle('active two')]
    await new Promise(resolve => setTimeout(resolve, 1))
    for (let i = 0; i < 32; i++) pending.push(service.searchByTitle(`queued-${i}`))
    await expect(service.searchByTitle('queue-overflow')).rejects.toThrow('queue is full')
    await Promise.allSettled(pending)
    expect(fetches).toBeGreaterThanOrEqual(2)
    expect(fetches).toBeLessThanOrEqual(34)

    let initSeen: RequestInit | undefined
    const redirect = new CinemetaService(async (_input, init) => { initSeen = init; return new Response(null, { status: 302, headers: { location: 'https://elsewhere.invalid' } }) })
    await expect(redirect.searchByTitle('redirect')).rejects.toThrow('redirects')
    expect(initSeen?.redirect).toBe('manual')
  })

  test('resolver defaults to Cinemeta with no API key requirement', async () => {
    const resolver = new ResolveService({ cinemetaService: { searchByTitle: async () => [{ source: 'cinemeta', externalId: 'tt1160419', canonicalUrl: 'https://www.imdb.com/title/tt1160419/', title: 'Dune', year: 2021, coverImage: null, subtitle: '2021', details: null }] } })
    const found = await resolver.resolveByCategoryWithOutcome('Dune', 'movies')
    expect(found).toMatchObject({ results: [{ externalId: 'tt1160419', category: 'movies' }], outcome: { status: 'success' } })
  })
})

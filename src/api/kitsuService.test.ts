import { describe, expect, test } from 'bun:test'
import { KitsuService } from './services/kitsuService'

describe('KitsuService', () => {
  test('maps JSON:API search results and exact-ID details with Kitsu identity', async () => {
    const requests: string[] = []
    const fetcher = async (input: string | URL | Request, _init?: RequestInit) => {
      const url = String(input)
      requests.push(url)
      if (url.includes('/anime?')) return Response.json({ data: [{ id: '42', type: 'anime', attributes: { canonicalTitle: 'Selected Anime', startDate: '2001-04-01', synopsis: 'Synopsis', episodeCount: 12, showType: 'TV', status: 'finished', posterImage: { small: 'https://img.test/poster.jpg' } } }] })
      return Response.json({ data: { id: '42', type: 'anime', attributes: { canonicalTitle: 'Selected Anime', startDate: '2001-04-01', synopsis: 'Synopsis', episodeCount: 12, showType: 'TV', status: 'finished', posterImage: { original: 'https://img.test/original.jpg' } } } }, { headers: { 'cache-control': 'max-age=0, private, must-revalidate' } })
    }
    const service = new KitsuService({ fetch: fetcher })
    const results = await service.searchByTitle('Selected Anime')
    expect(results[0]).toMatchObject({ source: 'kitsu', externalId: '42', title: 'Selected Anime', year: 2001, coverImage: 'https://img.test/poster.jpg' })
    expect(await service.fetchAnimeById('42')).toMatchObject({ title: 'Selected Anime', totalEpisodes: 12, animeType: 'TV', airingStatus: 'finished', description: 'Synopsis', coverImage: 'https://img.test/original.jpg' })
    expect(requests).toHaveLength(2)
    expect(requests[1]).toContain('/anime/42')
  })

  test('rejects malformed records, nullable optional metadata, and mismatched identities', async () => {
    const malformed = new KitsuService({ fetch: async () => Response.json({ data: [{ id: '42', type: 'manga', attributes: {} }] }) })
    await expect(malformed.searchByTitle('query')).rejects.toThrow('invalid anime record')
    let calls = 0
    const nullable = new KitsuService({ fetch: async () => { calls++; return Response.json({ data: { id: '42', type: 'anime', attributes: { canonicalTitle: 'Nullable', startDate: null, synopsis: null, episodeCount: null, showType: null, status: null, posterImage: null } } }) } })
    await expect(nullable.fetchAnimeById('42')).resolves.toMatchObject({ title: 'Nullable', year: null, description: null, totalEpisodes: null, animeType: null, airingStatus: null, coverImage: null })
    await expect(nullable.fetchAnimeById('not-an-id')).rejects.toThrow('Invalid Kitsu anime ID')
    expect(calls).toBe(1)
    const mismatchedId = new KitsuService({ fetch: async () => Response.json({ data: { id: '99', type: 'anime', attributes: { canonicalTitle: 'Different' } } }) })
    await expect(mismatchedId.fetchAnimeById('42')).rejects.toThrow('identity mismatch')
    const mismatchedType = new KitsuService({ fetch: async () => Response.json({ data: { id: '42', type: 'manga', attributes: {} } }) })
    await expect(mismatchedType.fetchAnimeById('42')).rejects.toThrow('identity mismatch')
  })

  test('normalizes negative and fractional optional episode counts to null', async () => {
    for (const episodeCount of [-1, 2.5]) {
      const service = new KitsuService({ fetch: async () => Response.json({ data: { id: '42', type: 'anime', attributes: { canonicalTitle: 'Sparse', episodeCount } } }) })
      await expect(service.fetchAnimeById('42')).resolves.toMatchObject({ totalEpisodes: null })
    }
    const zero = new KitsuService({ fetch: async () => Response.json({ data: { id: '42', type: 'anime', attributes: { canonicalTitle: 'Zero', episodeCount: 0 } } }) })
    await expect(zero.fetchAnimeById('42')).resolves.toMatchObject({ totalEpisodes: 0 })
  })

  test('times out stalled responses and rejects oversized bodies', async () => {
    const timeoutFetch: (input: string | URL | Request, init?: RequestInit) => Promise<Response> = (_input, init) => new Promise((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true }))
    const timeout = new KitsuService({ timeoutMs: 5, fetch: timeoutFetch })
    await expect(timeout.searchByTitle('stall')).rejects.toThrow()
    const oversized = new KitsuService({ maxBytes: 8, fetch: async () => new Response('{"data":[]}') })
    await expect(oversized.searchByTitle('large')).rejects.toThrow('size limit')
  })

  test('coalesces identical in-flight lookups and bounds concurrency and queued work', async () => {
    let calls = 0
    let finish!: (response: Response) => void
    const service = new KitsuService({ maxConcurrent: 1, maxQueued: 1, fetch: async () => { calls++; return new Promise<Response>(resolve => { finish = resolve }) } })
    const first = service.searchByTitle('same')
    const duplicate = service.searchByTitle('same')
    const queued = service.searchByTitle('different')
    await expect(service.searchByTitle('overflow')).rejects.toThrow('queue is full')
    expect(calls).toBe(1)
    finish(Response.json({ data: [] }))
    await Promise.all([first, duplicate])
    await Promise.resolve()
    expect(calls).toBe(2)
    finish(Response.json({ data: [] }))
    await queued
  })

  test('honors 429 Retry-After without retrying automatically', async () => {
    let calls = 0
    const service = new KitsuService({ fetch: async () => { calls++; return new Response('slow down', { status: 429, headers: { 'retry-after': '30' } }) } })
    await expect(service.searchByTitle('x')).rejects.toThrow('retry after 30000ms')
    await expect(service.searchByTitle('other')).rejects.toThrow('cooldown')
    expect(calls).toBe(1)
  })

  test('caps absurd Retry-After values at one hour and ignores invalid headers', async () => {
    let limitedCalls = 0
    const limited = new KitsuService({ fetch: async () => { limitedCalls++; return new Response('slow down', { status: 429, headers: { 'retry-after': '9'.repeat(400) } }) } })
    await expect(limited.searchByTitle('absurd')).rejects.toThrow('retry after 3600000ms')
    await expect(limited.searchByTitle('blocked')).rejects.toThrow('cooldown')
    expect(limitedCalls).toBe(1)

    let invalidCalls = 0
    const invalid = new KitsuService({ fetch: async () => { invalidCalls++; return new Response('slow down', { status: 429, headers: { 'retry-after': 'not a date' } }) } })
    await expect(invalid.searchByTitle('invalid')).rejects.toThrow('Kitsu rate limited')
    expect(invalidCalls).toBe(1)
  })
})

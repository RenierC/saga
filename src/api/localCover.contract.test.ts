import { beforeAll, describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'

Bun.env.SAGA_DB_PATH ??= ':memory:'
const { ensureDatabaseReady, sqlite } = await import('../db')
const { createApp } = await import('./app')
const fixtures = {
  'image/png': readFileSync(new URL('./fixtures/local-cover.png', import.meta.url)),
  'image/jpeg': readFileSync(new URL('./fixtures/local-cover.jpg', import.meta.url)),
  'image/webp': readFileSync(new URL('./fixtures/local-cover.webp', import.meta.url)),
} as const
const alternatePng = readFileSync(new URL('./fixtures/local-cover-alt.png', import.meta.url))
const app = createApp()
const headers = (key?: string) => ({ 'content-type': 'application/json', ...(key ? { 'idempotency-key': key } : {}) })
const imageInput = (mimeType: keyof typeof fixtures, bytes = fixtures[mimeType]) => ({ localCover: { mimeType, dataBase64: bytes.toString('base64') } })
async function create(title: string, cover: Record<string, unknown> = {}, key?: string) {
  return app.request('/api/items', { method: 'POST', headers: headers(key), body: JSON.stringify({ category: 'books', title, ...cover }) })
}

describe('library-owned local covers', () => {
  beforeAll(() => ensureDatabaseReady())

  test('accepts actual PNG/JPEG/WebP files and serves exact bytes with MIME, nosniff and private ETag cache', async () => {
    for (const mimeType of Object.keys(fixtures) as (keyof typeof fixtures)[]) {
      const response = await create(`Fixture ${mimeType}`, imageInput(mimeType))
      expect(response.status).toBe(201)
      const { item } = await response.json() as { item: { id: string; coverImage: string } }
      expect(item.coverImage).toMatch(new RegExp(`^/api/items/${item.id}/cover\\?v=[a-f0-9]{64}$`))
      const image = await app.request(item.coverImage)
      expect(image.status).toBe(200)
      expect(image.headers.get('content-type')).toBe(mimeType)
      expect(image.headers.get('x-content-type-options')).toBe('nosniff')
      expect(image.headers.get('cache-control')).toContain('private')
      expect(Buffer.from(await image.arrayBuffer())).toEqual(fixtures[mimeType])
      const cached = await app.request(item.coverImage, { headers: { 'if-none-match': image.headers.get('etag')! } })
      expect(cached.status).toBe(304)
    }
  })

  test('rejects malformed base64, SVG/GIF, signature mismatch, ambiguous remote/local input and oversized decoded images', async () => {
    const cases = [
      { localCover: { mimeType: 'image/png', dataBase64: '!!!!' } },
      { localCover: { mimeType: 'image/svg+xml', dataBase64: '<svg/>' } },
      { localCover: { mimeType: 'image/gif', dataBase64: 'R0lGODlhAQABAIAAAAUEBA==' } },
      imageInput('image/png', fixtures['image/jpeg']),
      { ...imageInput('image/png'), coverImage: 'https://example.test/remote.jpg' },
      imageInput('image/png', Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), Buffer.alloc(2 * 1024 * 1024 - 8)])),
    ]
    for (const [index, payload] of cases.entries()) expect((await create(`invalid ${index}`, payload)).status).toBe(400)
  })

  test('rejects a WebP extended header without image data on create and update', async () => {
    const headerOnly = Buffer.alloc(30)
    headerOnly.write('RIFF', 0)
    headerOnly.writeUInt32LE(headerOnly.length - 8, 4)
    headerOnly.write('WEBP', 8)
    headerOnly.write('VP8X', 12)
    headerOnly.writeUInt32LE(10, 16)
    const payload = imageInput('image/webp', headerOnly)

    expect((await create('Missing WebP image payload', payload)).status).toBe(400)
    expect(sqlite.query("SELECT count(*) AS count FROM items WHERE title = 'Missing WebP image payload'").get()).toEqual({ count: 0 })

    const response = await create('Keep valid cover after rejected replacement', imageInput('image/png'))
    expect(response.status).toBe(201)
    const { item } = await response.json() as { item: { id: string; coverImage: string } }
    const replaced = await app.request(`/api/items/${item.id}`, { method: 'PATCH', headers: headers(), body: JSON.stringify(payload) })
    expect(replaced.status).toBe(400)
    const image = await app.request(item.coverImage)
    expect(image.status).toBe(200)
    expect(Buffer.from(await image.arrayBuffer())).toEqual(fixtures['image/png'])
  })

  test('oversized JSON is rejected before parsing the body', async () => {
    const body = JSON.stringify({ category: 'books', title: 'Too large', padding: 'x'.repeat(3 * 1024 * 1024) })
    const response = await app.request('/api/items', { method: 'POST', headers: headers(), body })
    expect(response.status).toBe(413)
  })

  test('atomically replays same bytes, conflicts on changed bytes, and rolls all rows back on event failure', async () => {
    const one = imageInput('image/png')
    const identity = { providerIdentity: { source: 'openlibrary', externalId: '/works/OL1W', canonicalUrl: 'https://openlibrary.org/works/OL1W' } }
    const first = await create('Idempotent cover', { ...one, ...identity }, 'local-cover-replay')
    const firstItem = (await first.json() as { item: { id: string; coverImage: string } }).item
    const exactReplay = await create('Idempotent cover', { ...one, ...identity }, 'local-cover-replay')
    expect(exactReplay.status).toBe(201)
    expect((await exactReplay.json() as { item: { id: string; coverImage: string } }).item).toEqual(firstItem)
    expect(sqlite.query('SELECT count(*) AS count FROM item_covers WHERE item_id = ?').get(firstItem.id)).toEqual({ count: 1 })
    expect(sqlite.query('SELECT count(*) AS count FROM external_ids WHERE item_id = ? AND source = ?').get(firstItem.id, 'openlibrary')).toEqual({ count: 1 })
    expect(sqlite.query("SELECT count(*) AS count FROM activity_log WHERE item_id = ? AND event_type = 'added_to_queue'").get(firstItem.id)).toEqual({ count: 1 })
    expect((await create('Idempotent cover', { ...imageInput('image/png', alternatePng), ...identity }, 'local-cover-replay')).status).toBe(409)
    expect((await app.request(`/api/items/${firstItem.id}`, { method: 'DELETE' })).status).toBe(200)
    expect((await create('Idempotent cover', { ...one, ...identity }, 'local-cover-replay')).status).toBe(410)

    sqlite.exec("CREATE TRIGGER fail_cover_event BEFORE INSERT ON activity_log WHEN NEW.event_type = 'added_to_queue' BEGIN SELECT RAISE(ABORT, 'test abort'); END")
    try {
      expect((await create('Atomic local rollback', one, 'local-cover-rollback')).status).toBe(500)
      expect(sqlite.query("SELECT count(*) AS count FROM items WHERE title = 'Atomic local rollback'").get()).toEqual({ count: 0 })
      expect(sqlite.query("SELECT count(*) AS count FROM item_covers WHERE item_id IN (SELECT id FROM items WHERE title = 'Atomic local rollback')").get()).toEqual({ count: 0 })
      expect(sqlite.query("SELECT count(*) AS count FROM item_submissions WHERE submission_key = 'local-cover-rollback'").get()).toEqual({ count: 0 })
    } finally { sqlite.exec('DROP TRIGGER fail_cover_event') }
  })

  test('replaces, removes, switches to remote URL and cascades item deletion without touching other fields', async () => {
    const response = await create('Preserve metadata', { ...imageInput('image/png'), notes: 'Personal note', tags: ['kept'] })
    const { item } = await response.json() as { item: { id: string; coverImage: string } }
    const replaced = await app.request(`/api/items/${item.id}`, { method: 'PATCH', headers: headers(), body: JSON.stringify(imageInput('image/webp')) })
    const newItem = (await replaced.json() as { item: { coverImage: string; notes: string; tags: string } }).item
    expect(replaced.status).toBe(200)
    expect(newItem.coverImage).toContain('cover?v=')
    expect(newItem.notes).toBe('Personal note')
    expect(newItem.tags).toBe('["kept"]')
    expect((await app.request(item.coverImage)).status).toBe(404)
    const remote = 'https://example.test/new-cover.jpg'
    const remoteResponse = await app.request(`/api/items/${item.id}`, { method: 'PATCH', headers: headers(), body: JSON.stringify({ coverImage: remote }) })
    expect((await remoteResponse.json() as { item: { coverImage: string } }).item.coverImage).toBe(remote)
    expect(sqlite.query('SELECT count(*) AS count FROM item_covers WHERE item_id = ?').get(item.id)).toEqual({ count: 0 })
    const localAgain = await app.request(`/api/items/${item.id}`, { method: 'PATCH', headers: headers(), body: JSON.stringify(imageInput('image/png')) })
    const localAgainItem = (await localAgain.json() as { item: { coverImage: string } }).item
    const removed = await app.request(`/api/items/${item.id}`, { method: 'PATCH', headers: headers(), body: JSON.stringify({ localCover: null }) })
    expect((await removed.json() as { item: { coverImage: string | null } }).item.coverImage).toBeNull()
    expect(sqlite.query('SELECT count(*) AS count FROM item_covers WHERE item_id = ?').get(item.id)).toEqual({ count: 0 })
    expect((await app.request(localAgainItem.coverImage)).status).toBe(404)
    const restored = await app.request(`/api/items/${item.id}`, { method: 'PATCH', headers: headers(), body: JSON.stringify(imageInput('image/png')) })
    const restoredItem = (await restored.json() as { item: { coverImage: string } }).item
    const deleteResponse = await app.request(`/api/items/${item.id}`, { method: 'DELETE' })
    expect(deleteResponse.status).toBe(200)
    expect(sqlite.query('SELECT count(*) AS count FROM item_covers WHERE item_id = ?').get(item.id)).toEqual({ count: 0 })
    expect((await app.request(restoredItem.coverImage)).status).toBe(404)
  })
})

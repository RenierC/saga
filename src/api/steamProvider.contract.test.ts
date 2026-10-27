import { beforeAll, describe, expect, test } from 'bun:test'
import { ensureDatabaseReady } from '../db'
import { app } from './app'

describe('Steam identity API contract', () => {
  beforeAll(() => ensureDatabaseReady())

  test('creates and reads back the exact selected Steam ID and canonical URL', async () => {
    const appId = '1145360'
    const canonicalUrl = `https://store.steampowered.com/app/${appId}`
    const createdResponse = await app.request('/api/items', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category: 'games', title: 'Hades (selected)', notes: 'Keep my note', providerIdentity: { source: 'steam', externalId: appId, canonicalUrl } }),
    })
    expect(createdResponse.status).toBe(201)
    const created = await createdResponse.json() as { item: { id: string; title: string; notes: string } }
    expect(created.item).toMatchObject({ title: 'Hades (selected)', notes: 'Keep my note' })
    const readResponse = await app.request(`/api/items/${created.item.id}`)
    expect(readResponse.status).toBe(200)
    expect(await readResponse.json()).toMatchObject({ externalIds: [{ source: 'steam', externalId: appId, canonicalUrl }] })
  })

  test('rejects Steam identity on non-game items and through mismatched external-ID attachment', async () => {
    const badCreate = await app.request('/api/items', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category: 'books', title: 'not a game', providerIdentity: { source: 'steam', externalId: '1145360' } }),
    })
    expect(badCreate.status).toBe(400)

    const bookResponse = await app.request('/api/items', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category: 'books', title: 'Book without Steam identity' }),
    })
    const book = await bookResponse.json() as { item: { id: string } }
    const attach = await app.request(`/api/items/${book.item.id}/external-ids`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source: 'steam', externalId: '1145360', canonicalUrl: 'https://store.steampowered.com/app/1145360' }),
    })
    expect(attach.status).toBe(400)
  })
})

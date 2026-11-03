import { beforeAll, describe, expect, test } from 'bun:test'
import { ensureDatabaseReady } from '../db'
import { app } from './app'

async function createItem(category: string, title: string) {
  const response = await app.request('/api/items', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ category, title }),
  })
  expect(response.status).toBe(201)
  return (await response.json() as { item: { id: string; title: string; status: string } }).item
}

async function list(query = '') {
  const response = await app.request(`/api/items${query ? `?${query}` : ''}`)
  expect(response.status).toBe(200)
  return (await response.json() as { items: Array<Record<string, unknown>> }).items
}

describe('gallery list projection', () => {
  beforeAll(() => ensureDatabaseReady())

  test('projects canonical anime progress and nullable detail totals without inventing movie/game progress', async () => {
    const anime = await createItem('anime', `Gallery anime ${crypto.randomUUID()}`)
    const movie = await createItem('movies', `Gallery movie ${crypto.randomUUID()}`)
    const game = await createItem('games', `Gallery game ${crypto.randomUUID()}`)
    const details = await app.request(`/api/items/${anime.id}/anime-details`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ totalEpisodes: 12 }),
    })
    expect(details.status).toBe(201)
    const progress = await app.request(`/api/items/${anime.id}/anime-progress`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ episode: 7 }),
    })
    expect(progress.status).toBe(200)
    const unknown = await createItem('anime', `Unknown-total ${crypto.randomUUID()}`)
    const untracked = await createItem('anime', `No-progress ${crypto.randomUUID()}`)
    expect((await app.request(`/api/items/${unknown.id}/anime-progress`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ episode: 3 }),
    })).status).toBe(200)

    const animeRows = await list('category=anime')
    expect(animeRows.find(row => row.id === anime.id)).toMatchObject({ galleryProgress: { category: 'anime', currentEpisode: 7, totalEpisodes: 12 } })
    expect(animeRows.find(row => row.id === unknown.id)).toMatchObject({ galleryProgress: { category: 'anime', currentEpisode: 3, totalEpisodes: null } })
    expect(animeRows.find(row => row.id === untracked.id)).not.toHaveProperty('galleryProgress')
    for (const [category, id] of [['movies', movie.id], ['games', game.id]]) {
      const row = (await list(`category=${category}`)).find(item => item.id === id)
      expect(row).toBeDefined()
      expect(row).not.toHaveProperty('galleryProgress')
    }
  })

  test('book chapter-only progress survives default zero page; chapter/page totals are read from canonical progress', async () => {
    const book = await createItem('books', `Chapter-only ${crypto.randomUUID()}`)
    const response = await app.request(`/api/items/${book.id}/book-progress`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ totalPages: 400, currentChapter: 12, totalChapters: 36 }),
    })
    expect(response.status).toBe(200)
    expect((await list('category=books')).find(row => row.id === book.id)).toMatchObject({
      galleryProgress: { category: 'books', currentPage: 0, totalPages: 400, currentChapter: 12, totalChapters: 36 },
    })
  })

  test('status-only cross-category query preserves historical status filtering', async () => {
    const active = await createItem('series', `Status active ${crypto.randomUUID()}`)
    const queued = await createItem('books', `Status queued ${crypto.randomUUID()}`)
    const updated = await app.request(`/api/items/${active.id}`, {
      method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: 'in_progress' }),
    })
    expect(updated.status).toBe(200)
    const activeRows = await list('status=in_progress')
    expect(activeRows.some(row => row.id === active.id)).toBe(true)
    expect(activeRows.some(row => row.id === queued.id)).toBe(false)
    expect(activeRows.every(row => row.status === 'in_progress')).toBe(true)
  })

  test('a progress mutation is reflected by the next gallery list read', async () => {
    const series = await createItem('series', `Fresh projection ${crypto.randomUUID()}`)
    const initial = await list('category=series')
    expect(initial.find(row => row.id === series.id)).not.toHaveProperty('galleryProgress')
    const updated = await app.request(`/api/items/${series.id}/series-progress`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ season: 2, episode: 5 }),
    })
    expect(updated.status).toBe(200)
    expect((await list('category=series')).find(row => row.id === series.id)).toMatchObject({
      galleryProgress: { category: 'series', currentSeason: 2, currentEpisode: 5 },
    })
  })
})

import { beforeAll, describe, expect, test } from 'bun:test'

Bun.env.SAGA_DB_PATH = ':memory:'
const { ensureDatabaseReady, sqlite } = await import('../db')
const { createApp } = await import('./app')
const { searchRepository } = await import('./repositories/searchRepository')

const app = createApp()

function insertItem(id: string, category: string, title: string) {
  sqlite.prepare(`
    INSERT INTO items (id, category, title, normalized_title)
    VALUES (?, ?, ?, ?)
  `).run(id, category, title, title.toLowerCase().replace(/[^a-z0-9]+/g, ''))
}

describe('multi-category search behavior', () => {
  beforeAll(() => {
    ensureDatabaseReady()
    for (let index = 0; index < 45; index += 1) {
      insertItem(`fts-book-${index}`, 'books', `PaletteToken filler ${index}`)
      insertItem(`like-book-${index}`, 'books', `LikeNeedle filler ${index}`)
    }
    insertItem('fts-hidden-movie', 'movies', 'PaletteToken hidden movie')
    insertItem('fts-hidden-game', 'games', 'PaletteToken hidden game')
    insertItem('like-hidden-movie', 'movies', 'LikeNeedle hidden movie')
  })

  test('keeps backwards-compatible singular category filtering', async () => {
    const response = await app.request('/api/search?q=PaletteToken&category=movies')
    expect(response.status).toBe(200)
    const { items } = await response.json()
    expect(items.map((item: { id: string }) => item.id)).toContain('fts-hidden-movie')
    expect(items.every((item: { category: string }) => item.category === 'movies')).toBe(true)
  })

  test('returns an OR union for multi-category scopes, ahead of the unscoped cap', async () => {
    const unscoped = await searchRepository.ftsSearch('palettetoken*')
    expect(unscoped).toHaveLength(40)
    expect(unscoped.map(row => row.id)).not.toContain('fts-hidden-movie')

    const response = await app.request('/api/search?q=PaletteToken&category=books&categories=movies,games')
    expect(response.status).toBe(200)
    const { items } = await response.json()
    expect(new Set(items.map((item: { id: string }) => item.id))).toEqual(new Set(['fts-hidden-movie', 'fts-hidden-game']))
  })

  test('rejects invalid multi-category scope at the HTTP boundary', async () => {
    const response = await app.request('/api/search?q=PaletteToken&categories=movies,podcasts')
    expect(response.status).toBe(400)
  })

  test('applies LIKE category filtering before its 40-row cap', async () => {
    const unscoped = await searchRepository.likeSearch('likeneedle')
    expect(unscoped).toHaveLength(40)
    expect(unscoped.map(row => row.id)).not.toContain('like-hidden-movie')

    const rows = await searchRepository.likeSearch('likeneedle', ['movies'])
    expect(rows.map(row => row.id)).toContain('like-hidden-movie')
    expect(rows.every(row => row.category === 'movies')).toBe(true)
  })
})
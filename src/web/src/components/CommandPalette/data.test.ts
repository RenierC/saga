import { describe, expect, it } from 'vitest'
import { buildBody, selectRecentLibraryItems, type RecentLibraryItem } from './data'

function item(id: string, createdAt: string, category: RecentLibraryItem['category'] = 'movies'): RecentLibraryItem {
  return { id, category, title: `Title ${id}`, createdAt, year: 2020, status: 'watchlist', rating: null, coverImage: null }
}

describe('command palette library body', () => {
  it('limits blank Search to ten most recently created items with stable ID ties', () => {
    const items = Array.from({ length: 12 }, (_, index) => item(`item-${String(index).padStart(2, '0')}`, `2026-01-${String(index + 1).padStart(2, '0')}T00:00:00.000Z`))
    items.push(item('tie-b', '2026-02-01T00:00:00.000Z'), item('tie-a', '2026-02-01T00:00:00.000Z'))
    const selected = selectRecentLibraryItems(items, [])
    expect(selected).toHaveLength(10)
    expect(selected.slice(0, 2).map(entry => entry.id)).toEqual(['tie-a', 'tie-b'])
    expect(selected.every(entry => entry.jumpTarget === `/movies/${entry.id}`)).toBe(true)
  })

  it('applies OR category scope before limiting recent Search results', () => {
    const items = [
      ...Array.from({ length: 11 }, (_, index) => item(`game-${index}`, `2026-03-${String(11 - index).padStart(2, '0')}T00:00:00.000Z`, 'games')),
      ...Array.from({ length: 11 }, (_, index) => item(`book-${index}`, `2026-02-${String(11 - index).padStart(2, '0')}T00:00:00.000Z`, 'books')),
      ...Array.from({ length: 11 }, (_, index) => item(`movie-${index}`, `2026-02-${String(11 - index).padStart(2, '0')}T00:00:00.000Z`, 'movies')),
    ]
    const selected = selectRecentLibraryItems(items, ['movies', 'books'])
    expect(selected).toHaveLength(10)
    expect(selected.every(entry => entry.category !== 'games')).toBe(true)
    expect(new Set(selected.map(entry => entry.category))).toEqual(new Set(['movies', 'books']))
    expect(selectRecentLibraryItems(items, ['books']).every(entry => entry.category === 'books')).toBe(true)
  })

  it('keeps typed Search exclusively on server hits and never falls back to recents', () => {
    const recentHits = [item('recent', '2026-02-01T00:00:00.000Z')]
    expect(buildBody({ mode: 'default', query: 'no hit', libraryHits: [], recentHits, resolverHits: [] })).toEqual([
      { kind: 'empty', message: 'No matches', hint: 'Nothing in your library matching “no hit”.' },
    ])
    expect(buildBody({ mode: 'default', query: '', libraryHits: [], recentHits, resolverHits: [] })).toMatchObject([
      { kind: 'row', hit: { id: 'recent' }, action: 'open', autoSelected: true },
    ])
  })
})

import { describe, expect, it } from 'vitest'
import { bookDetailPath } from './bookRouting'

describe('Books detail navigation', () => {
  it('preserves active gallery search parameters when opening a created record', () => {
    expect(bookDetailPath('books:created', '?sort=title&status=watchlist')).toBe('/books/books:created?sort=title&status=watchlist')
  })

  it('opens the detail without a query when the gallery has none', () => {
    expect(bookDetailPath('books:created', '')).toBe('/books/books:created')
  })
})

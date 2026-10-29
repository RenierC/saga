import { describe, expect, test } from 'bun:test'
import { SearchQuerySchema } from './index'

describe('search query category scope', () => {
  test('preserves the singular category contract', () => {
    expect(SearchQuerySchema.parse({ q: 'Dune', category: 'books' })).toEqual({
      q: 'Dune', category: 'books', categories: undefined,
    })
  })

  test('normalizes multi-category scopes and gives them precedence', () => {
    expect(SearchQuerySchema.parse({
      q: 'Dune', category: 'books', categories: ' movies,books,,movies ',
    })).toEqual({ q: 'Dune', category: 'books', categories: ['movies', 'books'] })
    expect(SearchQuerySchema.parse({ categories: ',, ' }).categories).toBeUndefined()
  })

  test('rejects an unknown category in the scope', () => {
    expect(SearchQuerySchema.safeParse({ categories: 'books,podcasts' }).success).toBe(false)
  })
})
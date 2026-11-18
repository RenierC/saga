import { describe, expect, test } from 'bun:test'
import { normalizeGenres } from './genreMetadata'

describe('normalizeGenres', () => {
  test('parses stored JSON arrays and normalizes only explicit aliases', () => {
    expect(normalizeGenres('[" sci-fi ","Science Fiction","Drama","drama","Mystery"]'))
      .toEqual(['Science Fiction', 'Drama', 'Mystery'])
  })

  test('accepts arrays but treats malformed, non-array, and missing data as unknown', () => {
    expect(normalizeGenres(['  Fantasy ', 'fantasy', 7, null])).toEqual(['Fantasy'])
    expect(normalizeGenres('{bad json')).toEqual([])
    expect(normalizeGenres('{"genre":"Drama"}')).toEqual([])
    expect(normalizeGenres(null)).toEqual([])
    expect(normalizeGenres(undefined)).toEqual([])
  })
})

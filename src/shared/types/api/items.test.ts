import { describe, expect, test } from 'bun:test'
import {
  CreateItemSchema,
  CoverImageSchema,
  MovieDetailsSchema,
  AnimeDetailsSchema,
  GameDetailsSchema,
  GameTrackingInputSchema,
  ItemIdParamSchema,
  ItemListQuerySchema,
  UpdateItemSchema,
} from './index'

describe('item API schemas', () => {
  test('accepts exact Kitsu anime identity and rejects malformed or mismatched IDs', () => {
    const identity = { source: 'kitsu', externalId: '42', canonicalUrl: 'https://kitsu.io/anime/42' }
    expect(CreateItemSchema.safeParse({ category: 'anime', title: 'Selected anime', providerIdentity: identity }).success).toBe(true)
    expect(CreateItemSchema.safeParse({ category: 'anime', title: 'Selected anime', providerIdentity: { ...identity, externalId: 'not-numeric' } }).success).toBe(false)
    expect(CreateItemSchema.safeParse({ category: 'anime', title: 'Selected anime', providerIdentity: { ...identity, canonicalUrl: 'https://kitsu.io/anime/99' } }).success).toBe(false)
    expect(CreateItemSchema.safeParse({ category: 'movies', title: 'Wrong category', providerIdentity: identity }).success).toBe(false)
  })

  test('applies create defaults', () => {
    expect(CreateItemSchema.parse({ category: 'anime', title: 'Frieren' })).toEqual({
      category: 'anime',
      title: 'Frieren',
      status: 'watchlist',
      notes: '',
      tags: [],
    })
  })

  test('accepts absolute cover URLs and only bundled demo cover paths on create/update', () => {
    expect(CoverImageSchema.safeParse('https://cdn.example.test/art.jpg').success).toBe(true)
    expect(CreateItemSchema.safeParse({ category: 'books', title: 'Example', coverImage: '/demo-covers/lantern-archive.svg' }).success).toBe(true)
    expect(UpdateItemSchema.safeParse({ coverImage: '/demo-covers/lantern-archive.svg', notes: 'Edited note' }).success).toBe(true)
    for (const coverImage of ['/etc/passwd', '/demo-covers/../private.svg', '/demo-covers/art.svg?x=1', '/uploads/art.svg', 'demo-covers/art.svg']) {
      expect(CoverImageSchema.safeParse(coverImage).success).toBe(false)
      expect(CreateItemSchema.safeParse({ category: 'books', title: 'Example', coverImage }).success).toBe(false)
      expect(UpdateItemSchema.safeParse({ coverImage }).success).toBe(false)
    }
  })

  test('accepts local raster payloads only as a distinct cover choice and rejects server-owned cover references', () => {
    const localCover = { mimeType: 'image/webp', dataBase64: 'UklGRg==' }
    expect(CreateItemSchema.safeParse({ category: 'books', title: 'Example', localCover }).success).toBe(true)
    expect(UpdateItemSchema.safeParse({ localCover: null }).success).toBe(true)
    expect(CreateItemSchema.safeParse({ category: 'books', title: 'Example', localCover, coverImage: null }).success).toBe(false)
    expect(UpdateItemSchema.safeParse({ localCover, coverImage: 'https://example.test/cover.webp' }).success).toBe(false)
    expect(CoverImageSchema.safeParse('http://localhost:34390/api/libraries/personal/items/abc/cover?v=abc').success).toBe(false)
    expect(CoverImageSchema.safeParse('https://cdn.example.test/cover.webp').success).toBe(true)
  })

  test('accepts only known category and status enums', () => {
    expect(CreateItemSchema.safeParse({ category: 'books', title: 'Dune', status: 'completed' }).success).toBe(true)
    expect(CreateItemSchema.safeParse({ category: 'podcasts', title: 'Dune' }).success).toBe(false)
    expect(CreateItemSchema.safeParse({ category: 'books', title: 'Dune', status: 'queued' }).success).toBe(false)
  })

  test('rejects malformed titles', () => {
    expect(CreateItemSchema.safeParse({ category: 'movies', title: '' }).success).toBe(false)
    expect(CreateItemSchema.safeParse({ category: 'movies', title: '   ' }).success).toBe(false)
    expect(CreateItemSchema.safeParse({ category: 'movies', title: '  Dune  ' }).success).toBe(true)
    expect(UpdateItemSchema.safeParse({ title: 'x'.repeat(501) }).success).toBe(false)
  })

  test('preserves selected provider identity only when it matches category', () => {
    expect(CreateItemSchema.safeParse({ category: 'movies', title: 'Dune', providerIdentity: { source: 'cinemeta', externalId: 'tt15239678', canonicalUrl: 'https://www.imdb.com/title/tt15239678/' } }).success).toBe(true)
    expect(CreateItemSchema.safeParse({ category: 'movies', title: 'Legacy Dune', providerIdentity: { source: 'omdb', externalId: 'tt15239678', canonicalUrl: null } }).success).toBe(true)
    const movie = CreateItemSchema.parse({ category: 'movies', title: 'Dune', providerIdentity: { source: 'omdb', externalId: 'tt15239678', canonicalUrl: null } })
    expect(movie.providerIdentity).toEqual({ source: 'omdb', externalId: 'tt15239678', canonicalUrl: null })
    expect(CreateItemSchema.safeParse({ category: 'movies', title: 'Dune', providerIdentity: { source: 'rawg', externalId: '1' } }).success).toBe(false)
  })

  test('strips unknown keys with Zod object defaults', () => {
    expect(UpdateItemSchema.parse({ title: 'Dune', surprise: true })).toEqual({ title: 'Dune' })
  })

  test('permits nullable item fields where the contract allows them', () => {
    expect(UpdateItemSchema.parse({ rating: null, coverImage: null, year: null, revisit: null })).toEqual({
      rating: null,
      coverImage: null,
      year: null,
      revisit: null,
    })
    expect(CreateItemSchema.parse({ category: 'games', title: 'Hades', coverImage: null, year: null }).coverImage).toBeNull()
  })

  test('validates list query enums and item id params', () => {
    expect(ItemListQuerySchema.parse({})).toEqual({})
    expect(ItemListQuerySchema.safeParse({ category: 'food', status: 'paused' }).success).toBe(false)
    expect(ItemListQuerySchema.safeParse({ category: 'podcasts' }).success).toBe(false)
    expect(ItemIdParamSchema.parse({ id: 'item-1' })).toEqual({ id: 'item-1' })
    expect(ItemIdParamSchema.safeParse({ id: '' }).success).toBe(false)
  })
})

describe('category detail schemas', () => {
  test('movie and anime patches preserve omissions and accept explicit clears', () => {
    expect(MovieDetailsSchema.parse({})).toEqual({})
    expect(MovieDetailsSchema.parse({ genres: [], director: null, runtime: null })).toEqual({ genres: [], director: null, runtime: null })
    expect(AnimeDetailsSchema.parse({})).toEqual({})
    expect(AnimeDetailsSchema.parse({ animeType: null, totalEpisodes: null })).toEqual({ animeType: null, totalEpisodes: null })
  })
  test('accepts an optional nullable provider summary without requiring it for legacy game details', () => {
    expect(GameDetailsSchema.parse({ platform: 'PC' })).toEqual({ platform: 'PC' })
    expect(GameDetailsSchema.parse({ description: 'Store summary', platform: 'PC' })).toMatchObject({ description: 'Store summary' })
    expect(GameDetailsSchema.parse({ description: null })).toEqual({ description: null })
    expect(GameDetailsSchema.safeParse({ description: 'x'.repeat(10_001) }).success).toBe(false)
  })

  test('preserves all stored game detail fields', () => {
    expect(GameDetailsSchema.parse({
      description: 'Provider summary',
      platform: 'PC',
      completionStatus: 'completed',
      achievementsUrl: 'https://example.test/achievements',
    })).toEqual({
      description: 'Provider summary',
      platform: 'PC',
      completionStatus: 'completed',
      achievementsUrl: 'https://example.test/achievements',
    })
  })

  test('separates nullable decimal game tracking from strict provider metadata', () => {
    expect(GameTrackingInputSchema.parse({ playtime: 0 })).toEqual({ playtime: 0 })
    expect(GameTrackingInputSchema.parse({ playtime: 42.5, playedOn: 'Custom hardware' })).toEqual({ playtime: 42.5, playedOn: 'Custom hardware' })
    expect(GameTrackingInputSchema.parse({ playtime: null, playedOn: null })).toEqual({ playtime: null, playedOn: null })
    expect(GameTrackingInputSchema.safeParse({ playtime: -0.1 }).success).toBe(false)
    expect(GameTrackingInputSchema.safeParse({}).success).toBe(false)
    expect(GameDetailsSchema.safeParse({ platform: 'PC', playtime: 12 }).success).toBe(false)
  })
})

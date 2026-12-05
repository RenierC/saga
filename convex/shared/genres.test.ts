import { expect, test } from 'vitest'
import { normalizeGenres } from './genres'

test('spellings from different providers become one name', () => {
  expect(normalizeGenres(['Science Fiction', 'sci-fi', 'SCI FI', 'Drama'])).toEqual(['Sci-Fi', 'Drama'])
  expect(normalizeGenres(['Role-playing', 'rpg'])).toEqual(['RPG'])
  expect(normalizeGenres(['Fantasy fiction', 'Horror fiction'])).toEqual(['Fantasy', 'Horror'])
})

test('unknown genres are kept as typed, tidied and de-duplicated in order', () => {
  expect(normalizeGenres(['  Post-apocalyptic ', 'post-apocalyptic', 'Cozy   sim', ''])).toEqual([
    'Post-apocalyptic',
    'Cozy sim',
  ])
})

test('store flags and bad entries are dropped', () => {
  expect(normalizeGenres(['Free To Play', 'Early Access', 'Indie', 7, null, 'Action'])).toEqual(['Action'])
  expect(normalizeGenres('Drama')).toEqual([])
  expect(normalizeGenres(undefined)).toEqual([])
})

test('names are capped in length and count', () => {
  expect(normalizeGenres(['x'.repeat(150)])[0]).toHaveLength(100)
  expect(normalizeGenres(Array.from({ length: 80 }, (_, i) => `G${i}`))).toHaveLength(50)
})

test('a genre named like an object property is just a genre', () => {
  expect(normalizeGenres(['constructor', 'toString'])).toEqual(['constructor', 'toString'])
})

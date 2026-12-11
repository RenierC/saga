import { expect, it } from 'vitest'
import { itemFacts, type ItemDoc } from './facts'

const anime = (airingStatus: string) =>
  ({
    category: 'anime',
    details: { category: 'anime', airingStatus },
    genres: [],
    providerRating: null,
  }) as unknown as ItemDoc

it('shows provider status words as plain copy', () => {
  expect(itemFacts(anime('finished'))[0]).toMatchObject({ label: 'Airing status', value: 'Finished airing' })
  expect(itemFacts(anime('current'))[0]!.value).toBe('Airing')
  expect(itemFacts(anime('something new'))[0]!.value).toBe('Something new')
})

it('capitalises lower-case provider values and leaves cased ones alone', () => {
  const game = {
    category: 'games',
    details: { category: 'games', platform: 'windows, mac, iOS' },
    genres: ['action', 'Visual Novel'],
    providerRating: null,
  } as unknown as ItemDoc
  const facts = itemFacts(game)
  expect(facts.find((fact) => fact.label === 'Genres')?.value).toBe('Action, Visual Novel')
  expect(facts.find((fact) => fact.value === 'Windows, Mac, iOS')).toBeDefined()
})

it.each([
  [45, '45m'],
  [120, '2h'],
  [136, '2h 16m'],
])('reads a runtime of %i minutes as %s', (runtime, text) => {
  const movie = {
    category: 'movies',
    details: { category: 'movies', runtime },
    genres: [],
    providerRating: null,
  } as unknown as ItemDoc
  expect(itemFacts(movie)).toEqual([{ label: 'Runtime', value: text }])
})

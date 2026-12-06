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
  expect(itemFacts(anime('current'))[0].value).toBe('Airing')
  expect(itemFacts(anime('something new'))[0].value).toBe('Something new')
})

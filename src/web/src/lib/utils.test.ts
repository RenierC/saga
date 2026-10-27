import { describe, expect, it } from 'vitest'
import { detailPath } from './utils'

describe('detailPath', () => {
  it('preserves the gallery search string exactly', () => {
    expect(detailPath('movies', 'item-1', '?status=completed&sort=rating')).toBe(
      '/movies/item-1?status=completed&sort=rating',
    )
  })
})

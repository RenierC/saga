import { describe, expect, it } from 'vitest'
import { parseShelfParams, sortsFor } from './shelfParams'

describe('shelf params', () => {
  it('defaults the sort per status, and Completed to rating', () => {
    expect(parseShelfParams('', 'movies').sort).toBe('added')
    expect(parseShelfParams('?status=completed', 'movies').sort).toBe('rating')
    expect(sortsFor('movies', 'queued')).not.toContain('rating')
  })

  it('drops a sort the shelf or status does not offer', () => {
    expect(parseShelfParams('?status=queued&sort=rating', 'movies').sort).toBe('added')
    expect(parseShelfParams('?sort=title', 'all').sort).toBe('added')
    expect(parseShelfParams('?sort=title', 'movies').sort).toBe('title')
  })

  it('keeps the revisit filter to Completed and ignores unknown statuses', () => {
    expect(parseShelfParams('?status=completed&revisit=1', 'books').revisit).toBe(true)
    expect(parseShelfParams('?status=active&revisit=1', 'books').revisit).toBe(false)
    expect(parseShelfParams('?status=nope&genre=Horror', 'books')).toMatchObject({
      status: undefined,
      genre: 'Horror',
    })
  })

  it('still reads the revisit filter from a link made before the rename (?again=1)', () => {
    expect(parseShelfParams('?status=completed&again=1', 'books').revisit).toBe(true)
  })
})

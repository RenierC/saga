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

  it('keeps the rewatch filter to Completed and ignores unknown statuses', () => {
    expect(parseShelfParams('?status=completed&again=1', 'books').again).toBe(true)
    expect(parseShelfParams('?status=active&again=1', 'books').again).toBe(false)
    expect(parseShelfParams('?status=nope&genre=Horror', 'books')).toMatchObject({
      status: undefined,
      genre: 'Horror',
    })
  })
})

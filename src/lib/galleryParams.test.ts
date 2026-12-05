import { describe, expect, it } from 'vitest'
import { parseGalleryParams, sortsFor } from './galleryParams'

describe('gallery params', () => {
  it('defaults the sort per status, and Completed to rating', () => {
    expect(parseGalleryParams('', 'movies').sort).toBe('added')
    expect(parseGalleryParams('?status=completed', 'movies').sort).toBe('rating')
    expect(sortsFor('movies', 'queued')).not.toContain('rating')
  })

  it('drops a sort the shelf or status does not offer', () => {
    expect(parseGalleryParams('?status=queued&sort=rating', 'movies').sort).toBe('added')
    expect(parseGalleryParams('?sort=title', 'all').sort).toBe('added')
    expect(parseGalleryParams('?sort=title', 'movies').sort).toBe('title')
  })

  it('keeps the rewatch filter to Completed and ignores unknown statuses', () => {
    expect(parseGalleryParams('?status=completed&again=1', 'books').again).toBe(true)
    expect(parseGalleryParams('?status=active&again=1', 'books').again).toBe(false)
    expect(parseGalleryParams('?status=nope&genre=Horror', 'books')).toMatchObject({
      status: undefined,
      genre: 'Horror',
    })
  })
})

import { describe, expect, it } from 'vitest'
import { getGalleryViewKey } from './galleryContinuity'

describe('gallery view continuity identity', () => {
  it('uses effective filter and sort rather than query ordering', () => {
    expect(getGalleryViewKey('anime', '?status=paused&sort=title')).toBe(
      getGalleryViewKey('anime', '?sort=title&status=paused'),
    )
    expect(getGalleryViewKey('anime', '')).toBe(getGalleryViewKey('anime', '?sort=added&status='))
  })

  it('ignores unsupported filters, sorts and unrelated parameters', () => {
    expect(getGalleryViewKey('anime', '?status=unknown&sort=unknown&extra=value')).toBe(getGalleryViewKey('anime', ''))
  })

  it('separates library, category, selected filter and selected sort', () => {
    const views = [
      getGalleryViewKey('anime', ''),
      getGalleryViewKey('books', ''),
      getGalleryViewKey('anime', '?status=paused'),
      getGalleryViewKey('anime', '?status=completed'),
      getGalleryViewKey('anime', '?sort=rating'),
      getGalleryViewKey('anime', '?genre=Horror'),
      getGalleryViewKey('anime', '?status=completed&again=1'),
      getGalleryViewKey('all', ''),
    ]
    expect(new Set(views).size).toBe(views.length)
  })
})

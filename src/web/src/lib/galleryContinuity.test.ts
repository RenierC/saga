import { describe, expect, it } from 'vitest'
import { getGalleryViewKey } from './galleryContinuity'

describe('gallery view continuity identity', () => {
  it('uses effective filter and sort rather than query ordering', () => {
    expect(getGalleryViewKey('demo', 'anime', '?status=paused&sort=title'))
      .toBe(getGalleryViewKey('demo', 'anime', '?sort=title&status=paused'))
    expect(getGalleryViewKey('demo', 'anime', ''))
      .toBe(getGalleryViewKey('demo', 'anime', '?sort=createdAt&status='))
  })

  it('ignores unsupported filters, sorts and unrelated parameters', () => {
    expect(getGalleryViewKey('demo', 'anime', '?status=unknown&sort=unknown&extra=value'))
      .toBe(getGalleryViewKey('demo', 'anime', ''))
  })

  it('separates library, category, selected filter and selected sort', () => {
    const views = [
      getGalleryViewKey('demo', 'anime', ''),
      getGalleryViewKey('personal', 'anime', ''),
      getGalleryViewKey('demo', 'books', ''),
      getGalleryViewKey('demo', 'anime', '?status=paused'),
      getGalleryViewKey('demo', 'anime', '?sort=rating'),
    ]
    expect(new Set(views).size).toBe(views.length)
  })

  it('distinguishes movie year filters without changing other categories', () => {
    expect(getGalleryViewKey('demo', 'movies', '?year=2020')).not.toBe(getGalleryViewKey('demo', 'movies', '?year=2021'))
    expect(getGalleryViewKey('demo', 'anime', '?year=2020')).toBe(getGalleryViewKey('demo', 'anime', ''))
  })

  it('matches the gallery movie fallback for an unsupported category', () => {
    expect(getGalleryViewKey('demo', undefined, ''))
      .toBe(getGalleryViewKey('demo', 'movies', ''))
    expect(getGalleryViewKey('demo', 'unsupported', ''))
      .toBe(getGalleryViewKey('demo', 'movies', ''))
  })
})

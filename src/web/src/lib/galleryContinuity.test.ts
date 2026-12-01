import { describe, expect, it } from 'vitest'
import { getGalleryViewKey } from './galleryContinuity'

describe('gallery view continuity identity', () => {
  it('uses effective filter and sort rather than query ordering', () => {
    expect(getGalleryViewKey('anime', '?status=paused&sort=title'))
      .toBe(getGalleryViewKey('anime', '?sort=title&status=paused'))
    expect(getGalleryViewKey('anime', ''))
      .toBe(getGalleryViewKey('anime', '?sort=createdAt&status='))
  })

  it('ignores unsupported filters, sorts and unrelated parameters', () => {
    expect(getGalleryViewKey('anime', '?status=unknown&sort=unknown&extra=value'))
      .toBe(getGalleryViewKey('anime', ''))
  })

  it('separates library, category, selected filter and selected sort', () => {
    const views = [
      getGalleryViewKey('anime', ''),
      getGalleryViewKey('books', ''),
      getGalleryViewKey('anime', '?status=paused'),
      getGalleryViewKey('anime', '?sort=rating'),
    ]
    expect(new Set(views).size).toBe(views.length)
  })

  it('distinguishes movie year filters without changing other categories', () => {
    expect(getGalleryViewKey('movies', '?year=2020')).not.toBe(getGalleryViewKey('movies', '?year=2021'))
    expect(getGalleryViewKey('anime', '?year=2020')).toBe(getGalleryViewKey('anime', ''))
  })

  it('matches the gallery movie fallback for an unsupported category', () => {
    expect(getGalleryViewKey(undefined, ''))
      .toBe(getGalleryViewKey('movies', ''))
    expect(getGalleryViewKey('unsupported', ''))
      .toBe(getGalleryViewKey('movies', ''))
  })
})

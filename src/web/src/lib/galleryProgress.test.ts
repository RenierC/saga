import { describe, expect, it } from 'vitest'
import { formatGalleryProgress } from './galleryProgress'

describe('formatGalleryProgress', () => {
  it('formats known and unknown anime totals and preserves real zero', () => {
    expect(formatGalleryProgress({ category: 'anime', currentEpisode: 7, totalEpisodes: 12 })).toBe('Ep 7/12')
    expect(formatGalleryProgress({ category: 'anime', currentEpisode: 7, totalEpisodes: null })).toBe('Ep 7')
    expect(formatGalleryProgress({ category: 'anime', currentEpisode: 0, totalEpisodes: 12 })).toBe('Ep 0/12')
    expect(formatGalleryProgress({ category: 'anime', currentEpisode: 4, totalEpisodes: 0 })).toBe('Ep 4')
  })
  it('keeps series season and episode distinct', () => {
    expect(formatGalleryProgress({ category: 'series', currentSeason: 2, currentEpisode: 4 })).toBe('S2 · E4')
  })
  it('prefers pages, falls back to chapters and omits absent tracking', () => {
    expect(formatGalleryProgress({ category: 'books', currentPage: 123, totalPages: 410, currentChapter: 12, totalChapters: 36 })).toBe('p. 123/410')
    expect(formatGalleryProgress({ category: 'books', currentPage: null, totalPages: null, currentChapter: 12, totalChapters: 36 })).toBe('Ch. 12/36')
    expect(formatGalleryProgress({ category: 'books', currentPage: 0, totalPages: 410, currentChapter: null, totalChapters: null })).toBe('p. 0/410')
    expect(formatGalleryProgress({ category: 'books', currentPage: 0, totalPages: 410, currentChapter: 12, totalChapters: 36 })).toBe('Ch. 12/36')
    expect(formatGalleryProgress({ category: 'books', currentPage: 0, totalPages: 0, currentChapter: 0, totalChapters: 0 })).toBe('p. 0')
    expect(formatGalleryProgress({ category: 'books', currentPage: null, totalPages: null, currentChapter: null, totalChapters: null })).toBeNull()
    expect(formatGalleryProgress(undefined)).toBeNull()
  })
})
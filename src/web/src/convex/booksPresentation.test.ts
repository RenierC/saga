import { describe, expect, it } from 'vitest'
import type { ConvexBook } from './BooksContext'
import { bookProviderLabel, mapBookToDetail, mapBookToGallery } from './booksPresentation'

function book(overrides: Partial<ConvexBook> = {}): ConvexBook {
  return {
    _id: 'books:fictional' as ConvexBook['_id'],
    _creationTime: 1,
    title: 'The Moon Sail',
    author: 'R. Example',
    publishedYear: 2024,
    publisher: null,
    totalPages: 100,
    isbn: null,
    edition: null,
    language: null,
    description: null,
    genres: null,
    status: 'in_progress',
    rating: null,
    consumptionCount: null,
    revisit: null,
    page: 0,
    note: 'Personal note, separate from provider summary',
    category: 'books',
    sourceKey: 'fixture-openlibrary:fictional-source-id',
    source: { provider: 'fixture-openlibrary', id: 'fictional-source-id', summary: 'Provider description' },
    coverStorageId: undefined,
    coverUrl: null,
    coverThumbUrl: null,
    coverMode: null,
    coverState: 'none',
    providerCoverAvailable: false,
    providerRetryAvailable: false,
    ...overrides,
  }
}

describe('Books presentation adapters', () => {
  it('maps real stored gallery fields and keeps zero progress distinct from unknown', () => {
    const mapped = mapBookToGallery(book())
    expect(mapped).toMatchObject({
      id: 'books:fictional',
      category: 'books',
      title: 'The Moon Sail',
      year: 2024,
      status: 'in_progress',
      rating: null,
      coverImage: null,
      galleryProgress: { currentPage: 0, totalPages: 100 },
    })
    expect(mapBookToGallery(book({ page: undefined, totalPages: undefined })).galleryProgress)
      .toMatchObject({ currentPage: null, totalPages: null })
  })

  it('keeps personal note, provider summary, selected identity and tracking fields separate', () => {
    const mapped = mapBookToDetail(book({ rating: 8.5, consumptionCount: 0, revisit: false }))
    expect(mapped.item).toMatchObject({ rating: 8.5, consumptionCount: 0, revisit: 0, notes: 'Personal note, separate from provider summary' })
    expect(mapped.details.source).toMatchObject({ provider: 'fixture-openlibrary', id: 'fictional-source-id', summary: 'Provider description' })
    expect(mapped.item.notes).not.toBe(mapped.details.source.summary)
    expect(mapBookToDetail(book({ consumptionCount: null, revisit: null })).item)
      .toMatchObject({ consumptionCount: null, revisit: null })
  })

  it('labels the deterministic fixture and manual source honestly', () => {
    expect(bookProviderLabel('fixture-openlibrary')).toBe('Open Library fixture')
    expect(bookProviderLabel('openlibrary')).toBe('Open Library')
    expect(bookProviderLabel('manual')).toBeNull()
  })
})

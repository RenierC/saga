import type { ConvexBook } from './BooksContext'
import type { BookPresentationItem, BookReferenceData } from '@/pages/BookDetailPresentation'
import type { GalleryCardItem } from '@/components/GalleryPresentation'

export function mapBookToGallery(book: ConvexBook): GalleryCardItem {
  return {
    id: book._id,
    category: 'books',
    title: book.title,
    year: book.publishedYear,
    status: book.status,
    rating: book.rating,
    coverImage: book.coverThumbUrl,
    coverState: book.coverState,
    galleryProgress: {
      category: 'books',
      currentPage: book.page ?? null,
      totalPages: book.totalPages ?? null,
      currentChapter: null,
      totalChapters: null,
    },
  }
}

export function mapBookToDetail(book: ConvexBook): { item: BookPresentationItem; details: BookReferenceData } {
  return {
    item: {
      id: book._id,
      title: book.title,
      year: book.publishedYear,
      coverImage: book.coverUrl,
      coverState: book.coverState,
      rating: book.rating,
      status: book.status,
      notes: book.note,
      updatedAt: null,
      consumptionCount: book.consumptionCount,
      revisit: book.revisit === null ? null : book.revisit ? 1 : 0,
    },
    details: {
      author: book.author || null,
      publishedYear: book.publishedYear,
      publisher: book.publisher,
      totalPages: book.totalPages ?? null,
      isbn: book.isbn,
      edition: book.edition,
      language: book.language,
      description: book.description,
      genres: book.genres,
      source: { provider: book.source.provider, id: book.source.id, summary: book.source.summary, canonicalUrl: book.source.canonicalUrl ?? null },
    },
  }
}

export function bookProviderLabel(provider: string): string | null {
  if (provider === 'openlibrary') return 'Open Library'
  if (provider === 'fixture-openlibrary' || provider === 'saga-demo-fixture') return 'Open Library fixture'
  return provider === 'manual' ? null : provider
}

/**
 * Open Library Service
 *
 * Book search and metadata via the Open Library API.
 * Free, no API key required.
 * Docs: https://openlibrary.org/developers/api
 */

import type { ResolverResult } from '@saga/shared/types'

type ProviderFetcher = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>

interface OpenLibraryDoc {
  key: string
  title: string
  author_name?: string[]
  first_publish_year?: number
  cover_i?: number
  isbn?: string[]
  publisher?: string[]
  number_of_pages_median?: number
}

interface OpenLibrarySearchResponse {
  docs?: OpenLibraryDoc[]
}

interface OpenLibraryWork {
  title?: string
  authors?: Array<{ author?: { key?: string; name?: string }; key?: string; name?: string }>
  number_of_pages?: number | string | null
  publishers?: string[]
  publisher?: string[]
}

export class OpenLibraryService {
  private readonly searchUrl = 'https://openlibrary.org/search.json'
  private readonly workUrl = 'https://openlibrary.org'

  constructor(private readonly fetcher: ProviderFetcher = fetch) {}

  /**
   * Search for books by title.
   * Returns up to 8 results with author, year, cover, and ISBN.
   */
  async searchByTitle(title: string): Promise<ResolverResult[]> {
    const qs = new URLSearchParams({ q: title, limit: '8' })
    const res = await this.fetcher(`${this.searchUrl}?${qs}`)
    if (!res.ok) throw new Error(`OpenLibrary search failed (${res.status})`)
    const data = await res.json() as OpenLibrarySearchResponse
    if (!data || typeof data !== 'object' || !Array.isArray(data.docs)) throw new Error('OpenLibrary response validation failed')
    if (!data.docs.every(doc => doc && typeof doc.key === 'string' && typeof doc.title === 'string')) {
      throw new Error('OpenLibrary response validation failed')
    }

    return (data.docs || []).slice(0, 8).map((doc): ResolverResult => ({
      source: 'openlibrary',
      externalId: doc.key,
      canonicalUrl: doc.key ? `${this.workUrl}${doc.key}` : null,
      title: doc.title,
      year: doc.first_publish_year || null,
      coverImage: doc.cover_i ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-L.jpg` : null,
      subtitle: doc.author_name?.[0] || null,
      details: {
        author: doc.author_name?.[0] || null,
        totalPages: doc.number_of_pages_median || null,
        publishedYear: doc.first_publish_year || null,
        isbn: doc.isbn?.[0] || null,
        publisher: doc.publisher?.[0] || null,
      },
    }))
  }

  /**
   * Fetch full work details by Open Library work ID (e.g. /works/OL21221785W).
   * Used to enrich a book entry after it's been added.
   */
  async fetchWorkDetails(externalId: string): Promise<{ author: string | null; totalPages: number | null; publisher: string | null }> {
    const path = externalId.startsWith('/') ? externalId : `/${externalId}`
    const res = await this.fetcher(`${this.workUrl}${path}.json`)

    if (!res.ok) throw new Error(`OpenLibrary request failed (${res.status})`)

    const data = await res.json() as OpenLibraryWork
    const authorRef = data.authors?.[0]?.author?.key || data.authors?.[0]?.key || null
    let author: string | null = null

    if (authorRef) {
      try {
        const authorRes = await this.fetcher(`${this.workUrl}${authorRef}.json`)
        if (authorRes.ok) {
          const authorData = await authorRes.json() as { name?: string; personal_name?: string }
          author = authorData.name || authorData.personal_name || authorRef
        } else {
          author = authorRef
        }
      } catch {
        author = authorRef
      }
    }

    const totalPages = typeof data.number_of_pages === 'number'
      ? data.number_of_pages
      : typeof data.number_of_pages === 'string'
        ? Number(data.number_of_pages) || null
        : null

    const publisher = data.publishers?.[0] || data.publisher?.[0] || null

    return { author, totalPages, publisher }
  }
}

export const openLibraryService = new OpenLibraryService()

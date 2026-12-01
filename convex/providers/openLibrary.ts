// Books: Open Library search. A work has no richer lookup yet, so lookup finds nothing more to fill.
import type { Fetcher, Hit, Provider } from './types'
import { fetchJson, record } from './util'

const SEARCH_URL = 'https://openlibrary.org/search.json'
const RESULT_LIMIT = 10
const MAX_QUERY_LENGTH = 120

function textList(value: unknown, field: string): string[] | undefined {
  if (value === undefined || value === null) return undefined
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string'))
    throw new Error(`Open Library returned invalid ${field} data.`)
  return value as string[]
}

function parseDoc(value: unknown): Hit {
  if (!record(value)) throw new Error('Open Library returned an invalid book result.')
  const { key, title } = value
  if (typeof key !== 'string' || (!/^\/?works\/OL\d+W$/.test(key) && !/^OL\d+W$/.test(key)))
    throw new Error('Open Library returned an invalid work identifier.')
  if (typeof title !== 'string' || !title.trim() || title.length > 500)
    throw new Error('Open Library returned an invalid book title.')
  const authors = textList(value.author_name, 'author')
  const year = value.first_publish_year
  const coverId = value.cover_i
  if (
    year !== undefined &&
    year !== null &&
    (typeof year !== 'number' || !Number.isInteger(year) || year < 1 || year > 9999)
  )
    throw new Error('Open Library returned an invalid publication year.')
  if (
    coverId !== undefined &&
    coverId !== null &&
    (typeof coverId !== 'number' || !Number.isSafeInteger(coverId) || coverId <= 0)
  )
    throw new Error('Open Library returned an invalid cover identifier.')
  const workId = key.startsWith('/works/') ? key : key.startsWith('works/') ? `/${key}` : `/works/${key}`
  const author = authors?.join(', ')
  return {
    provider: 'openlibrary',
    id: workId,
    title: title.trim(),
    year: typeof year === 'number' ? year : null,
    coverUrl: typeof coverId === 'number' ? `https://covers.openlibrary.org/b/id/${coverId}-L.jpg` : null,
    url: `https://openlibrary.org${workId}`,
    ...(author ? { author } : {}),
  }
}

export function createOpenLibrary(fetcher: Fetcher = fetch): Provider {
  return {
    async search(text) {
      const query = text.trim()
      if (!query) return []
      if (query.length > MAX_QUERY_LENGTH)
        throw new Error(`Search text must be ${MAX_QUERY_LENGTH} characters or fewer.`)
      const url = new URL(SEARCH_URL)
      url.searchParams.set('q', query)
      url.searchParams.set('fields', 'key,title,author_name,first_publish_year,first_sentence,cover_i')
      url.searchParams.set('limit', String(RESULT_LIMIT))
      const payload = await fetchJson(fetcher, 'Open Library', url.toString(), {
        'user-agent': 'Saga personal media tracker',
      })
      if (!record(payload) || !Array.isArray(payload.docs) || payload.docs.length > RESULT_LIMIT)
        throw new Error('Open Library returned an invalid search response. Try again later.')
      return payload.docs.map(parseDoc)
    },
    async lookup() {
      return null
    },
  }
}

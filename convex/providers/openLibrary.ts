// Books: Open Library search (with the median page count) and a lookup of the work's description.
import { normalizeGenres } from '../shared/genres'
import type { Fetcher, Hit, ProviderDetails, Provider } from './types'
import { fetchJson, present, record, text } from './util'

const SITE = 'https://openlibrary.org'
const SEARCH_URL = `${SITE}/search.json`
const WORK_ID = /^\/works\/OL[1-9][0-9]*W$/
const HEADERS = { 'user-agent': 'Saga personal media tracker' }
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
  const pages = value.number_of_pages_median
  const workId = key.startsWith('/works/') ? key : key.startsWith('works/') ? `/${key}` : `/works/${key}`
  const author = authors?.join(', ')
  return {
    provider: 'openlibrary',
    id: workId,
    title: title.trim(),
    year: typeof year === 'number' ? year : null,
    coverUrl: typeof coverId === 'number' ? `https://covers.openlibrary.org/b/id/${coverId}-L.jpg` : null,
    url: `${SITE}${workId}`,
    ...(author ? { author } : {}),
    // Nice to have: an odd page count is dropped, not an error.
    ...(typeof pages === 'number' && Number.isInteger(pages) && pages > 0 && pages < 10_000
      ? { totalPages: pages }
      : {}),
  }
}

/** A work's description is a string or `{ value }`, often with markdown links and a "----" source footer. */
function describe(value: unknown): string | undefined {
  const raw = typeof value === 'string' ? value : record(value) ? value.value : null
  if (typeof raw !== 'string') return undefined
  const body = raw.split(/\s-{4,}(?:\s|$)/)[0]!.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
  return text(body, 10_000) ?? undefined
}

/** Open Library subjects are free-form (places, characters, translations). Only those that clearly name a genre count. */
const SUBJECT_GENRES: [RegExp, string][] = [
  [/\b(science[- ]fiction|sci-fi)\b/i, 'Sci-Fi'],
  [/\bfantasy\b/i, 'Fantasy'],
  [/\b(mystery|detective)\b/i, 'Mystery'],
  [/\b(thriller|suspense)\b/i, 'Thriller'],
  [/\bhorror\b/i, 'Horror'],
  [/\b(romance|love stories)\b/i, 'Romance'],
  [/^(historical fiction|history)$/i, 'History'],
  [/^biograph(y|ies)$/i, 'Biography'],
  [/^(adventure stories|adventure fiction)$/i, 'Adventure'],
  [/^(humor|humorous stories)$/i, 'Comedy'],
  [/^dystopias?$/i, 'Dystopian'],
  [/^graphic novels$/i, 'Graphic Novel'],
  [/^poetry$/i, 'Poetry'],
]

function subjectGenres(subjects: unknown): string[] | undefined {
  if (!Array.isArray(subjects)) return undefined
  const genres = normalizeGenres(
    subjects.flatMap((subject) =>
      typeof subject === 'string' ? [SUBJECT_GENRES.find(([pattern]) => pattern.test(subject.trim()))?.[1]] : [],
    ),
  ).slice(0, 5)
  return genres.length ? genres : undefined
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
      url.searchParams.set('fields', 'key,title,author_name,first_publish_year,cover_i,number_of_pages_median')
      url.searchParams.set('limit', String(RESULT_LIMIT))
      const payload = await fetchJson(fetcher, 'Open Library', url.toString(), { headers: HEADERS })
      if (!record(payload) || !Array.isArray(payload.docs) || payload.docs.length > RESULT_LIMIT)
        throw new Error('Open Library returned an invalid search response. Try again later.')
      return payload.docs.map(parseDoc)
    },
    async lookup(id): Promise<ProviderDetails | null> {
      if (!WORK_ID.test(id)) throw new Error('Invalid Open Library work ID')
      const work = await fetchJson(fetcher, 'Open Library', `${SITE}${id}.json`, { headers: HEADERS })
      if (work === null) return null
      if (!record(work) || work.key !== id)
        throw new Error('Open Library returned a different work than the one asked for')
      return {
        url: `${SITE}${id}`,
        ...present({ description: describe(work.description), genres: subjectGenres(work.subjects) }),
      }
    },
  }
}

import { resolve } from 'node:path'
import { ConvexHttpClient } from 'convex/browser'
import { api } from '../convex/_generated/api'
import type { Id } from '../convex/_generated/dataModel'
import { openDemoTarget } from './convex-demo-target'
import { assertBaselinePersonalState, assertResumeSafe, parseBaselineArgs, selectExactCandidate, validateAnimeProviderDetails } from './convex-demo-baseline-logic'

const BASELINE = 'saga-demo-baseline-v1'
const categories = ['anime', 'movies', 'series', 'books', 'games'] as const
type Category = typeof categories[number]
type Candidate = { id: string; title: string; year?: number | null; posterUrl?: string; canonicalUrl?: string; details?: any; [key: string]: any }
type Entry = { category: Category; wanted: string; query: string; untouched: boolean; provider: string; candidate: Candidate }
type ItemId = Id<'items'>

const inputs: Array<{ category: Category; wanted: string; provider: string; untouched: boolean; year?: number; providerId?: string }> = [
  { category: 'anime', wanted: 'Cowboy Bebop', provider: 'kitsu', untouched: true },
  { category: 'anime', wanted: 'Spirited Away', provider: 'kitsu', untouched: false },
  // The year is an explicit disambiguator; the live result must prove it.
  { category: 'movies', wanted: 'Jumanji', provider: 'cinemeta', untouched: true, year: 1995 },
  { category: 'movies', wanted: 'Back to the Future', provider: 'cinemeta', untouched: false },
  { category: 'series', wanted: 'Breaking Bad', provider: 'tvmaze', untouched: true },
  { category: 'series', wanted: 'Avatar: The Last Airbender', provider: 'tvmaze', untouched: false, year: 2005 },
  { category: 'books', wanted: 'The Hobbit', provider: 'openlibrary', untouched: true, providerId: '/works/OL27482W' },
  { category: 'books', wanted: 'The Left Hand of Darkness', provider: 'openlibrary', untouched: false },
  { category: 'games', wanted: 'Portal 2', provider: 'steam', untouched: true },
  { category: 'games', wanted: 'Hollow Knight', provider: 'steam', untouched: false },
]
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
const key = (entry: Entry, suffix = 'create') => `${BASELINE}:${entry.category}:${entry.candidate.id}:${suffix}`

async function main() {
  const options = parseBaselineArgs(process.argv.slice(2))
  const source = resolve(options.source)
  if (source !== options.source) throw new Error('--source must be a canonical absolute path; pass the resolved initialized source copy.')
  const target = await openDemoTarget(source, options.endpoint)
  const client = new ConvexHttpClient(target.endpoint)
  const lifecycle = await client.query(api.runtime.lifecycle, {})
  if (lifecycle.busy) throw new Error('Demo capture/restore is active; inspect operator status before populating examples.')
  const expectedGeneration = lifecycle.generation
  console.log(`Verified owned anonymous demo target at ${target.endpoint} (source ${target.source}).`)

  // Live provider discovery is completed for all ten titles before any write.
  const entries: Entry[] = []
  for (const input of inputs) {
    let rows: Candidate[]
    if (input.category === 'anime') rows = await client.action(api.animeProvider.search, { text: input.wanted }) as Candidate[]
    else if (input.category === 'movies') rows = await client.action(api.movieProvider.search, { text: input.wanted }) as Candidate[]
    else if (input.category === 'series') rows = await client.action(api.seriesProvider.search, { text: input.wanted }) as Candidate[]
    else if (input.category === 'games') rows = await client.action(api.gameProvider.search, { text: input.wanted }) as Candidate[]
    else rows = await client.action(api.books.providerSearch, { query: input.wanted }) as Candidate[]
    // Selected from a reviewed live result: do not confuse adaptations or editions
    // with the intended work, and never synthesize a missing provider result.
    const candidates = input.providerId === undefined ? rows : rows.filter(row => row.id === input.providerId)
    const candidate = selectExactCandidate(candidates, input.wanted, input.year === undefined ? undefined : { year: input.year })
    if (typeof candidate.id !== 'string' || !candidate.id || typeof candidate.title !== 'string' || (input.category !== 'movies' && typeof candidate.canonicalUrl !== 'string')) throw new Error(`Provider returned an invalid identity for ${input.wanted}.`)
    if (input.category === 'anime') candidate.details = validateAnimeProviderDetails(candidate.details)
    entries.push({ ...input, query: input.wanted, candidate })
    console.log(`LIVE ${input.category}: ${candidate.title}${candidate.year != null ? ` (${candidate.year})` : ''} [${input.provider}:${candidate.id}]${candidate.posterUrl ? ' provider artwork URL present' : candidate.coverId ? ' provider cover ID present' : ' no provider artwork in search result'}`)
  }

  const existing: Array<{ category: Category; title: string; provider: string | null; providerId: string | null; item: any }> = []
  for (const category of categories) {
    const ref = api[category].list as any
    const page = await client.query(ref, { paginationOpts: { numItems: 100, cursor: null }, sort: 'createdAt' }) as { page: Array<{ _id: ItemId; title: string }>; isDone: boolean }
    if (!page.isDone) throw new Error(`Refusing baseline: ${category} demo library exceeds the bounded 100-item preflight.`)
    for (const row of page.page) {
      const item = await client.query(api[category].get as any, { id: row._id }) as any
      const sourceInfo = item?.source
      existing.push({ category, title: row.title, provider: sourceInfo?.provider ?? null, providerId: sourceInfo?.id ?? null, item })
    }
  }
  assertResumeSafe(existing, entries.map(entry => ({ category: entry.category, title: entry.candidate.title, provider: entry.provider, providerId: entry.candidate.id })))
  if (existing.length && options.mode === 'apply' && !options.confirmedResume) throw new Error('Matching baseline items already exist. Review the plan, then add --confirm-baseline-resume only if these are prior items from this task-owned baseline run.')
  const expected = new Map(entries.map(entry => [JSON.stringify([entry.category, entry.provider, entry.candidate.id]), entry]))
  for (const row of existing) {
    const entry = expected.get(JSON.stringify([row.category, row.provider, row.providerId]))
    if (!entry) throw new Error(`Existing ${row.category} data is not attributable to this baseline.`)
    assertBaselinePersonalState(row.category, row.item, entry.untouched ? 'untouched' : 'exercised', entry.candidate.title)
  }
  if (existing.length) console.log(`RESUME preflight: ${existing.length} exact provider-identity match(es); task-owned target attested and only baseline-compatible personal fields found.`)
  else console.log('PREFLIGHT demo library is empty.')

  if (options.mode === 'apply') {
    const selected = entries.find(entry => entry.category === 'movies' && entry.wanted === 'Jumanji')
    if (!selected || selected.candidate.id !== options.reviewedJumanjiId) throw new Error('Live Jumanji (1995) provider ID differs from the exact ID reviewed in the plan; refusing writes.')
    console.log(`REVIEWED Jumanji (1995) provider identity confirmed: cinemeta:${selected.candidate.id}`)
  }

  if (options.mode === 'plan') {
    console.log('PLAN only; no mutations were issued. Review each live title/source/ID. Re-run with --confirm-task-owned-demo --apply --review-jumanji-id <exact-reviewed-ID>; add --confirm-baseline-resume only for this task-owned baseline.')
    return
  }

  const results: Array<{ category: Category; id: string; title: string; source: string; sourceId: string; role: 'untouched' | 'exercised'; artwork: string }> = []
  for (const entry of entries) {
    const c = entry.candidate
    let id: ItemId
    if (entry.category === 'anime') {
      const created = await client.mutation(api.anime.create, {
        title: c.title, year: c.year ?? null, totalEpisodes: c.details?.totalEpisodes ?? null, expectedGeneration,
        intentId: key(entry), provider: { id: c.id, canonicalUrl: c.canonicalUrl!, ...(c.posterUrl ? { posterUrl: c.posterUrl } : {}), details: c.details },
      })
      id = created.id
    } else if (entry.category === 'movies') {
      id = (await client.mutation(api.movies.create, { expectedGeneration, intentId: key(entry), title: c.title, ...(c.year != null ? { year: c.year } : {}), provider: { id: c.id, ...(c.posterUrl ? { posterUrl: c.posterUrl } : {}) } })).id
    } else if (entry.category === 'series') {
      id = (await client.mutation(api.series.create, {
        expectedGeneration, intentId: key(entry), title: c.title, ...(c.year !== undefined ? { year: c.year } : {}), provider: { id: c.id, canonicalUrl: c.canonicalUrl!, ...(c.posterUrl ? { posterUrl: c.posterUrl } : {}), details: c.details },
      })).id
    } else if (entry.category === 'games') {
      id = (await client.mutation(api.games.create, {
        expectedGeneration, intentId: key(entry), title: c.title, ...(c.year != null ? { year: c.year } : {}), provider: { id: c.id, canonicalUrl: c.canonicalUrl!, ...(c.posterUrl ? { posterUrl: c.posterUrl } : {}), ...(c.platform !== undefined ? { platform: c.platform } : {}), ...(c.description !== undefined ? { description: c.description } : {}), ...(c.genres !== undefined ? { genres: c.genres } : {}) },
      })).id
    } else {
      id = (await client.mutation(api.books.create, {
        expectedGeneration, title: c.title, author: c.author, ...(c.publishedYear ? { publishedYear: c.publishedYear } : {}),
        description: c.summary || undefined, retryKey: key(entry),
        source: { provider: c.provider, id: c.id, summary: c.summary, canonicalUrl: c.canonicalUrl!, ...(c.coverId ? { coverId: c.coverId } : {}) },
      })).id
    }

    if (entry.category === 'books' && c.coverId) {
      const coverResult = await client.action(api.bookCovers.loadProvider, { id, retry: false })
      console.log(`ARTWORK books id=${id} coverId=${c.coverId} provider-result=${coverResult}`)
    }

    if (!entry.untouched) {
      if (entry.category === 'anime') await client.action(api.animeEnrichment.enrich, { id })
      else if (entry.category === 'movies') await client.action(api.movieProvider.enrich, { id })
      else if (entry.category === 'series') await client.action(api.seriesProvider.enrich, { id })
      else if (entry.category === 'games') await client.action(api.gameProvider.enrich, { id })
      const item = await client.query(api[entry.category].get as any, { id }) as any
      const note = `Illustrative demo note for ${item.title}; not personal data.`
      if (entry.category !== 'books') {
        const update = api[entry.category].updatePersonal as any
        for (const change of [
          { field: 'status', value: 'in_progress', expected: 'watchlist' },
          { field: 'rating', value: 8, expected: null },
          { field: 'note', value: note, expected: '' },
        ]) await client.mutation(update, { id, intentId: `${key(entry, change.field)}`, change })
      }
      if (entry.category === 'anime') {
        await client.mutation(api.animeTracking.command, { id, command: { type: 'mark_next', actionId: key(entry, 'tracking-mark-next'), expectedRevision: 0 } })
      } else if (entry.category === 'series') {
        await client.mutation(api.seriesTracking.command, { id, command: { type: 'mark_next', actionId: key(entry, 'tracking-mark-next'), expectedRevision: 0 } })
      } else if (entry.category === 'movies') {
        await client.mutation(api.movies.updateCount, { id, intentId: key(entry, 'view-log'), change: { kind: 'increment' } })
      } else if (entry.category === 'games') {
        await client.mutation(api.games.logPlay, { id, intentId: key(entry, 'play-log') })
      } else if (entry.category === 'books') {
        const book = await client.query(api.books.get, { id })
        if (!book) throw new Error(`Book disappeared before progress update: ${c.title}.`)
        const note = `Illustrative demo note for ${book.title}; not personal data.`
        await client.mutation(api.books.saveNote, { id, note, expectedNote: book.note })
        await client.mutation(api.books.saveRating, { id, rating: 8 })
        await client.mutation(api.books.saveStatus, { id, status: 'in_progress' })
        await client.mutation(api.books.savePage, { id, page: 1, expectedPage: book.page ?? null })
      }
    }

    let item = await client.query(api[entry.category].get as any, { id }) as any
    if (!item || item.title !== c.title || item.source?.provider !== entry.provider || item.source?.id !== c.id) throw new Error(`Read-back verification failed for ${entry.category} ${c.title}.`)
    assertBaselinePersonalState(entry.category, item, entry.untouched ? 'untouched' : 'exercised', c.title)
    // Provider artwork can finish asynchronously; report only what the API currently confirms.
    for (let attempt = 0; attempt < 5 && !item.coverUrl && !item.coverThumbUrl && item.coverState === 'loading'; attempt++) {
      await pause(500)
      item = await client.query(api[entry.category].get as any, { id }) as any
    }
    const artwork = item.coverUrl || item.coverThumbUrl || item.galleryCoverUrl ? `ready (${item.coverState ?? 'provider URL'})` : item.coverState ?? 'not available'
    results.push({ category: entry.category, id: String(id), title: item.title, source: item.source.provider, sourceId: item.source.id, role: entry.untouched ? 'untouched' : 'exercised', artwork })
    console.log(`CREATED ${entry.category} id=${id} title=${JSON.stringify(item.title)} source=${item.source.provider}:${item.source.id} role=${entry.untouched ? 'untouched' : 'exercised'} artwork=${artwork}`)
  }
  if (results.length !== 10) throw new Error(`Expected ten baseline items, completed ${results.length}.`)
  console.log(`PASS provisional demo baseline verified: ${results.length} items across ${categories.length} categories; provider results and read-backs were live.`)
}

try {
  await main()
} catch (error) {
  console.error(`FAIL demo baseline: ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
}

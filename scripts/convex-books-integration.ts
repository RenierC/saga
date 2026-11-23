import { ConvexHttpClient } from 'convex/browser'
import * as jpeg from 'jpeg-js'
import { api } from '../convex/_generated/api'
import type { Id } from '../convex/_generated/dataModel'

const envText = await Bun.file('.env.local').text()
const endpoint = envText.match(/^VITE_CONVEX_URL=(.*)$/m)?.[1]?.trim()
if (!endpoint || !/^http:\/\/127\.0\.0\.1:\d+$/.test(endpoint)) throw new Error('Refusing integration: endpoint is not loopback.')
const ownership = Bun.spawnSync(['bun', 'scripts/convex-local.ts', 'verify', endpoint], { stdout: 'inherit', stderr: 'inherit' })
if (ownership.exitCode !== 0) throw new Error('Refusing integration: local backend ownership proof failed.')
const client = new ConvexHttpClient(endpoint)
const listBooks = async () => (await client.query(api.books.list, { paginationOpts: { numItems: 100, cursor: null } })).page
const bookHistory = async (id: Id<'items'>) => (await client.query(api.books.activityFor, { id, paginationOpts: { numItems: 50, cursor: null } })).page
const check = (condition: unknown, message: string) => {
  if (!condition) throw new Error(`FAIL: ${message}`)
  console.log(`PASS ${message}`)
}
const source = { provider: 'manual', id: '', summary: '' }
const retryKey = `convex-integration-${crypto.randomUUID()}`
let created: Id<'items'> | undefined
let seed: Id<'items'> | undefined
function coverBytes(color: [number, number, number]) {
  const rgba = new Uint8Array(240 * 360 * 4)
  for (let index = 0; index < rgba.length; index += 4) { rgba[index] = color[0]; rgba[index + 1] = color[1]; rgba[index + 2] = color[2]; rgba[index + 3] = 255 }
  const encoded = jpeg.encode({ width: 240, height: 360, data: rgba }, 82).data
  return encoded.buffer.slice(encoded.byteOffset, encoded.byteOffset + encoded.byteLength) as ArrayBuffer
}

async function saveCover(id: Id<'items'>, color: [number, number, number]) {
  await client.action(api.bookCovers.saveCustom, { id, bytes: coverBytes(color) })
}

try {
  await client.mutation(api.books.resetDemo, { confirmation: "RESET_FICTIONAL_BOOKS_DEMO" })
  const initial = (await listBooks()).find(book => book.source?.provider === 'saga-demo-fixture' && book.source?.id === 'fixture-moon-sail')
  check(Boolean(initial), 'reset restores the fictional Books fixture through a real mutation')
  if (!initial) throw new Error('Fictional Books fixture missing after reset.')
  seed = initial._id
  const originalSeedSource = initial.source

  created = (await client.mutation(api.books.create, { title: 'Boundary fixture', author: 'Local verifier', retryKey, source })).id
  let changedRetryRejected = false
  try { await client.mutation(api.books.create, { title: 'Changed retry payload', author: 'Changed author', retryKey, source }) } catch { changedRetryRejected = true }
  check(changedRetryRejected, 'a changed payload cannot reuse the same intent ID')
  const retry = await client.mutation(api.books.create, { title: 'Boundary fixture', author: 'Local verifier', retryKey, source })
  check(retry.id === created && !retry.created, 'same retry reopens the existing item without claiming a new add')
  const firstRead = await client.query(api.books.get, { id: created })
  check(firstRead?.title === 'Boundary fixture' && firstRead.author === 'Local verifier', 'same-key retries do not overwrite the initial payload')
  check(firstRead?.rating === null && firstRead.consumptionCount === null && firstRead.revisit === null && firstRead.page === undefined && firstRead.note === '', 'new item preserves unknown rating, count, revisit and page as distinct from zero')

  await client.mutation(api.books.saveDetails, {
    id: created,
    expectedRevision: 0,
    author: 'Example Writer',
    publishedYear: 2024,
    publisher: 'Fictional Press',
    totalPages: 100,
    isbn: '9780000000002',
    edition: 'First edition',
    language: 'en',
    description: 'Reference description',
    genres: ['Fiction', 'Adventure'],
  })
  const references = await client.query(api.books.get, { id: created })
  check(references?.author === 'Example Writer' && references.publishedYear === 2024 && references.publisher === 'Fictional Press'
    && references.totalPages === 100 && references.isbn === '9780000000002' && references.edition === 'First edition'
    && references.language === 'en' && references.description === 'Reference description' && references.genres?.join(',') === 'Fiction,Adventure',
  'all supported book reference fields persist through the metadata mutation')
  check(references?.status === 'watchlist' && references.rating === null && references.consumptionCount === null && references.page === undefined && references.note === '',
    'metadata saves leave status, rating, count, page and personal note unchanged')

  await client.mutation(api.books.savePage, { id: created, page: 0, expectedPage: null })
  await client.mutation(api.books.savePage, { id: created, page: 100, expectedPage: 0 })
  let page = await client.query(api.books.get, { id: created })
  check(page?.page === 100 && page.status === 'watchlist', 'page-at-total remains an independent progress value and does not auto-complete')
  const eventsBeforeNoop = await bookHistory(created)
  await client.mutation(api.books.savePage, { id: created, page: 100, expectedPage: 100 })
  const eventsAfterNoop = await bookHistory(created)
  check(eventsAfterNoop.length === eventsBeforeNoop.length, 'unchanged page saves are no-ops without duplicate history')
  let boundsRejected = false
  try { await client.mutation(api.books.savePage, { id: created, page: 101, expectedPage: 100 }) } catch { boundsRejected = true }
  page = await client.query(api.books.get, { id: created })
  check(boundsRejected && page?.page === 100, 'page beyond known total is rejected without changing progress')

  await client.mutation(api.books.saveStatus, { id: created, status: 'in_progress' })
  await client.mutation(api.books.saveRating, { id: created, rating: 8 })
  await client.mutation(api.books.saveRevisit, { id: created, revisit: true })
  await client.mutation(api.books.saveNote, { id: created, note: 'Private note text', expectedNote: '' })
  await client.mutation(api.books.saveCount, { id: created, consumptionCount: null, expectedCount: null })
  await client.mutation(api.books.saveCount, { id: created, consumptionCount: 0, expectedCount: null })
  await client.mutation(api.books.logRead, { id: created, intentId: 'integration-read-one' })
  await client.mutation(api.books.logRead, { id: created, intentId: 'integration-read-two' })
  const tracked = await client.query(api.books.get, { id: created })
  check(tracked?.status === 'in_progress' && tracked.rating === 8 && tracked.revisit === true && tracked.consumptionCount === 2,
    'status, rating, revisit and two intentional read increments persist independently')
  check(tracked?.note === 'Private note text' && tracked.source.summary === '' && tracked.source.provider === 'manual' && tracked.source.id === '',
    'personal note edits preserve the separate selected source identity and provider text')
  const history = await bookHistory(created)
  check(history.filter(event => event.meaning === 'read_logged').length === 2 && history.filter(event => event.meaning === 'reading_position_changed').length === 2,
    'intentional count increments and page writes each produce their expected bounded history events')

  await saveCover(created, [33, 99, 149])
  const firstUrl = (await client.query(api.books.get, { id: created }))?.coverUrl
  const firstThumb = (await client.query(api.books.get, { id: created }))?.coverThumbUrl
  check(Boolean(firstUrl && firstThumb && (await fetch(firstUrl)).ok && (await fetch(firstThumb)).ok), 'custom cover processing stores detail and gallery renditions')
  const beforeInvalidCover = await client.query(api.books.get, { id: created })
  let invalidCoverRejected = false
  try { await client.action(api.bookCovers.saveCustom, { id: created, bytes: Uint8Array.from([1, 2, 3, 4, 5, 6]).buffer }) } catch { invalidCoverRejected = true }
  const afterInvalidCover = await client.query(api.books.get, { id: created })
  check(invalidCoverRejected && beforeInvalidCover?.coverUrl === afterInvalidCover?.coverUrl && beforeInvalidCover?.coverThumbUrl === afterInvalidCover?.coverThumbUrl
    && afterInvalidCover?.coverMode === 'custom' && afterInvalidCover.coverState === 'ready', 'malformed server-side replacement is rejected while retaining the valid custom art and ready state')
  await saveCover(created, [171, 77, 48])
  const replacementUrl = (await client.query(api.books.get, { id: created }))?.coverUrl
  check(Boolean(firstUrl && !(await fetch(firstUrl)).ok && replacementUrl && replacementUrl !== firstUrl && (await fetch(replacementUrl)).ok), 'cover replacement changes the asset URL and removes the old object')
  await client.mutation(api.books.removeCover, { id: created })
  check((await client.query(api.books.get, { id: created }))?.coverUrl === null, 'cover removal clears the reference')

  const selected = await client.mutation(api.books.create, {
    title: 'Different payload', author: 'Different author', retryKey: `${retryKey}-provider`,
    source: { provider: originalSeedSource.provider, id: originalSeedSource.id, summary: 'Replacement summary must not replace existing metadata.' },
  })
  check(selected.id === seed && !selected.created, 'provider identity prevents a duplicate selected-source add across retry keys')
  const seedAfter = await client.query(api.books.get, { id: initial._id })
  check(seedAfter?.source.summary === originalSeedSource.summary && seedAfter.title === initial.title, 'duplicate source retries preserve original provider text and title')

  await client.mutation(api.books.resetDemo, { confirmation: "RESET_FICTIONAL_BOOKS_DEMO" })
  check(Boolean((await listBooks()).find(book => book.source?.provider === 'saga-demo-fixture' && book.source?.id === 'fixture-moon-sail')), 'demo reset restores the known fictional Books record')
} finally {
  if (created) await client.mutation(api.books.remove, { id: created }).catch(() => undefined)
  if (seed) await client.mutation(api.books.remove, { id: seed }).catch(() => undefined)
  const fixture = (await listBooks()).find(book => book.source?.provider === 'saga-demo-fixture' && book.source?.id === 'fixture-moon-sail')
  if (fixture) await client.mutation(api.books.remove, { id: fixture._id }).catch(() => undefined)
}

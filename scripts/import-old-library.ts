// Milestone 6, one shot: `bun scripts/import-old-library.ts <copy of the old saga.db>`
// Imports the old SQLite library into the library a running `bun dev` (or `bun run library`) serves.
// Set SAGA_DATA_ROOT the same way as for that stack. It refuses a library that already has items.
// Never point it at the old app's own file: it reads a copy, opened read-only.
import { Database } from 'bun:sqlite'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { OldItem } from '../convex/importOld'

const file = process.argv[2]
if (!file || !existsSync(file)) throw new Error('Usage: bun scripts/import-old-library.ts <copy of saga.db>')

// ── talk to the local backend through the patched Convex CLI, like scripts/saga-dev.ts ──
const root = process.cwd()
const convexDir = process.env.SAGA_DATA_ROOT ? resolve(process.env.SAGA_DATA_ROOT, 'project') : root
if (!existsSync(resolve(convexDir, '.env.local')))
  throw new Error(`No library at ${convexDir}. Start its stack first (bun dev / bun run library).`)
function run(fn: string, args: object) {
  const result = spawnSync('bun', [resolve(root, 'node_modules/.bin/convex'), 'run', fn, JSON.stringify(args)], {
    cwd: convexDir,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    env: {
      PATH: process.env.PATH ?? '/usr/bin:/bin',
      HOME: resolve(root, '.saga-data', 'home'),
      TMPDIR: process.env.TMPDIR ?? '/tmp',
      CONVEX_AGENT_MODE: 'anonymous',
    },
  })
  if (result.status !== 0) throw new Error(`convex run ${fn} failed:\n${result.stderr}`)
  return JSON.parse(result.stdout) as unknown
}

// ── read the old file ──
const db = new Database(file, { readonly: true })
type Row = Record<string, string | number | null>
const all = (sql: string) => db.query(sql).all() as Row[]
const byItem = (rows: Row[]) => new Map(rows.map((row) => [row.item_id as string, row]))
const groupByItem = (rows: Row[]) => {
  const map = new Map<string, Row[]>()
  for (const row of rows) map.set(row.item_id as string, [...(map.get(row.item_id as string) ?? []), row])
  return map
}
const ms = (text: string) => {
  const value = Date.parse(text.includes('T') ? text : `${text.replace(' ', 'T')}Z`)
  if (Number.isNaN(value)) throw new Error(`Unreadable date: ${text}`)
  return value
}
const str = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : undefined)
const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : undefined)

const items = all('select * from items order by created_at')
const details = {
  movies: byItem(all('select * from movie_details')),
  series: byItem(all('select * from series_details')),
  anime: byItem(all('select * from anime_details')),
  books: byItem(all('select * from book_details')),
  games: byItem(all('select * from game_details')),
}
const progress = byItem([
  ...all('select item_id, 1 as season, episode from anime_progress'),
  ...all('select item_id, season, episode from series_progress'),
])
const ids = groupByItem(all('select * from external_ids'))
const activity = groupByItem(all('select * from activity_log order by event_time, created_at'))

// ── sources: Cinemeta/TVmaze/Open Library ids carry over; AniList ids go through Kitsu's mapping table ──
const kitsuCacheFile = `${file}.kitsu.json`
const kitsuCache: Record<string, string | null> = existsSync(kitsuCacheFile)
  ? JSON.parse(readFileSync(kitsuCacheFile, 'utf8'))
  : {}
async function kitsuFor(anilistId: string) {
  if (anilistId in kitsuCache) return kitsuCache[anilistId]
  const query = new URLSearchParams({
    'filter[externalSite]': 'anilist/anime',
    'filter[externalId]': anilistId,
    include: 'item', // without it Kitsu leaves relationships.item.data out
  })
  const response = await fetch(`https://kitsu.io/api/edge/mappings?${query}`, {
    headers: { accept: 'application/vnd.api+json' },
    signal: AbortSignal.timeout(15_000),
  })
  if (!response.ok) throw new Error(`Kitsu mapping for AniList ${anilistId}: HTTP ${response.status}`)
  const body = (await response.json()) as {
    data?: { relationships?: { item?: { data?: { type: string; id: string } } } }[]
  }
  const target = body.data?.[0]?.relationships?.item?.data
  kitsuCache[anilistId] = target?.type === 'anime' ? target.id : null
  writeFileSync(kitsuCacheFile, JSON.stringify(kitsuCache, null, 1))
  await Bun.sleep(250)
  return kitsuCache[anilistId]
}

async function source(category: OldItem['category'], rows: Row[]): Promise<OldItem['source']> {
  const find = (...names: string[]) => rows.find((row) => names.includes(row.source as string))
  const url = (row: Row) => str(row.canonical_url)
  if (category === 'movies') {
    const row = find('imdb', 'omdb')
    return row ? { provider: 'cinemeta', id: row.external_id as string, url: url(row) } : null
  }
  if (category === 'series') {
    const row = find('tvmaze')
    return row ? { provider: 'tvmaze', id: row.external_id as string, url: url(row) } : null
  }
  if (category === 'books') {
    const row = find('openlibrary')
    return row ? { provider: 'openlibrary', id: row.external_id as string, url: url(row) } : null
  }
  if (category === 'anime') {
    const row = find('anilist')
    const id = row ? await kitsuFor(row.external_id as string) : null
    return id ? { provider: 'kitsu', id, url: `https://kitsu.io/anime/${id}` } : null
  }
  return null // games: RAWG ids have no counterpart in the new providers
}

// ── map rows to the shape convex/importOld.ts takes ──
const skipped: string[] = []
const oldItems: OldItem[] = []
const expected: Record<string, number> = {}
for (const item of items) {
  const category = item.category as OldItem['category'] | 'food'
  if (category === 'food') {
    skipped.push(`${item.title} (food)`)
    continue
  }
  expected[category] = (expected[category] ?? 0) + 1
  const tags = JSON.parse((item.tags as string) || '[]') as string[]
  if (tags.length) skipped.push(`tags on ${item.title}: ${tags.join(', ')}`)
  const d = details[category].get(item.id as string) ?? {}
  const position = progress.get(item.id as string)
  const sourceRows = ids.get(item.id as string) ?? []
  const resolved = await source(category, sourceRows)
  if (!resolved && sourceRows.length)
    skipped.push(`source for ${item.title} (${sourceRows.map((row) => row.source).join(', ')})`)
  oldItems.push({
    category,
    title: item.title as string,
    status: item.status as OldItem['status'],
    notes: (item.notes as string) ?? '',
    rating: num(item.rating) ?? null,
    count: num(item.rewatch_count ?? item.consumption_count) ?? 0,
    revisit: num(item.revisit) ?? null,
    year: num(item.year) ?? num(d.year) ?? num(d.published_year) ?? null,
    coverUrl: str(item.cover_image) ?? null,
    createdAt: ms(item.created_at as string),
    updatedAt: ms(item.updated_at as string),
    source: resolved,
    description: str(d.plot) ?? str(d.description) ?? null,
    genres: JSON.parse((d.genres as string) || '[]') as string[],
    runtime: num(d.runtime),
    director: str(d.director),
    imdbRating: num(d.imdb_rating),
    network: str(d.network),
    showStatus: str(d.show_status),
    totalSeasons: num(d.total_seasons),
    totalEpisodes: num(d.total_episodes),
    tvmazeRating: num(d.tvmaze_rating),
    studio: str(d.studio),
    animeType: str(d.anime_type),
    airingStatus: str(d.airing_status),
    author: str(d.author),
    publisher: str(d.publisher),
    isbn: str(d.isbn),
    totalPages: num(d.total_pages),
    currentPage: num(d.current_page),
    platform: str(d.platform),
    playtime: num(d.playtime),
    position: position ? { season: position.season as number, episode: position.episode as number } : null,
    activity: (activity.get(item.id as string) ?? []).map((row) => ({
      type: row.event_type as string,
      at: ms(row.event_time as string),
      payload: (row.payload as string) || '{}',
    })),
  })
}

// ── send it ──
const before = run('importOld:counts', {}) as Record<string, number>
if (Object.values(before).some((count) => count > 0))
  throw new Error(`This library already has items (${JSON.stringify(before)}). Import only into an empty library.`)

const totals = { items: 0, events: 0, viewings: 0 }
const skippedEvents: Record<string, number> = {}
const sourceDropped: string[] = []
let batch: OldItem[] = []
const flush = () => {
  if (!batch.length) return
  const report = run('importOld:batch', { items: batch }) as typeof totals & {
    skipped: Record<string, number>
    sourceDropped: string[]
  }
  totals.items += report.items
  totals.events += report.events
  totals.viewings += report.viewings
  for (const [type, count] of Object.entries(report.skipped)) skippedEvents[type] = (skippedEvents[type] ?? 0) + count
  sourceDropped.push(...report.sourceDropped)
  batch = []
}
for (const item of oldItems) {
  batch.push(item)
  if (JSON.stringify(batch).length > 60_000 || batch.length >= 40) flush() // stay well under the argv size limit
}
flush()

const after = run('importOld:counts', {}) as Record<string, number>
console.log('\nCategory   old  new')
for (const category of Object.keys(after))
  console.log(
    `${category.padEnd(9)} ${String(expected[category] ?? 0).padStart(4)} ${String(after[category]).padStart(4)}${(expected[category] ?? 0) === after[category] ? '' : '  MISMATCH'}`,
  )
console.log(`\nImported ${totals.items} items, ${totals.events} events, ${totals.viewings} viewings.`)
console.log(`Activity rows not carried over (no counterpart): ${JSON.stringify(skippedEvents)}`)
if (sourceDropped.length) console.log(`Sources dropped as duplicates:\n  ${sourceDropped.join('\n  ')}`)
if (skipped.length) console.log(`Not carried over:\n  ${skipped.join('\n  ')}`)

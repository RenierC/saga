// Genre backfill: `bun scripts/backfill-genres.ts`
// Fills empty genres from each item's provider source, on the library a running `bun dev` (or `bun run library`)
// serves; set SAGA_DATA_ROOT the same way as for that stack. It only sets genres on items that have none (never
// notes, ratings or progress), so running it twice changes nothing the second time. Prints coverage before and
// after, and the titles still empty with the reason. Hits the live providers, one lookup at a time.
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import type { BackfillRow } from '../convex/genreBackfill'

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

const rows: BackfillRow[] = []
let cursor: string | null = null
for (;;) {
  const page = run('providers/index:backfillGenres', { cursor }) as {
    cursor: string
    done: boolean
    rows: BackfillRow[]
  }
  rows.push(...page.rows)
  process.stdout.write(`\r${rows.length} items checked`)
  if (page.done) break
  cursor = page.cursor
}

const categories = [...new Set(rows.map((row) => row.category))].sort()
console.log('\n\nGenre coverage   total  before  after')
for (const category of categories) {
  const mine = rows.filter((row) => row.category === category)
  console.log(
    `${category.padEnd(15)} ${String(mine.length).padStart(6)} ${String(mine.filter((r) => r.before).length).padStart(7)} ${String(mine.filter((r) => r.after).length).padStart(6)}`,
  )
}
const empty = rows.filter((row) => !row.after)
console.log(`\nStill empty (${empty.length}):`)
for (const row of empty.sort((a, b) => a.category.localeCompare(b.category) || a.title.localeCompare(b.title)))
  console.log(`  ${row.category.padEnd(7)} ${row.title}: ${row.reason}`)

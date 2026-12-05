// Activity rollup backfill: `bun scripts/backfill-activity-days.ts`
// Fills the per-day rollup (`days`) from the events of the library a running `bun dev` (or `bun run library`)
// serves; set SAGA_DATA_ROOT the same way as for that stack. Open the app once first so it stores its time zone.
// It only recounts days from events, so running it twice changes nothing the second time.
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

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

let cursor: string | null = null
let events = 0
for (;;) {
  const page = run('activity:backfillDays', { cursor, numItems: 100 }) as {
    cursor: string
    done: boolean
    events: number
  }
  events += page.events
  process.stdout.write(`\r${events} events counted`)
  if (page.done) break
  cursor = page.cursor
}
console.log('\nDone.')

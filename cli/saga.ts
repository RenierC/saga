#!/usr/bin/env bun
// `saga`: the agent CLI. Run as `bun run saga <command>`; `saga help` lists the commands.
// It talks to a running library through the same public queries, mutations and actions the app uses. Scratch
// (`bun dev`) unless --library; every write is a dry run unless --apply; the owner's library is backed up
// (`bun run library:export`) before anything is applied to it.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ConvexHttpClient } from 'convex/browser'
import { api } from '../convex/_generated/api'
import type { Id } from '../convex/_generated/dataModel'
import { CATEGORIES, type Category } from '../convex/shared/categories'
import { overview, parseArgs, usage, UsageError, type Flags } from './args'
import {
  applyPlan,
  byTitle,
  parseBatch,
  parseSource,
  plan,
  reason,
  table,
  toEntry,
  today,
  type Client,
  type Done,
  type Entry,
  type Row,
} from './batch'

export type Target = { name: 'scratch' | 'library'; url: string }

/** What `run` needs from the outside world; tests pass an in-memory backend and capture the output. */
export type World = {
  out: (text: string) => void
  /** Where the target line and hints go (stderr), so stdout stays clean for --json. */
  note: (text: string) => void
  connect: (target: Target) => Promise<Client>
  /** The owner's library backup (`bun run library:export`); throws when it fails. */
  backup: () => void
  readFile: (path: string) => string
  urls: { scratch: string; library: string }
}

/** Which library a command talks to. Scratch unless --library, and scratch must never be the library's address. */
export function resolveTarget(flags: Flags, urls: World['urls']): Target {
  if (flags.library) return { name: 'library', url: urls.library }
  if (new URL(urls.scratch).port === new URL(urls.library).port)
    throw new UsageError(`Scratch points at the owner’s library (${urls.scratch}). Check .env.local; nothing was sent.`)
  return { name: 'scratch', url: urls.scratch }
}

const describe = (target: Target) =>
  target.name === 'library' ? `THE OWNER’S LIBRARY (${target.url})` : `scratch (${target.url})`

const isCategory = (value: string | undefined): value is Category =>
  (CATEGORIES as readonly string[]).includes(value ?? '')

function needCategory(value: string | undefined, command: string): Category {
  if (!isCategory(value)) throw new UsageError(`${command} needs a category: ${CATEGORIES.join(', ')}.`)
  return value
}

const text = (flags: Flags, name: string) => (typeof flags[name] === 'string' ? (flags[name] as string) : undefined)

/** The item fields shared by add and set, as an entry's raw fields. Numbers stay as typed so the checks can say so. */
function fieldsFrom(flags: Flags) {
  const raw: Record<string, unknown> = {}
  for (const name of ['status', 'started', 'finished', 'note'])
    if (text(flags, name) !== undefined) raw[name] = flags[name]
  const rating = text(flags, 'rating')
  if (rating !== undefined) raw.rating = /^\d+$/.test(rating) ? Number(rating) : rating
  return raw
}

/** An item named by its id or its exact title (optionally in one category). */
async function findItem(client: Client, ref: string | undefined, flags: Flags) {
  if (!ref) throw new UsageError('Name the item by its id or exact title (find it with `saga find`).')
  const byId = await client.query(api.items.get, { id: ref })
  if (byId) return byId
  const category = text(flags, 'category')
  if (category !== undefined && !isCategory(category))
    throw new UsageError(`--category is one of ${CATEGORIES.join(', ')}.`)
  const found = (
    await Promise.all((category ? [category] : [...CATEGORIES]).map((name) => byTitle(client, name, ref)))
  ).flat()
  if (!found.length) throw new UsageError(`Nothing in the library is titled “${ref}”. Try \`saga find ${ref}\`.`)
  if (found.length > 1)
    throw new UsageError(
      `${found.length} items are titled “${ref}”; use the id:\n` +
        found.map((item) => `  ${item.id}  ${item.category}  ${item.title}`).join('\n'),
    )
  const item = await client.query(api.items.get, { id: found[0].id })
  if (!item) throw new UsageError(`“${ref}” just went away.`)
  return item
}

/** Columns padded to their widest cell (the last one isn't). */
function columns(rows: string[][]) {
  const widths = rows[0]?.map((_, i) => Math.max(...rows.map((row) => row[i].length))) ?? []
  return rows
    .map((row) => row.map((cell, i) => (i < row.length - 1 ? cell.padEnd(widths[i]) : cell)).join('  '))
    .join('\n')
}

/** Shows a plan, and with --apply backs up the owner's library and applies it. Returns the exit code. */
async function runPlan(world: World, client: Client, target: Target, flags: Flags, rows: Row[], entries: Entry[]) {
  const writes = rows.some((row) => row.steps.length)
  const failed = (done: Done[]) => done.some((row) => row.outcome === 'problem' || row.error)
  if (!flags.apply || !writes) {
    if (flags.json) world.out(JSON.stringify({ target: target.name, applied: false, rows }, null, 2))
    else world.out(table(rows))
    world.note(writes ? '\nDry run: nothing changed. Add --apply to make these changes.' : '\nNothing to change.')
    return failed(rows) ? 1 : 0
  }
  if (target.name === 'library') {
    world.note('Backing up the owner’s library first (bun run library:export)…')
    world.backup()
  }
  const done = await applyPlan(client, rows, entries)
  if (flags.json) world.out(JSON.stringify({ target: target.name, applied: true, rows: done }, null, 2))
  else world.out(table(done, { applied: true }))
  world.note(`\nApplied to ${describe(target)}. Run it again to check: everything reads “already there”.`)
  return failed(done) ? 1 : 0
}

const COMMANDS: Record<
  string,
  (world: World, client: Client, target: Target, positional: string[], flags: Flags) => Promise<number>
> = {
  async find(world, client, _target, positional, flags) {
    const query = positional.join(' ').trim()
    if (!query) throw new UsageError('find needs a query, like `saga find hades`.')
    const category = text(flags, 'category')
    if (category !== undefined && !isCategory(category))
      throw new UsageError(`--category is one of ${CATEGORIES.join(', ')}.`)
    const found = await client.query(api.library.search, { text: query, categories: category ? [category] : [] })
    const items = found.map(({ id, category, title, year, status, rating }) => ({
      id,
      category,
      title,
      year,
      status,
      rating,
    }))
    if (flags.json) world.out(JSON.stringify(items, null, 2))
    else if (!items.length)
      world.out(`Nothing in the library matches “${query}”. To add it: saga lookup <category> “${query}”.`)
    else
      world.out(
        columns([
          ['id', 'category', 'status', 'rating', 'year', 'title'],
          ...items.map((item) => [
            item.id,
            item.category,
            item.status,
            item.rating === null ? '–' : String(item.rating),
            item.year === null ? '–' : String(item.year),
            item.title,
          ]),
        ]),
      )
    return 0
  },

  async lookup(world, client, _target, positional, flags) {
    const [first, ...rest] = positional
    const category = needCategory(first, 'lookup')
    const query = rest.join(' ').trim()
    if (!query) throw new UsageError('lookup needs a query, like `saga lookup games "elden ring"`.')
    const hits = await client.action(api.providers.index.search, { category, text: query })
    const inLibrary = hits.length
      ? await client.query(api.items.bySource, {
          category,
          sources: hits.slice(0, 50).map(({ provider, id }) => ({ provider, id })),
        })
      : []
    const results = hits.map((hit) => ({
      source: `${hit.provider}:${hit.id}`,
      title: hit.title,
      year: hit.year,
      ...(hit.author ? { author: hit.author } : {}),
      url: hit.url,
      inLibrary: inLibrary.find((match) => match.provider === hit.provider && match.id === hit.id)?.itemId ?? null,
    }))
    if (flags.json) world.out(JSON.stringify(results, null, 2))
    else if (!results.length)
      world.out(`No ${category} results for “${query}”. Try other words, or add it with --manual.`)
    else
      world.out(
        columns([
          ['source', 'year', 'title', 'url'],
          ...results.map((hit) => [
            hit.source,
            hit.year === null ? '–' : String(hit.year),
            `${hit.title}${hit.author ? ` · ${hit.author}` : ''}${hit.inLibrary ? ' [in library]' : ''}`,
            hit.url ?? '',
          ]),
        ]),
      )
    return 0
  },

  async add(world, client, target, positional, flags) {
    const [first, source, ...extra] = positional
    const category = needCategory(first, 'add')
    if (extra.length) throw new UsageError('add takes one provider id. Quote a title with spaces: --title "…".')
    if (!source && !flags.manual)
      throw new UsageError(`add needs a provider id from \`saga lookup ${category} …\`, or --manual.`)
    if (source && flags.manual) throw new UsageError('Give a provider id or --manual, not both.')
    const raw = {
      category,
      title: text(flags, 'title'),
      ...(source ? { source } : { manual: true }),
      ...fieldsFrom(flags),
    }
    const entry = toEntry(raw, 1, await today(client))
    return runPlan(world, client, target, flags, await plan(client, [entry]), [entry])
  },

  async set(world, client, target, positional, flags) {
    if (positional.length > 1) throw new UsageError('Quote a title with spaces: saga set "Elden Ring" …')
    const fields = fieldsFrom(flags)
    if (!Object.keys(fields).length)
      throw new UsageError('Nothing to set. Give --status, --rating, --started or --finished (see `saga set --help`).')
    const item = await findItem(client, positional[0], flags)
    const raw = { category: item.category, title: item.title, manual: true, ...fields }
    const entry = { ...toEntry(raw, 1, await today(client)), itemId: item._id }
    return runPlan(world, client, target, flags, await plan(client, [entry]), [entry])
  },

  async relink(world, client, target, positional, flags) {
    const [ref, sourceText, ...extra] = positional
    if (extra.length) throw new UsageError('Quote a title with spaces: saga relink "Elden Ring" steam:1245620')
    const item = await findItem(client, ref, flags)
    if (!sourceText) throw new UsageError(`relink needs a provider id from \`saga lookup ${item.category} …\`.`)
    const source = parseSource(sourceText, item.category)
    const replace = (text(flags, 'replace') ?? '')
      .split(',')
      .map((field) => field.trim())
      .filter(Boolean)
    const label = `${item.title} → ${source.provider}:${source.id}`
    if (item.source?.provider === source.provider && item.source.id === source.id) {
      world.out(`${label}: already linked. Nothing to change.`)
      return 0
    }
    const [owner] = await client.query(api.items.bySource, { category: item.category, sources: [source] })
    if (owner) {
      world.out(`${label}: problem: another item (${owner.itemId}) already has this source.`)
      return 1
    }
    const metadata = await client.action(api.providers.index.lookup, source)
    if (!metadata) {
      world.out(`${label}: problem: ${source.provider} has no ${source.id}.`)
      return 1
    }
    const mine: Record<string, unknown> = {
      year: item.year,
      description: item.description,
      genres: item.genres.length ? item.genres : null,
      cover: item.coverKind,
      ...item.details,
    }
    const theirs: Record<string, unknown> = {
      year: metadata.year,
      description: metadata.description,
      genres: metadata.genres?.length ? metadata.genres : undefined,
      cover: metadata.coverUrl,
      ...(metadata.details?.category === item.category ? metadata.details : {}),
    }
    delete theirs.category
    const fills = Object.keys(theirs).filter((field) => theirs[field] !== undefined && (mine[field] ?? null) === null)
    const replaces = Object.keys(theirs).filter(
      (field) => theirs[field] !== undefined && (mine[field] ?? null) !== null && replace.includes(field),
    )
    const lines = [
      `${label}${item.source ? ` (was ${item.source.provider}:${item.source.id})` : ''}`,
      `  fills:    ${fills.join(', ') || '–'}`,
      `  replaces: ${[...replaces, ...(replace.includes('title') ? ['title'] : [])].join(', ') || '–'}`,
    ]
    world.out(lines.join('\n'))
    if (!flags.apply) {
      world.note('\nDry run: nothing changed. Add --apply to link it.')
      return 0
    }
    if (target.name === 'library') {
      world.note('Backing up the owner’s library first (bun run library:export)…')
      world.backup()
    }
    await client.mutation(api.items.relink, {
      id: item._id as Id<'items'>,
      source,
      found: { title: item.title, ...metadata },
      replace,
    })
    world.note(`\nLinked on ${describe(target)}.`)
    return 0
  },

  async apply(world, client, target, positional, flags) {
    const [path, ...extra] = positional
    if (!path || extra.length) throw new UsageError('apply takes one batch file: saga apply games.jsonl')
    let content: string
    try {
      content = world.readFile(path)
    } catch {
      throw new UsageError(`Can’t read ${path}.`)
    }
    const { entries, problems } = parseBatch(content, await today(client))
    const rows = await plan(client, entries, problems)
    return runPlan(world, client, target, flags, rows, entries)
  },
}

/** Runs one command line. Returns the exit code: 0 fine, 1 problems (see the output), 2 usage or connection. */
export async function run(argv: string[], world: World): Promise<number> {
  try {
    const { command, positional, flags } = parseArgs(argv)
    if (command === 'help') {
      world.out(positional[0] ? usage(positional[0]) : overview())
      return 0
    }
    if (flags.help) {
      world.out(usage(command))
      return 0
    }
    const target = resolveTarget(flags, world.urls)
    world.note(`Target: ${describe(target)}`)
    let client: Client
    try {
      client = await world.connect(target)
      await client.query(api.settings.get, {})
    } catch {
      throw new UsageError(
        target.name === 'scratch'
          ? `Scratch isn’t running at ${target.url}. Start it with \`bun dev\` in this repo.`
          : `The owner’s library isn’t answering at ${target.url} (systemctl --user status saga-library).`,
      )
    }
    return await COMMANDS[command](world, client, target, positional, flags)
  } catch (error) {
    if (error instanceof UsageError) {
      world.note(error.message)
      return 2
    }
    world.note(`Error: ${reason(error)}`)
    return 1
  }
}

// ── the real world ──────────────────────────────────────────────────────────

const root = resolve(fileURLToPath(import.meta.url), '../..')

/** A stack's Convex address from its .env.local (written by `convex dev`), or its usual port. */
function convexUrl(projectDir: string, fallback: string) {
  const file = resolve(projectDir, '.env.local')
  if (!existsSync(file)) return fallback
  return /^VITE_CONVEX_URL=(.+)$/m.exec(readFileSync(file, 'utf8'))?.[1].trim() ?? fallback
}

if (import.meta.main) {
  const world: World = {
    out: (line) => console.log(line),
    note: (line) => console.error(line),
    connect: async ({ url }) => {
      const http = new ConvexHttpClient(url)
      return {
        query: (fn, args) => http.query(fn, args),
        mutation: (fn, args) => http.mutation(fn, args),
        action: (fn, args) => http.action(fn, args),
      } as Client
    },
    backup: () => {
      const result = spawnSync('bun', ['run', 'library:export'], { cwd: root, stdio: ['ignore', 'inherit', 'inherit'] })
      if (result.status !== 0) throw new UsageError('The backup failed, so nothing was changed.')
    },
    readFile: (path) => readFileSync(path, 'utf8'),
    urls: {
      scratch: convexUrl(root, 'http://127.0.0.1:3220'),
      library: convexUrl(resolve(homedir(), '.local/share/saga-convex/library/project'), 'http://127.0.0.1:3240'),
    },
  }
  process.exit(await run(process.argv.slice(2), world))
}

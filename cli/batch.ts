// Batches: what an entry is, how it reads from a JSONL line, the plan (the dry run: what each entry would change),
// and applying a plan through the app's own public mutations. `add` and `set` are one-entry batches.
import type { FunctionArgs, FunctionReference, FunctionReturnType } from 'convex/server'
import { api } from '../convex/_generated/api'
import type { Id } from '../convex/_generated/dataModel'
import { CATEGORIES, type Category } from '../convex/shared/categories'
import { STATUSES, type Status } from '../convex/shared/status'
import { check } from '../convex/model/dates'
import { localDay, periodKey } from '../convex/model/days'

/** What the CLI needs of a Convex client: `ConvexHttpClient` against a running library, or `convex-test` in tests. */
export type Client = {
  query<F extends FunctionReference<'query'>>(fn: F, args: FunctionArgs<F>): Promise<FunctionReturnType<F>>
  mutation<F extends FunctionReference<'mutation'>>(fn: F, args: FunctionArgs<F>): Promise<FunctionReturnType<F>>
  action<F extends FunctionReference<'action'>>(fn: F, args: FunctionArgs<F>): Promise<FunctionReturnType<F>>
}

const PROVIDERS: Record<Category, string[]> = {
  movies: ['cinemeta'],
  series: ['tvmaze'],
  anime: ['kitsu'],
  books: ['openlibrary'],
  games: ['wikidata', 'steam'],
}

export type Source = { provider: string; id: string }
type Milestone = 'started' | 'finished'

/** One item to add or bring up to date. `itemId` names an item directly (`saga set`); otherwise it is matched by
 * provider id, or for a manual entry by exact title. */
export type Entry = {
  line: number
  category: Category
  title: string
  source: Source | null
  itemId?: Id<'items'>
  status?: Status
  rating?: number
  started?: string
  finished?: string
  note?: string
}

type Step =
  | { kind: 'create'; status: Status }
  | { kind: 'date'; milestone: Milestone; on: string }
  | { kind: 'status'; value: Status }
  | { kind: 'rating'; value: number }
  | { kind: 'note'; value: string }

type Outcome = 'new' | 'there' | 'change' | 'problem'

export type Row = {
  line: number
  category: string
  title: string
  outcome: Outcome
  itemId?: Id<'items'>
  steps: Step[]
  /** What a person should know: the item's own title when it differs, a note left alone, a finish counted today. */
  notes: string[]
  problem?: string
}

const KEYS = new Set(['category', 'title', 'source', 'manual', 'status', 'rating', 'started', 'finished', 'note'])

/** Reads "provider:id" (`steam:1145360`, `wikidata:Q123`) for a category. Throws a message a person can act on. */
export function parseSource(text: string, category: Category): Source {
  const at = text.indexOf(':')
  const [provider, id] = at < 0 ? [text, ''] : [text.slice(0, at).toLowerCase(), text.slice(at + 1).trim()]
  if (!id) throw new Error(`A source is provider:id, like steam:1145360. Find one with \`saga lookup ${category} …\``)
  if (!PROVIDERS[category].includes(provider))
    throw new Error(`${category} come from ${PROVIDERS[category].join(' or ')}, not “${provider}”`)
  return { provider, id }
}

/** Checks a date the way the app does (`model/dates.ts`): real, from 1900, not after `today`. */
function checkDate(on: unknown, field: string, today: string) {
  if (typeof on !== 'string') throw new Error(`${field} is a date string like "2019-05-04", "2019-05" or "2019"`)
  try {
    return check(on, today).key
  } catch (error) {
    throw new Error(`${field}: ${(error as Error).message}`, { cause: error })
  }
}

/** Checks one entry's fields (from a batch line or flags) and returns it, or throws what is wrong. */
export function toEntry(raw: Record<string, unknown>, line: number, today: string): Entry {
  for (const key of Object.keys(raw)) if (!KEYS.has(key)) throw new Error(`Unknown field “${key}”`)
  const category = raw.category
  if (typeof category !== 'string' || !(CATEGORIES as readonly string[]).includes(category))
    throw new Error(`category must be one of ${CATEGORIES.join(', ')}`)
  const title = typeof raw.title === 'string' ? raw.title.trim() : ''
  if (!title) throw new Error('title is required')
  if (raw.manual !== undefined && raw.manual !== true) throw new Error('manual is true or left out')
  if ((raw.source === undefined) === (raw.manual === undefined))
    throw new Error('Give a source ("provider:id" from `saga lookup`) or "manual": true, not both')
  if (raw.source !== undefined && typeof raw.source !== 'string') throw new Error('source is a "provider:id" string')
  const entry: Entry = {
    line,
    category: category as Category,
    title,
    source: typeof raw.source === 'string' ? parseSource(raw.source, category as Category) : null,
  }
  if (raw.status !== undefined) {
    if (!(STATUSES as readonly unknown[]).includes(raw.status)) throw new Error(`status must be ${STATUSES.join(', ')}`)
    entry.status = raw.status as Status
  }
  if (raw.rating !== undefined) {
    if (!Number.isInteger(raw.rating) || (raw.rating as number) < 0 || (raw.rating as number) > 10)
      throw new Error('rating is a whole number from 0 to 10')
    entry.rating = raw.rating as number
  }
  if (raw.started !== undefined) entry.started = checkDate(raw.started, 'started', today)
  if (raw.finished !== undefined) entry.finished = checkDate(raw.finished, 'finished', today)
  if (entry.started && entry.finished && entry.finished < entry.started.slice(0, entry.finished.length))
    throw new Error('finished is before started')
  if (raw.note !== undefined) {
    if (typeof raw.note !== 'string') throw new Error('note is a string')
    if (raw.note.trim()) entry.note = raw.note
  }
  return entry
}

/** A JSONL batch: one entry per line; blank lines and lines starting with # are skipped. A line that can't be read
 * becomes a problem row, so one bad line never hides the others. Repeated items are problems too. */
export function parseBatch(text: string, today: string): { entries: Entry[]; problems: Row[] } {
  const entries: Entry[] = []
  const problems: Row[] = []
  const seen = new Map<string, number>()
  for (const [index, raw] of text.split('\n').entries()) {
    const line = index + 1
    const content = raw.trim()
    if (!content || content.startsWith('#')) continue
    let value: unknown
    let entry: Entry
    try {
      value = JSON.parse(content)
      if (typeof value !== 'object' || value === null || Array.isArray(value))
        throw new Error('A line is one {…} object')
      entry = toEntry(value as Record<string, unknown>, line, today)
    } catch (error) {
      const fields = (typeof value === 'object' && value) || {}
      problems.push(problem(line, fields as Record<string, unknown>, reason(error)))
      continue
    }
    const key = entry.source
      ? `${entry.category}:${entry.source.provider}:${entry.source.id}`
      : `${entry.category}:${entry.title.toLowerCase()}`
    const earlier = seen.get(key)
    if (earlier !== undefined) {
      problems.push(problem(line, entry, `Same item as line ${earlier}`))
      continue
    }
    seen.set(key, line)
    entries.push(entry)
  }
  return { entries, problems }
}

function problem(line: number, fields: { category?: unknown; title?: unknown }, message: string): Row {
  return {
    line,
    category: typeof fields.category === 'string' ? fields.category : '?',
    title: typeof fields.title === 'string' ? fields.title : '?',
    outcome: 'problem',
    steps: [],
    notes: [],
    problem: message,
  }
}

/** The readable part of an error from Convex ("Uncaught Error: That date is in the future" → that sentence). */
export function reason(error: unknown) {
  const text = error instanceof Error ? error.message : String(error)
  const uncaught = /Uncaught (?:Convex)?Error: (.*)/.exec(text)
  return (uncaught?.[1] ?? text.split('\n')[0]).trim()
}

/** Accent- and case-insensitive title key, as the app sorts titles. */
const sameTitle = (a: string, b: string) => {
  const key = (title: string) =>
    title
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()
  return key(a) === key(b)
}

/** Items in a category with this exact title (ignoring case, accents and punctuation). */
export async function byTitle(client: Client, category: Category, title: string) {
  const found = await client.query(api.library.search, { text: title.slice(0, 120), categories: [category] })
  return found.filter((item) => sameTitle(item.title, title))
}

type Event = FunctionReturnType<typeof api.activity.history>['page'][number]

async function historyOf(client: Client, itemId: Id<'items'>) {
  const events: Event[] = []
  let cursor: string | null = null
  for (;;) {
    const page: FunctionReturnType<typeof api.activity.history> = await client.query(api.activity.history, {
      itemId,
      paginationOpts: { numItems: 100, cursor },
    })
    events.push(...page.page)
    if (page.isDone) return events
    cursor = page.continueCursor
  }
}

function milestoneOf(change: Event['change']): Milestone | null {
  if (change.type === 'started' || (change.type === 'status' && change.to === 'active')) return 'started'
  if (change.type === 'completed' || (change.type === 'status' && change.to === 'completed')) return 'finished'
  return null
}

/** The first day a date key covers ('2021' → '2021-01-01'). */
const firstDay = (key: string) => (key.length === 4 ? `${key}-01-01` : key.length === 7 ? `${key}-01` : key)

/** What the status will be after logging the dates (`model/items.ts` → logDate): a queued item moves on (a start makes
 * it Active, a finish Completed). Any other item is completed by a finish only when its status was set on or before
 * that date; a status set later stays (the app reads it as playing it again). `events` are newest first. */
function afterDates(status: Status, steps: Step[], events: Event[], timeZone: string): Status {
  const dates = steps.flatMap((step) => (step.kind === 'date' ? [step] : []))
  const finish = dates.find((step) => step.milestone === 'finished')
  if (status === 'queued') return finish ? 'completed' : dates.length ? 'active' : status
  if (!finish || status === 'completed') return status
  const set = events.find((event) => event.change.type === 'status') ?? events.find((e) => e.change.type === 'added')
  return !set || localDay(set.at, timeZone) <= firstDay(finish.on) ? 'completed' : status
}

/** The dry run of one entry: whether its item is there, and the steps that would bring it to what the entry says. */
async function planEntry(client: Client, entry: Entry, timeZone: string): Promise<Row> {
  const row: Row = {
    line: entry.line,
    category: entry.category,
    title: entry.title,
    outcome: 'new',
    steps: [],
    notes: [],
  }
  const fail = (message: string): Row => ({ ...row, outcome: 'problem', steps: [], problem: message })
  let itemId = entry.itemId
  if (!itemId && entry.source) {
    const [match] = await client.query(api.items.bySource, { category: entry.category, sources: [entry.source] })
    itemId = match?.itemId
  }
  if (!itemId) {
    const named = await byTitle(client, entry.category, entry.title)
    if (entry.source && named.length)
      return fail(
        `“${named[0].title}” (${named[0].id}) is already here without ${entry.source.provider}:${entry.source.id}. ` +
          `Relink it first: saga relink ${named[0].id} ${entry.source.provider}:${entry.source.id}`,
      )
    if (named.length > 1)
      return fail(`${named.length} ${entry.category} are titled “${entry.title}”; use saga set <id>`)
    itemId = named[0]?.id
  }

  if (!itemId) {
    if (entry.source) {
      try {
        const found = await client.action(api.providers.index.lookup, entry.source)
        if (!found) return fail(`${entry.source.provider} has no ${entry.source.id}`)
      } catch (error) {
        return fail(`Couldn’t check ${entry.source.provider}:${entry.source.id}: ${reason(error)}`)
      }
    }
    const dates: Step[] = []
    if (entry.started) dates.push({ kind: 'date', milestone: 'started', on: entry.started })
    if (entry.finished) dates.push({ kind: 'date', milestone: 'finished', on: entry.finished })
    // Without dates the item is added in its status; with dates the dates move it on, as they would in the app.
    const created: Status = dates.length ? 'queued' : (entry.status ?? 'queued')
    const steps: Step[] = [{ kind: 'create', status: created }, ...dates]
    const reached = afterDates(created, dates, [], timeZone)
    if (entry.status && entry.status !== reached) steps.push({ kind: 'status', value: entry.status })
    if ((entry.status ?? reached) === 'completed' && !entry.finished) row.notes.push('counts a finish today')
    if (entry.rating !== undefined) steps.push({ kind: 'rating', value: entry.rating })
    return { ...row, steps }
  }

  const item = await client.query(api.items.get, { id: itemId })
  if (!item) return fail(`No item ${itemId}`)
  if (item.category !== entry.category) return fail(`${itemId} is in ${item.category}, not ${entry.category}`)
  if (!sameTitle(item.title, entry.title)) row.notes.push(`in the library as “${item.title}”`)
  const events = await historyOf(client, item._id)
  const steps: Step[] = []
  for (const milestone of ['started', 'finished'] as const) {
    const on = entry[milestone]
    if (!on) continue
    const logged = events
      .filter((event) => milestoneOf(event.change) === milestone)
      .map((event) => periodKey(event, timeZone))
    // Already logged on that date, or as far as either is known (2020-10 matches 2020-10-04).
    if (logged.some((key) => key.startsWith(on) || on.startsWith(key))) continue
    steps.push({ kind: 'date', milestone, on })
    if (milestone === 'finished' && logged.length)
      row.notes.push(`another finish (already finished ${[...new Set(logged)].join(', ')})`)
  }
  const reached = afterDates(item.status, steps, events, timeZone)
  if (entry.status && entry.status !== reached) {
    if (entry.status === 'completed' && entry.finished)
      row.notes.push(
        `stays ${reached}: its status was set after ${entry.finished}; to complete it anyway, ` +
          `saga set ${item._id} --status completed (counts a finish today)`,
      )
    else {
      steps.push({ kind: 'status', value: entry.status })
      if (entry.status === 'completed') row.notes.push('counts a finish today')
    }
  }
  if (entry.rating !== undefined && entry.rating !== item.rating) steps.push({ kind: 'rating', value: entry.rating })
  if (entry.note !== undefined) {
    if (!item.note.trim()) steps.push({ kind: 'note', value: entry.note })
    else if (item.note.trim() !== entry.note.trim()) row.notes.push('has its own note, left as it is')
  }
  return { ...row, itemId: item._id, outcome: steps.length ? 'change' : 'there', steps }
}

/** The dry run of a batch: one row per entry, in line order, with the problems from reading it. Each new provider id
 * is looked up, so an id the provider doesn't have is a problem before anything is added. */
export async function plan(client: Client, entries: Entry[], problems: Row[] = []) {
  const timeZone = (await client.query(api.settings.get, {})).timeZone ?? 'UTC'
  const rows: Row[] = [...problems]
  for (const entry of entries) {
    try {
      rows.push(await planEntry(client, entry, timeZone))
    } catch (error) {
      rows.push(problem(entry.line, entry, reason(error)))
    }
  }
  return rows.sort((a, b) => a.line - b.line)
}

/** Today's date ('YYYY-MM-DD') in the library's time zone, for checking dates before anything is sent. */
export async function today(client: Client) {
  const timeZone = (await client.query(api.settings.get, {})).timeZone ?? 'UTC'
  return localDay(Date.now(), timeZone)
}

export type Done = Row & { error?: string }

/** Applies a plan, entry by entry, through the app's public mutations (the same ones the UI calls). A failing entry
 * stops there and is reported; the others go on. Problem rows and rows already there are skipped. */
export async function applyPlan(client: Client, rows: Row[], entries: Entry[]): Promise<Done[]> {
  const byLine = new Map(entries.map((entry) => [entry.line, entry]))
  const done: Done[] = []
  for (const row of rows) {
    const entry = byLine.get(row.line)
    if (!entry || !row.steps.length) {
      done.push(row)
      continue
    }
    let id = row.itemId
    try {
      for (const step of row.steps) {
        if (step.kind === 'create') {
          id = (
            await client.mutation(api.items.create, {
              category: entry.category,
              title: entry.title,
              status: step.status,
              ...(entry.source ? { source: entry.source } : {}),
              ...(entry.note ? { note: entry.note } : {}),
            })
          ).id
          continue
        }
        if (!id) throw new Error('No item to change')
        if (step.kind === 'date')
          await client.mutation(api.progress.logDate, { id, milestone: step.milestone, on: step.on })
        else if (step.kind === 'status') {
          // The dates may already have moved it there.
          const now = await client.query(api.items.get, { id })
          if (now && now.status !== step.value)
            await client.mutation(api.items.update, { id, change: { field: 'status', value: step.value } })
        } else if (step.kind === 'rating')
          await client.mutation(api.items.update, { id, change: { field: 'rating', value: step.value } })
        else await client.mutation(api.items.update, { id, change: { field: 'note', value: step.value } })
      }
      done.push({ ...row, itemId: id })
    } catch (error) {
      done.push({ ...row, itemId: id, error: reason(error) })
    }
  }
  return done
}

// ── output ──────────────────────────────────────────────────────────────────

const LABEL: Record<Outcome, string> = {
  new: 'new',
  there: 'already there',
  change: 'will change',
  problem: 'problem',
}

const DONE: Partial<Record<Outcome, string>> = { new: 'added', change: 'changed' }

/** One step in words: "add as queued", "log finished 2020-10-04", "status → dropped". */
function describeStep(step: Step) {
  switch (step.kind) {
    case 'create':
      return `add as ${step.status}`
    case 'date':
      return `log ${step.milestone} ${step.on}`
    case 'status':
      return `status → ${step.value}`
    case 'rating':
      return `rating → ${step.value}`
    case 'note':
      return 'set note'
  }
}

/** The plan (or the result of applying it) as a plain table: line, outcome, category, title, what happens. */
export function table(rows: Done[], { applied = false } = {}) {
  const outcome = (row: Done) =>
    row.error ? 'failed' : applied && (row.outcome === 'new' || row.outcome === 'change') ? 'done' : LABEL[row.outcome]
  const what = (row: Done) =>
    [
      ...(row.error ? [row.error] : row.problem ? [row.problem] : row.steps.map(describeStep)),
      ...row.notes.map((note) => `(${note})`),
    ].join('; ') || '–'
  const cells = rows.map((row) => [String(row.line), outcome(row), row.category, row.title, what(row)])
  const header = ['line', 'outcome', 'category', 'title', applied ? 'did' : 'would']
  const widths = header
    .slice(0, 4)
    .map((name, i) => Math.min(40, Math.max(name.length, ...cells.map((c) => c[i].length))))
  const fit = (text: string, width: number) =>
    text.length > width ? `${text.slice(0, width - 1)}…` : text.padEnd(width)
  const render = (cols: string[]) => [...cols.slice(0, 4).map((col, i) => fit(col, widths[i])), cols[4]].join('  ')
  const counts = (['new', 'there', 'change', 'problem'] as const)
    .map((kind) => {
      const count = rows.filter((row) => row.outcome === kind && !row.error).length
      return [count, applied ? (DONE[kind] ?? LABEL[kind]) : LABEL[kind]] as const
    })
    .filter(([count]) => count)
    .map(([count, label]) => `${count} ${label}`)
  const failed = rows.filter((row) => row.error).length
  return [
    render(header),
    ...cells.map(render),
    '',
    [counts.join(', ') || 'Nothing in the batch', failed ? `${failed} failed` : ''].filter(Boolean).join('; ') + '.',
  ].join('\n')
}

// The command line: which commands there are, their flags and help, and the one argv parser.

export type Flags = Record<string, string | true>
export type Parsed = { command: Command; positional: string[]; flags: Flags }

type Spec = {
  summary: string
  usage: string
  /** Flag name → description. A name ending in `=` takes a value. */
  flags: [string, string][]
  examples: string[]
  more?: string
}

const TARGET: [string, string][] = [
  ['library', 'Target the owner’s library instead of scratch. Writes also need --apply, and back it up first.'],
]
const WRITE: [string, string][] = [
  ['apply', 'Make the changes. Without it nothing changes: you see exactly what would.'],
  ...TARGET,
]
const ITEM_FIELDS: [string, string][] = [
  ['status=', 'queued | active | paused | completed | dropped'],
  ['rating=', 'Your rating, a whole number 0–10'],
  ['started=', 'Log a start on a past date: YYYY-MM-DD, YYYY-MM or YYYY'],
  ['finished=', 'Log a finish on a past date: YYYY-MM-DD, YYYY-MM or YYYY'],
]
const DATES =
  'A date is as precise as you know it: 2019-05-04, 2019-05 or 2019. A month or year date counts in that period’s\n' +
  'totals in Activity but puts no dot on a day.'

const COMMANDS = {
  help: {
    summary: 'List the commands, or explain one (saga help <command>)',
    usage: 'saga help [command]',
    flags: [],
    examples: ['saga help', 'saga help apply'],
  },
  find: {
    summary: 'Search your library by title',
    usage: 'saga find <query> [--category <category>] [--json]',
    flags: [
      ['category=', 'Only this category: anime | movies | series | books | games'],
      ['json', 'Print JSON (one array) instead of a table'],
      ...TARGET,
    ],
    examples: ['saga find hades', 'saga find "modern warfare" --category games --json'],
    more: 'Shows each item’s id; `set` and `link` take that id (or the exact title).',
  },
  lookup: {
    summary: 'Search a category’s providers and show their ids',
    usage: 'saga lookup <category> <query> [--json]',
    flags: [['json', 'Print JSON (one array) instead of a table'], ...TARGET],
    examples: ['saga lookup games "elden ring"', 'saga lookup movies "the thing" --json'],
    more:
      'Each result has an id like steam:1245620 or wikidata:Q64826862. `add`, `link` and batch files take that id.\n' +
      'Pick the result you mean yourself: the first hit is often another edition, a remaster or a namesake.\n' +
      'Providers: movies cinemeta, series tvmaze, anime kitsu, books openlibrary, games wikidata or steam.',
  },
  add: {
    summary: 'Add one item by provider id, or by hand with --manual',
    usage: 'saga add <category> (<provider:id> | --manual) --title <title> [fields] [--apply] [--library]',
    flags: [
      ['title=', 'The title to show (required; providers fill cover, year and genres)'],
      ['manual', 'No provider: add it by hand'],
      ...ITEM_FIELDS,
      ['note=', 'Your note (only set when the item has none)'],
      ...WRITE,
    ],
    examples: [
      'saga add games steam:1145360 --title Hades --status completed --started 2020-09 --finished 2020-10-04',
      'saga add books --manual --title "A Book Without Data" --status queued --apply',
    ],
    more:
      'Never adds a guess: give the id from `saga lookup`, or --manual. An item already in the library (same id) is\n' +
      'reported, and only what differs changes. An item with the same title but no such id is a problem: link it.\n' +
      DATES,
  },
  set: {
    summary: 'Change an item’s status or rating, or log a start or finish on a past date',
    usage: 'saga set <id | exact title> [--category <category>] [fields] [--apply] [--library]',
    flags: [['category=', 'Narrow a title to one category'], ...ITEM_FIELDS, ...WRITE],
    examples: ['saga set "Elden Ring" --finished 2024-03 --rating 9', 'saga set k57abc… --status dropped --apply'],
    more:
      'A start on a queued item makes it Active as of that date; a finish makes it Completed and counts one more\n' +
      'time through (a date already logged is left alone). Wrong date? Remove it in the item’s History in the app.\n' +
      DATES,
  },
  link: {
    summary: 'Attach a provider source to an item (fills its empty details)',
    usage: 'saga link <id | exact title> <provider:id> [--replace <fields>] [--apply] [--library]',
    flags: [
      ['category=', 'Narrow a title to one category'],
      [
        'replace=',
        'Comma-separated fields to overwrite too: year, description, genres, cover, or a detail (the title stays yours)',
      ],
      ...WRITE,
    ],
    examples: ['saga link "Hades" steam:1145360', 'saga link Hades wikidata:Q55241586 --replace cover --apply'],
    more: 'Fills only empty fields unless --replace names them. Your note, status, rating and History stay.',
  },
  apply: {
    summary: 'Run a batch file of items (JSONL), as a dry run unless --apply',
    usage: 'saga apply <file.jsonl> [--apply] [--library] [--json]',
    flags: [['json', 'Print the plan or the result as JSON'], ...WRITE],
    examples: ['saga apply games.jsonl', 'saga apply games.jsonl --apply'],
    more: `One JSON object per line. Blank lines and lines starting with # are skipped.

  {"category":"games","title":"Hades","source":"steam:1145360","status":"completed","rating":9,"started":"2020-09","finished":"2020-10-04"}
  {"category":"games","title":"Some Jam Game","manual":true,"status":"dropped","started":"2021"}

Fields: category and title (required); source "provider:id" from \`saga lookup\`, or "manual": true (one of the
two); status; rating (0–10); started and finished (YYYY-MM-DD, YYYY-MM or YYYY); note (only set when the item has
none). Unknown fields are a problem, so a typo never passes silently.

Why JSONL: one line is one item, so an agent can write, append, sort and diff it line by line, problems point at a
line number, and JSON has no YAML surprises (2019 staying a number, "no" turning into false).

The dry run lists every line as new, already there, will change, or problem, with exactly what would happen.
--apply does the same, line by line, and skips problems. Running a batch again adds nothing twice: items match
by provider id (manual ones by exact title), and dates, rating and status already there are left alone.

Status follows the dates: a start makes a queued item Active, a finish makes it Completed. Without a finished
date, "status": "completed" counts a finish today; give at least the year to keep today’s Activity clean.

From a dates file (e.g. ~/Games/Archive/dates.tsv: folder, first and last screenshot day): an agent turns each
row into a line, finding the id with \`saga lookup games "<folder name>"\` and picking the right result by hand,
with started = first day, finished = last day (or leave finished out and set status active / dropped). Dry-run
it, show it to the owner, then --apply.

Exit codes: 0 fine, 1 problems in the batch (the rest still applies), 2 usage or connection errors.`,
  },
} satisfies Record<string, Spec>

export type Command = keyof typeof COMMANDS

/** Own keys only: `saga constructor` is an unknown command, not an object's property. */
const isCommand = (name: string): name is Command => Object.prototype.hasOwnProperty.call(COMMANDS, name)

function assertCommand(name: string): asserts name is Command {
  if (!isCommand(name)) throw new UsageError(`Unknown command “${name}”. Run \`saga help\` for the list.`)
}

const BOOLEAN = new Set(['apply', 'library', 'json', 'manual', 'help'])

export class UsageError extends Error {}

/** Splits argv (after `saga`) into a command, its positional arguments and its flags. `--flag value` and
 * `--flag=value` both work; flags not listed for the command are refused, so a typo never passes silently. */
export function parseArgs(argv: string[]): Parsed {
  const [first, ...rest] = argv
  const command = first === undefined || first === '--help' || first === '-h' ? 'help' : first
  assertCommand(command)
  const spec: Spec = COMMANDS[command]
  const allowed = new Set(['help', ...spec.flags.map(([name]) => name.replace(/=$/, ''))])
  const positional: string[] = []
  const flags: Flags = {}
  const tokens = first === undefined || command !== first ? [] : rest
  const queue = [...tokens]
  for (let token = queue.shift(); token !== undefined; token = queue.shift()) {
    if (token === '-h') {
      flags.help = true
      continue
    }
    if (!token.startsWith('--')) {
      positional.push(token)
      continue
    }
    const [name = '', inline] = token.slice(2).split(/=(.*)/s, 2)
    if (!allowed.has(name))
      throw new UsageError(`Unknown flag --${name} for ${command}. See \`saga ${command} --help\`.`)
    if (BOOLEAN.has(name)) {
      if (inline !== undefined) throw new UsageError(`--${name} takes no value.`)
      flags[name] = true
      continue
    }
    const value = inline ?? queue.shift()
    if (value === undefined || (inline === undefined && value.startsWith('--')))
      throw new UsageError(`--${name} needs a value. See \`saga ${command} --help\`.`)
    flags[name] = value
  }
  return { command, positional, flags }
}

/** `saga help`: one line per command. */
export function overview() {
  const width = Math.max(...Object.keys(COMMANDS).map((name) => name.length))
  return [
    'saga: run your Saga library from the terminal. Every write is a dry run unless you add --apply.',
    'Targets scratch (`bun dev`) unless you pass --library.',
    '',
    ...Object.entries(COMMANDS).map(([name, spec]) => `  ${name.padEnd(width)}  ${spec.summary}`),
    '',
    'Run `saga <command> --help` for its flags and an example.',
  ].join('\n')
}

/** `saga <command> --help`: usage, flags, examples and notes. */
export function usage(command: string) {
  assertCommand(command)
  const spec: Spec = COMMANDS[command]
  const flags = spec.flags.map(([name, text]): [string, string] => [
    name.endsWith('=') ? `--${name.slice(0, -1)} <value>` : `--${name}`,
    text,
  ])
  const width = Math.max(0, ...flags.map(([name]) => name.length))
  return [
    `${spec.summary}.`,
    '',
    `Usage: ${spec.usage}`,
    ...(flags.length ? ['', 'Flags:', ...flags.map(([name, text]) => `  ${name.padEnd(width)}  ${text}`)] : []),
    '',
    'Examples:',
    ...spec.examples.map((example) => `  ${example}`),
    ...(spec.more ? ['', spec.more] : []),
  ].join('\n')
}

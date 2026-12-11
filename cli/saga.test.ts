import { beforeEach, describe, expect, test, vi } from 'vitest'
import { api } from '../convex/_generated/api'
import type { Id } from '../convex/_generated/dataModel'
import type { Status } from '../convex/shared/status'
import { backend } from '../convex/test.setup'
import { fakeFetch, fixture } from '../convex/providers/fixtures'
import { parseArgs, UsageError } from './args'
import { parseBatch, type Client } from './batch'
import { resolveTarget, run, type World } from './saga'

const URLS = { scratch: 'http://127.0.0.1:3220', library: 'http://127.0.0.1:3240' }
const TODAY = '2026-12-10'

/** Steam as recorded: Hades (1145360), Stray (1332010, Hades' record renamed) and an app id it doesn't know. */
const hades = (fixture('steam-details.json') as Record<string, { data: Record<string, unknown> }>)['1145360']!
const steam = fakeFetch({
  'appids=1145360': { 1145360: hades },
  'appids=1332010': { 1332010: { ...hades, data: { ...hades.data, steam_appid: 1332010, name: 'Stray' } } },
  'appids=404': { 404: { success: false } },
})
// Before any Convex module loads, so the providers are built on it: no network in tests.
vi.stubGlobal('fetch', steam.fetcher)

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-10T12:00:00Z'))
  return () => vi.useRealTimers()
})

/** A library in memory and a world around it that records what the CLI printed, read and backed up. */
async function world(files: Record<string, string> = {}) {
  const t = backend()
  await t.mutation(api.settings.captureTimeZone, { timeZone: 'Europe/Amsterdam' })
  const printed: string[] = []
  const stdout: string[] = []
  const connected: string[] = []
  const backups = { count: 0 }
  const w: World = {
    out: (text) => {
      printed.push(text)
      stdout.push(text)
    },
    note: (text) => printed.push(text),
    connect: async (target) => {
      connected.push(target.name)
      return { query: t.query, mutation: t.mutation, action: t.action } as unknown as Client
    },
    backup: () => {
      backups.count += 1
    },
    readFile: (path) => {
      const content = files[path]
      if (content === undefined) throw new Error('missing')
      return content
    },
    urls: URLS,
  }
  const saga = async (...argv: string[]) => {
    printed.length = stdout.length = 0
    const code = await run(argv, w)
    return { code, output: printed.join('\n'), stdout: stdout.join('\n') }
  }
  const games = async () =>
    (await t.query(api.library.search, { text: '', categories: ['games'] })).map((item) => item.title).sort()
  return { t, saga, connected, backups, games }
}

describe('arguments', () => {
  test('flags take a value after a space or an equals sign, and booleans none', () => {
    expect(parseArgs(['add', 'games', 'steam:1', '--title', 'Hades', '--rating=9', '--apply'])).toEqual({
      command: 'add',
      positional: ['games', 'steam:1'],
      flags: { title: 'Hades', rating: '9', apply: true },
    })
  })

  test.each([
    [['frobnicate'], 'Unknown command'],
    [['add', 'games', '--finshed', '2020'], 'Unknown flag --finshed'],
    [['add', 'games', '--title'], '--title needs a value'],
    [['add', 'games', '--title', '--apply'], '--title needs a value'],
    [['set', 'x', '--apply=yes'], '--apply takes no value'],
    [['find', 'x', '--status', 'queued'], 'Unknown flag --status'],
  ])('%j is refused with what to do', (argv, message) => {
    expect(() => parseArgs(argv)).toThrow(UsageError)
    expect(() => parseArgs(argv)).toThrow(message)
  })

  test('a name every object has is still an unknown command', async () => {
    for (const argv of [['constructor'], ['help', 'toString']]) {
      const { saga } = await world()
      const { code, output } = await saga(...argv)
      expect(code).toBe(2)
      expect(output).toContain('Unknown command')
    }
  })

  test('no arguments, --help and help <command> all help', async () => {
    const { saga } = await world()
    expect((await saga()).output).toContain('Run `saga <command> --help`')
    expect((await saga('apply', '--help')).output).toContain('Why JSONL')
    expect((await saga('help', 'set')).output).toContain('Usage: saga set')
  })
})

describe('target', () => {
  test('scratch unless --library, and scratch is never the library’s address', () => {
    expect(resolveTarget({}, URLS).name).toBe('scratch')
    expect(resolveTarget({ library: true }, URLS)).toEqual({ name: 'library', url: URLS.library })
    expect(() => resolveTarget({}, { ...URLS, scratch: 'http://127.0.0.1:3240' })).toThrow('points at the owner’s')
  })

  test('every command says which library it talks to', async () => {
    const { saga } = await world()
    expect((await saga('find', 'hades')).output).toMatch(/^Target: scratch \(http:\/\/127.0.0.1:3220\)/)
    expect((await saga('find', 'hades', '--library')).output).toMatch(/^Target: THE OWNER’S LIBRARY/)
  })

  test('the owner’s library is backed up before an apply, and not for a dry run or on scratch', async () => {
    const { saga, backups, games } = await world()
    const add = ['add', 'games', '--manual', '--title', 'Celeste', '--status', 'completed', '--finished', '2018']
    await saga(...add, '--library')
    expect(backups.count).toBe(0)
    await saga(...add, '--apply')
    expect(backups.count).toBe(0)
    await saga('set', 'Celeste', '--rating', '9', '--apply', '--library')
    expect(backups.count).toBe(1)
    expect(await games()).toEqual(['Celeste'])
  })
})

describe('writes', () => {
  test('a write is a dry run that changes nothing until --apply', async () => {
    const { saga, games } = await world()
    const add = ['add', 'games', '--manual', '--title', 'Celeste', '--started', '2018-01', '--finished', '2018-02-14']
    const dry = await saga(...add)
    expect(dry.code).toBe(0)
    expect(dry.output).toContain('add as queued; log started 2018-01; log finished 2018-02-14')
    expect(dry.output).toContain('Dry run: nothing changed')
    expect(await games()).toEqual([])
    expect((await saga(...add, '--apply')).output).toContain('done')
    expect(await games()).toEqual(['Celeste'])
  })

  test('add never guesses: it needs a provider id or --manual', async () => {
    const { saga } = await world()
    const result = await saga('add', 'games', '--title', 'Hades')
    expect(result.code).toBe(2)
    expect(result.output).toContain('needs a provider id from `saga lookup games …`, or --manual')
  })

  test('set logs a past date and a rating on an item named by its title', async () => {
    const { t, saga } = await world()
    const { id } = await t.mutation(api.items.create, { category: 'games', title: 'Hades' })
    expect((await saga('set', 'hades', '--finished', '2020-10', '--rating', '9', '--apply')).code).toBe(0)
    expect(await t.query(api.items.get, { id })).toMatchObject({ status: 'completed', completions: 1, rating: 9 })
    expect((await saga('set', 'Hades', '--finished', '2020-10-04')).output).toContain('Nothing to change')
  })

  test('a date in the future is refused before anything is sent', async () => {
    const { saga, games } = await world()
    const result = await saga('add', 'games', '--manual', '--title', 'Soon', '--finished', '2027', '--apply')
    expect(result.output).toContain('finished: That date is in the future')
    expect(await games()).toEqual([])
  })
})

const BATCH = [
  '# Played games',
  '{"category":"games","title":"Hades","source":"steam:1145360","status":"completed","rating":9,"started":"2020-09","finished":"2020-10-04"}',
  '{"category":"games","title":"Stray","source":"steam:1332010","status":"dropped","started":"2022-07-20"}',
  '{"category":"games","title":"Jam Game","manual":true,"status":"active","started":"2021"}',
  '',
  '{"category":"games","title":"Hades again","source":"steam:1145360"}',
  '{"category":"games","title":"Typo","manual":true,"finshed":"2020"}',
].join('\n')

describe('batches', () => {
  test('reading a batch: comments and blanks skipped, typos and repeats are problems on their line', () => {
    const { entries, problems } = parseBatch(BATCH, TODAY)
    expect(entries.map((entry) => entry.line)).toEqual([2, 3, 4])
    expect(entries[0]).toMatchObject({ source: { provider: 'steam', id: '1145360' }, started: '2020-09' })
    expect(problems.map((row) => [row.line, row.problem])).toEqual([
      [6, 'Same item as line 2'],
      [7, 'Unknown field “finshed”'],
    ])
  })

  test.each([
    ['{"category":"food","title":"x","manual":true}', 'category must be one of'],
    ['{"category":"games","title":"x"}', 'Give a source'],
    ['{"category":"games","title":"x","source":"tvmaze:1"}', 'games come from wikidata or steam'],
    ['{"category":"games","title":"x","manual":true,"rating":11}', 'rating is a whole number'],
    ['{"category":"games","title":"x","manual":true,"started":"2020-13"}', 'started: Month must be 01–12'],
    ['{"category":"games","title":"x","manual":true,"started":"2021","finished":"2020"}', 'finished is before started'],
    ['not json', 'JSON'],
  ])('%s is a problem', (line, message) => {
    expect(parseBatch(line, TODAY).problems[0]?.problem).toContain(message)
  })

  test('a dry run, then apply, then the same batch again adds nothing twice', async () => {
    const { t, saga, games } = await world({ 'games.jsonl': BATCH })
    const dry = await saga('apply', 'games.jsonl')
    expect(dry.code).toBe(1) // two problem lines
    expect(dry.output).toMatch(/2 +new +games +Hades .*log finished 2020-10-04; rating → 9/)
    expect(dry.output).toMatch(/3 +new +games +Stray .*log started 2022-07-20; status → dropped/)
    expect(dry.output).toContain('3 new, 2 problem.')
    expect(await games()).toEqual([])

    await saga('apply', 'games.jsonl', '--apply')
    expect(await games()).toEqual(['Hades', 'Jam Game', 'Stray'])
    const [hades] = await t.query(api.items.bySource, {
      category: 'games',
      sources: [{ provider: 'steam', id: '1145360' }],
    })
    expect(await t.query(api.items.get, { id: hades!.itemId })).toMatchObject({
      status: 'completed',
      completions: 1,
      rating: 9,
    })

    const again = await saga('apply', 'games.jsonl', '--apply')
    expect(again.output).toContain('3 already there, 2 problem.')
    expect(await games()).toEqual(['Hades', 'Jam Game', 'Stray'])
    expect(await t.query(api.items.get, { id: hades!.itemId })).toMatchObject({ completions: 1 })
  })

  test('a provider id the provider doesn’t have is a problem before anything is added', async () => {
    const { saga, games } = await world()
    const result = await saga('add', 'games', 'steam:404', '--title', 'Ghost', '--apply')
    expect(result.output).toContain('steam has no 404')
    expect(await games()).toEqual([])
  })

  test('an item already there by title without the batch’s id is a problem, not a duplicate', async () => {
    const { t, saga, games } = await world({
      'one.jsonl': '{"category":"games","title":"Hades","source":"steam:1145360","status":"completed"}',
    })
    await t.mutation(api.items.create, { category: 'games', title: 'Hades', source: { provider: 'rawg', id: '1' } })
    const result = await saga('apply', 'one.jsonl', '--apply')
    expect(result.output).toContain('Link it first: saga link')
    expect(await games()).toEqual(['Hades'])
  })

  test('a changed line updates only what differs', async () => {
    const { t, saga } = await world({
      'one.jsonl':
        '{"category":"games","title":"Jam Game","manual":true,"status":"completed","rating":7,"finished":"2021"}',
    })
    const { id } = await t.mutation(api.items.create, { category: 'games', title: 'Jam Game', status: 'active' })
    const dry = await saga('apply', 'one.jsonl')
    expect(dry.output).toMatch(/will change +games +Jam Game +log finished 2021; rating → 7/)
    // Set Active today, after that finish: the app keeps it Active rather than count a second finish.
    expect(dry.output).toContain('stays active: its status was set after 2021')
    await saga('apply', 'one.jsonl', '--apply')
    expect(await t.query(api.items.get, { id })).toMatchObject({ status: 'active', rating: 7, completions: 1 })
    expect((await saga('apply', 'one.jsonl')).output).toContain('1 already there.')
  })
})

/** Epoch ms of a wall-clock time in Amsterdam ('2019-05-04T18:00'), whatever the season. */
const amsterdam = (wall: string) => {
  const guess = Date.parse(`${wall}:00Z`)
  const shown = new Date(guess).toLocaleString('sv-SE', { timeZone: 'Europe/Amsterdam' }).replace(' ', 'T')
  return guess - (Date.parse(`${shown}Z`) - guess)
}

describe('a dry run predicts exactly what --apply does', () => {
  type Setup = (t: Awaited<ReturnType<typeof world>>['t'], id: Id<'items'>) => Promise<void>
  /** The item's status, picked in the app at a wall-clock moment in the library's time zone. */
  const statusAt = (wall: string, value: Status) => ({
    wall,
    setup: (async (t, id) => {
      await t.mutation(api.items.update, { id, change: { field: 'status', value } })
    }) as Setup,
  })
  const queued = { wall: '2026-12-10T13:00', setup: (async () => {}) as Setup }
  /** A completed item whose finishes were imported as a count, with no dates. */
  const undated = {
    wall: '2026-12-10T13:00',
    setup: (async (t, id) => {
      await t.mutation(api.items.update, { id, change: { field: 'status', value: 'completed' } })
      await t.mutation(api.progress.setCompletions, { id, count: 3 })
      await t.run(async (ctx) => {
        for (const event of await ctx.db.query('events').collect())
          if (event.change.type === 'completed') await ctx.db.delete('events', event._id)
      })
    }) as Setup,
  }

  type Fields = { started?: string; finished?: string; status?: Status }
  test.each<[string, { wall: string; setup: Setup }, Fields]>([
    ['queued, then a start', queued, { started: '2019-05-04', status: 'active' }],
    ['queued, then a finish', queued, { finished: '2019-05-04' }],
    ['queued, then a start and a finish', queued, { started: '2019-04', finished: '2019-05-04' }],
    ['status set the morning of the finish', statusAt('2019-05-04T08:00', 'active'), { finished: '2019-05-04' }],
    ['status set the evening of the finish', statusAt('2019-05-04T18:00', 'active'), { finished: '2019-05-04' }],
    ['status set after the finish', statusAt('2019-06-01T09:00', 'paused'), { finished: '2019-05-04' }],
    ['month finish, status set mid-month', statusAt('2019-05-10T09:00', 'active'), { finished: '2019-05' }],
    ['month finish, status set its first evening', statusAt('2019-05-01T18:00', 'active'), { finished: '2019-05' }],
    ['year finish, status set the year before', statusAt('2018-12-31T20:00', 'active'), { finished: '2019' }],
    ['year finish, status set its first evening', statusAt('2019-01-01T18:00', 'dropped'), { finished: '2019' }],
    ['a later start on a finished item', statusAt('2019-05-04T09:00', 'completed'), { started: '2020-02' }],
    ['undated finishes, then a dated one', undated, { finished: '2011' }],
  ])('%s', async (_name, { wall, setup }, fields) => {
    // The library's clock only moves forward, so its history is written before today's dry run.
    vi.setSystemTime(amsterdam(wall))
    // As an agent writes it: a finish says the item is completed.
    const line = { category: 'games', title: 'Hades', manual: true, status: 'completed', ...fields }
    const { t, saga } = await world({ 'one.jsonl': JSON.stringify(line) })
    const { id } = await t.mutation(api.items.create, { category: 'games', title: 'Hades' })
    await setup(t, id)
    vi.setSystemTime(new Date('2026-12-10T12:00:00Z'))
    const [row] = JSON.parse((await saga('apply', 'one.jsonl', '--json')).stdout).rows
    await saga('apply', 'one.jsonl', '--apply')
    const item = await t.query(api.items.get, { id })
    expect(row.after).toEqual({ status: item?.status, count: item?.completions })
  })

  test('a new item with dates', async () => {
    const line = {
      category: 'games',
      title: 'Celeste',
      manual: true,
      status: 'dropped',
      started: '2018',
      finished: '2018-02-14',
    }
    const { t, saga } = await world({ 'one.jsonl': JSON.stringify(line) })
    const [row] = JSON.parse((await saga('apply', 'one.jsonl', '--json')).stdout).rows
    await saga('apply', 'one.jsonl', '--apply')
    const [found] = await t.query(api.library.search, { text: 'Celeste', categories: ['games'] })
    const item = await t.query(api.items.get, { id: found!.id })
    expect(row.after).toEqual({ status: item?.status, count: item?.completions })
  })
})

describe('a link dry run lists exactly what --apply changes', () => {
  test.each([[[] as string[]], [['year', 'description']]])('replacing %j', async (replace) => {
    const { t, saga } = await world()
    const { id } = await t.mutation(api.items.create, { category: 'games', title: 'Hades', year: 2018 })
    await t.mutation(api.items.editDetails, {
      id,
      title: 'Hades',
      year: 2018,
      description: 'My own words.',
      genres: [],
      details: { category: 'games' },
    })
    const before = (await t.query(api.items.get, { id }))!
    const args = ['link', 'Hades', 'steam:1145360', ...(replace.length ? ['--replace', replace.join(',')] : [])]
    const dry = (await saga(...args)).output
    const listed = (name: string) =>
      new RegExp(`${name}:\\s+(.*)`)
        .exec(dry)![1]!
        .split(', ')
        .filter((field) => field !== '–')
    expect((await saga(...args, '--apply')).code).toBe(0)
    const after = (await t.query(api.items.get, { id }))!
    const value = (item: typeof before, field: string) =>
      field === 'cover'
        ? item.coverUrl
        : field in item
          ? item[field as keyof typeof item]
          : (item.details as Record<string, unknown>)[field]
    const changed = ['cover', 'title', 'year', 'description', 'genres', 'platform'].filter(
      (field) => JSON.stringify(value(before, field)) !== JSON.stringify(value(after, field)),
    )
    expect(changed.sort()).toEqual([...listed('fills'), ...listed('replaces')].sort())
    expect(listed('keeps').some((field) => changed.includes(field))).toBe(false)
    expect(listed('replaces')).toEqual(replace)
  })
})

describe('a provider:id keeps the source page', () => {
  const page = { provider: 'steam', id: '1145360', url: 'https://store.steampowered.com/app/1145360/' }

  test('link stores the provider’s page, as linking in the app does', async () => {
    const { t, saga } = await world()
    const { id } = await t.mutation(api.items.create, { category: 'games', title: 'Hades' })
    expect((await saga('link', 'Hades', 'steam:1145360', '--apply')).code).toBe(0)
    expect((await t.query(api.items.get, { id }))?.source).toEqual(page)
  })

  test('add stores it once the details are filled', async () => {
    const { t, saga } = await world()
    const added = await saga('add', 'games', 'steam:1145360', '--title', 'Hades', '--apply')
    expect(added.code, added.output).toBe(0)
    await t.finishAllScheduledFunctions(vi.runAllTimers)
    const [found] = await t.query(api.library.search, { text: 'Hades', categories: ['games'] })
    expect((await t.query(api.items.get, { id: found!.id }))?.source).toEqual(page)
  })
})

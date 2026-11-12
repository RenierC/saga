import { closeSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { randomBytes } from 'node:crypto'
import { DEMO_LIBRARY, demoIdempotencyKey } from './demoLibrary'

export type LibraryId = 'demo' | 'personal'
export function resolveLibrary(value: string): LibraryId {
  if (value === 'demo' || value === 'personal') return value
  throw new Error('Unknown library')
}

/** Validate only trusted, server-selected fixed database paths before use/removal. */
export function assertFixedDatabaseSafe(databasePath: string, root: string, basename: string): void {
  const realRoot = realpathSync(root)
  const expected = resolve(realRoot, basename)
  if (resolve(databasePath) !== expected || dirname(resolve(databasePath)) !== realRoot) throw new Error('Unsafe database path')
  try {
    const stat = lstatSync(expected)
    if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || realpathSync(expected) !== expected) throw new Error('Unsafe database file')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
}

const loopbackHost = /^(localhost|127\.0\.0\.1)(:\d+)?$/i
function rejectUnsafeBrowserMutation(request: Request, browserOrigins: ReadonlySet<string>): Response | undefined {
  const host = request.headers.get('host') ?? ''
  if (!loopbackHost.test(host)) return new Response('Forbidden host', { status: 403 })
  const origin = request.headers.get('origin')
  if (origin && !browserOrigins.has(origin)) return new Response('Forbidden origin', { status: 403 })
  if (request.headers.get('sec-fetch-site') === 'cross-site' && !['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return new Response('Cross-site mutation denied', { status: 403 })
  if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
    const type = (request.headers.get('content-type') ?? '').toLowerCase()
    if (type.startsWith('application/x-www-form-urlencoded') || type.startsWith('multipart/form-data') || type.startsWith('text/plain')) return new Response('Unsupported mutation content type', { status: 415 })
  }
}

export async function stopOwnedProcess(process: ReturnType<typeof Bun.spawn>, graceMs = 3000) {
  const exited = process.exited.then(() => true)
  if (await Promise.race([exited, Bun.sleep(0).then(() => false)])) return
  process.kill('SIGTERM')
  if (!await Promise.race([exited, Bun.sleep(graceMs).then(() => false)])) {
    process.kill('SIGKILL')
    await process.exited
  }
}

type Child = { port: number; process: ReturnType<typeof Bun.spawn>; exited: boolean; capability: string }

function writeBootstrapMarker(root: string, state: 'initializing' | 'complete') {
  const path = join(root, 'demo-bootstrap.json')
  try {
    const stat = lstatSync(path)
    if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || realpathSync(path) !== path) throw new Error('Unsafe demo bootstrap marker')
  } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error }
  const temporary = join(root, 'demo-bootstrap.json.tmp')
  try {
    const stat = lstatSync(temporary)
    if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || realpathSync(temporary) !== temporary) throw new Error('Unsafe demo bootstrap temporary file')
    unlinkSync(temporary)
  } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error }
  const fd = openSync(temporary, 'wx', 0o600)
  try { writeFileSync(fd, JSON.stringify({ version: 1, state })); fsyncSync(fd) } finally { closeSync(fd) }
  renameSync(temporary, path)
}

function readBootstrapMarker(root: string): 'initializing' | 'complete' | null {
  const path = join(root, 'demo-bootstrap.json')
  let raw: string
  try {
    const stat = lstatSync(path)
    if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || realpathSync(path) !== path) throw new Error('Unsafe demo bootstrap marker')
    raw = readFileSync(path, 'utf8')
  } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null; throw error }
  let value: unknown
  try { value = JSON.parse(raw) } catch { throw new Error('Invalid demo bootstrap marker') }
  if (!value || typeof value !== 'object' || Object.keys(value).sort().join(',') !== 'state,version' || (value as { version?: unknown }).version !== 1 || !['initializing', 'complete'].includes(String((value as { state?: unknown }).state))) throw new Error('Invalid demo bootstrap marker')
  return (value as { state: 'initializing' | 'complete' }).state
}

async function apiJson(base: string, path: string, capability: string, init?: RequestInit, assertLive?: () => void): Promise<any> {
  assertLive?.()
  const headers = new Headers(init?.headers)
  headers.set('x-saga-runtime-capability', capability)
  const response = await fetch(`${base}${path}`, { ...init, headers })
  if (!response.ok) throw new Error(`Demo bootstrap API ${path} returned ${response.status}`)
  return response.json()
}

async function seedDemo(base: string, root: string, capability: string, assertLive: () => void, force = false, afterEntry?: (index: number) => void) {
  const marker = readBootstrapMarker(root)
  const existing = await apiJson(base, '/api/items', capability, undefined, assertLive) as { items: unknown[] }
  if (!force && marker === 'complete') return
  if (!force && marker === null && existing.items.length > 0) {
    writeBootstrapMarker(root, 'complete')
    return
  }
  writeBootstrapMarker(root, 'initializing')
  for (const [entryIndex, entry] of DEMO_LIBRARY.entries()) {
    const created = await apiJson(base, '/api/items', capability, {
      method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': demoIdempotencyKey(entry.key) },
      body: JSON.stringify({ category: entry.category, title: entry.title, status: entry.status, rating: entry.rating, tags: entry.tags, notes: entry.notes, coverImage: entry.cover, year: entry.year }),
    }, assertLive) as { item: { id: string } }
    const id = created.item.id
    const item = await apiJson(base, `/api/items/${encodeURIComponent(id)}`, capability, undefined, assertLive) as { details: Record<string, unknown> }
    const detailsPath = { movies: 'movie-details', books: 'book-details', series: 'series-details', anime: 'anime-details', games: 'game-details' }[entry.category]
    const { playtime, playedOn, ...metadata } = entry.category === 'games' ? entry.details : { ...entry.details, playtime: undefined, playedOn: undefined }
    if (!Object.entries(metadata).every(([key, value]) => JSON.stringify(item.details?.[key]) === JSON.stringify(value))) {
      await apiJson(base, `/api/items/${encodeURIComponent(id)}/${detailsPath}`, capability, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(metadata) }, assertLive)
    }
    if (entry.category === 'games' && (playtime !== undefined || playedOn !== undefined)) {
      const latest = await apiJson(base, `/api/items/${encodeURIComponent(id)}`, capability, undefined, assertLive) as { details: Record<string, unknown> }
      const tracking = { ...(playtime !== undefined ? { playtime } : {}), ...(playedOn !== undefined ? { playedOn } : {}) }
      if (!Object.entries(tracking).every(([key, value]) => latest.details?.[key] === value)) {
        await apiJson(base, `/api/items/${encodeURIComponent(id)}/game-tracking`, capability, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(tracking) }, assertLive)
      }
    }
    if (entry.progress) {
      const latest = await apiJson(base, `/api/items/${encodeURIComponent(id)}`, capability, undefined, assertLive) as { details: Record<string, unknown> }
      if (!Object.entries(entry.progress.expected).every(([key, value]) => latest.details?.[key] === value)) {
        await apiJson(base, `/api/items/${encodeURIComponent(id)}/${entry.progress.route}`, capability, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(entry.progress.body) }, assertLive)
      }
    }
    afterEntry?.(entryIndex + 1)
  }
  const final = await apiJson(base, '/api/items', capability, undefined, assertLive) as { items: { category: string }[] }
  if (final.items.length !== DEMO_LIBRARY.length || new Set(final.items.map(item => item.category)).size !== 5) throw new Error('Demo bootstrap verification failed')
  writeBootstrapMarker(root, 'complete')
}

// Deterministic failure injection exists only as an explicit runGateway test option; never sourced from env or browser input.
export async function runGateway(options: { host: string; port: number; demoPort: number; personalPort: number; dataRoot: string; webOrigins: readonly string[]; apiEntry?: string; bootstrapFaultAfterForTest?: number }) {
  for (const origin of options.webOrigins) {
    const parsed = new URL(origin)
    if (parsed.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(parsed.hostname) || parsed.origin !== origin) throw new Error('Web origins must be explicit loopback HTTP origins')
  }
  const requestedPorts = [options.port, options.demoPort, options.personalPort]
  if (new Set(requestedPorts).size !== requestedPorts.length) throw new Error('Gateway and API ports must be distinct')
  for (const port of requestedPorts) {
    let probe: ReturnType<typeof Bun.serve> | undefined
    try { probe = Bun.serve({ hostname: '127.0.0.1', port, fetch: () => new Response('probe') }) }
    catch { throw new Error(`Port ${port} is occupied; refusing to take ownership`) }
    finally { probe?.stop(true) }
  }
  const root = resolve(options.dataRoot)
  mkdirSync(root, { recursive: true })
  if (lstatSync(root).isSymbolicLink() || !lstatSync(root).isDirectory()) throw new Error('Unsafe data root')
  const realRoot = realpathSync(root)
  const children = new Map<LibraryId, Child>()
  const capabilities = new Map<LibraryId, string>()
  const browserOrigins = new Set(options.webOrigins)
  const dbPaths: Record<LibraryId, string> = { demo: join(realRoot, 'demo.sqlite'), personal: join(realRoot, 'personal.sqlite') }
  const start = (id: LibraryId) => {
    const port = id === 'demo' ? options.demoPort : options.personalPort
    console.log(`[gateway] starting ${id} API on ${port}`)
    assertFixedDatabaseSafe(dbPaths[id], realRoot, `${id}.sqlite`)
    const capability = randomBytes(32).toString('hex')
    const proc = Bun.spawn(['bun', options.apiEntry ?? 'src/api/index.ts'], { cwd: process.cwd(), env: { PATH: Bun.env.PATH ?? '', HOME: Bun.env.HOME ?? '', TMPDIR: Bun.env.TMPDIR ?? '/tmp', TERM: Bun.env.TERM ?? 'xterm', SAGA_DB_PATH: dbPaths[id], SAGA_API_PORT: String(port), SAGA_LIBRARY_MODE: id, SAGA_WEB_ORIGINS: options.webOrigins.join(','), SAGA_RUNTIME_CHILD_CAPABILITY: capability }, stdout: 'inherit', stderr: 'inherit' })
    const child = { port, process: proc, exited: false, capability }
    children.set(id, child)
    capabilities.set(id, capability)
    void proc.exited.then(() => { child.exited = true })
    return proc
  }
  async function stopChildren() {
    const owned = [...children.values()]
    await Promise.all(owned.map(({ process }) => stopOwnedProcess(process)))
    children.clear()
  }
  const waitReady = async (child: Child) => {
    const until = Date.now() + 10000
    while (Date.now() < until) {
      if (child.process.exitCode !== null) throw new Error('API child exited during startup')
      try { if ((await fetch(`http://127.0.0.1:${child.port}/api/health`, { headers: { 'x-saga-runtime-capability': child.capability } })).ok) return } catch {}
      await Bun.sleep(100)
    }
    throw new Error('API child startup timed out')
  }
  try {
    for (const id of ['demo', 'personal'] as const) start(id)
    await Promise.all([...children.values()].map(waitReady))
  } catch (error) { await stopChildren(); throw error }
  let demoReady = false
  const assertDemoLive = () => { const child = children.get('demo'); if (!child || child.exited || child.process.exitCode !== null || capabilities.get('demo') !== child.capability) throw new Error('Demo child is unavailable') }
  try { await seedDemo(`http://127.0.0.1:${options.demoPort}`, realRoot, children.get('demo')!.capability, assertDemoLive, false, options.bootstrapFaultAfterForTest === undefined ? undefined : count => { if (count === options.bootstrapFaultAfterForTest) throw new Error('Injected bootstrap interruption after committed entry') }); demoReady = true }
  catch (error) { console.error('[gateway] demo bootstrap failed; demo remains unavailable:', error instanceof Error ? error.message : error) }
  let resetting = false
  let activeWrites = 0

  async function resetDemo() {
    if (resetting) return new Response(JSON.stringify({ error: 'reset_busy' }), { status: 409, headers: { 'content-type': 'application/json' } })
    const wasReady = demoReady
    let destructive = false
    resetting = true
    demoReady = false
    try {
      const drainUntil = Date.now() + 3000
      while (activeWrites > 0 && Date.now() < drainUntil) await Bun.sleep(20)
      if (activeWrites > 0) { demoReady = wasReady; return Response.json({ error: 'reset_busy' }, { status: 409 }) }
      const child = children.get('demo')!
      destructive = true
      demoReady = false
      await stopOwnedProcess(child.process)
      children.delete('demo')
      assertFixedDatabaseSafe(dbPaths.demo, realRoot, 'demo.sqlite')
      for (const suffix of ['', '-wal', '-shm']) {
        const file = dbPaths.demo + suffix
        try {
          const st = lstatSync(file)
          if (!st.isFile() || st.isSymbolicLink() || st.nlink !== 1 || realpathSync(file) !== file) throw new Error('Unsafe demo database sidecar')
          unlinkSync(file)
        } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error }
      }
      start('demo'); await waitReady(children.get('demo')!)
      const assertLive = () => { const live = children.get('demo'); if (!live || live.exited || live.process.exitCode !== null || live.capability !== capabilities.get('demo')) throw new Error('Demo child is unavailable') }
      await seedDemo(`http://127.0.0.1:${options.demoPort}`, realRoot, children.get('demo')!.capability, assertLive, true)
      demoReady = true
      return Response.json({ status: 'reset' }, { status: 200 })
    } catch (error) {
      demoReady = destructive ? false : wasReady
      return Response.json({ error: error instanceof Error ? error.message : 'reset_failed' }, { status: 500 })
    } finally { resetting = false }
  }
  let server: ReturnType<typeof Bun.serve>
  try { server = Bun.serve({ hostname: options.host, port: options.port, async fetch(request) {
    const denied = rejectUnsafeBrowserMutation(request, browserOrigins); if (denied) return denied
    const url = new URL(request.url)
    if (url.pathname === '/api/libraries' && request.method === 'GET') {
      const libraries = (['demo', 'personal'] as const).map(id => ({ id, available: id === 'demo' ? demoReady && !resetting && children.get(id)?.exited === false : children.get(id)?.exited === false }))
      return Response.json({ libraries }, { status: libraries.every(library => library.available) ? 200 : 503 })
    }
    if (url.pathname === '/api/libraries/demo/reset') {
      if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 })
      let body: unknown
      try { body = await request.json() } catch { return new Response('Invalid JSON', { status: 400 }) }
      if (!body || typeof body !== 'object' || (body as { confirm?: unknown }).confirm !== true || Object.keys(body).length !== 1) return new Response('Confirmation required', { status: 400 })
      return resetDemo()
    }
    const match = url.pathname.match(/^\/api\/libraries\/([^/]+)(\/.*)?$/)
    if (!match) return new Response('Not found', { status: 404 })
    let id: LibraryId
    try { id = resolveLibrary(match[1]!) } catch { return new Response('Unknown library', { status: 404 }) }
    if (id === 'demo' && (!demoReady || resetting) && request.method !== 'GET' && request.method !== 'HEAD') return new Response('Demo unavailable', { status: resetting ? 409 : 503 })
    if (id === 'demo' && !demoReady && ['GET', 'HEAD'].includes(request.method)) return new Response('Demo unavailable', { status: 503 })
    const child = children.get(id)
    if (!child || child.exited) return new Response('Library unavailable', { status: 503 })
    const target = new URL(`http://127.0.0.1:${child.port}/api${match[2] ?? ''}`)
    target.search = url.search
    const headers = new Headers(request.headers); headers.delete('host'); headers.delete('origin'); headers.delete('x-saga-runtime-capability'); headers.set('x-saga-runtime-capability', child.capability)
    const isDemoWrite = id === 'demo' && !['GET', 'HEAD', 'OPTIONS'].includes(request.method)
    if (isDemoWrite) activeWrites++
    try { return await fetch(new Request(target, { method: request.method, headers, body: ['GET','HEAD'].includes(request.method) ? undefined : request.body, redirect: 'manual' })) }
    catch { return new Response('Library unavailable', { status: 503 }) }
    finally { if (isDemoWrite) activeWrites-- }
  } }) } catch (error) { await stopChildren(); throw error }
  return { server, stop: async () => { server.stop(true); await stopChildren() }, terminateLibraryForTest: async (id: LibraryId) => { const child = children.get(id); if (!child) throw new Error('Library child not found'); child.process.kill('SIGKILL'); await child.process.exited; return child.port } }
}

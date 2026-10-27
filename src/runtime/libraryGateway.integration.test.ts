import { afterEach, expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runGateway } from './libraryGateway'

const runtimes: Awaited<ReturnType<typeof runGateway>>[] = []
const dirs: string[] = []
async function freePort() {
  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response('ok') })
  const port = server.port; server.stop(true); return port
}
async function runtime() {
  const root = mkdtempSync(join(tmpdir(), 'saga-libraries-')); dirs.push(root)
  const ports = await Promise.all([freePort(), freePort(), freePort()])
  const instance = await runGateway({ host: '127.0.0.1', port: ports[0]!, demoPort: ports[1]!, personalPort: ports[2]!, dataRoot: root, webOrigins: ['http://localhost:34391', 'http://127.0.0.1:34391'] })
  runtimes.push(instance)
  return `http://127.0.0.1:${ports[0]}`
}
async function create(base: string, id: string, title: string) {
  return fetch(`${base}/api/libraries/${id}/items`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ category: 'books', title }) })
}
async function items(base: string, id: string) {
  const r = await fetch(`${base}/api/libraries/${id}/items`)
  return (await r.json()).items as { title: string }[]
}
afterEach(async () => { for (const runtime of runtimes.splice(0)) await runtime.stop(); for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }) })

test('occupied port is rejected without taking down the existing listener', async () => {
  const occupied = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response('owner') })
  const others = await Promise.all([freePort(), freePort()])
  const root = mkdtempSync(join(tmpdir(), 'saga-occupied-')); dirs.push(root)
  await expect(runGateway({ host: '127.0.0.1', port: occupied.port!, demoPort: others[0]!, personalPort: others[1]!, dataRoot: root, webOrigins: ['http://127.0.0.1:34391'] })).rejects.toThrow('occupied')
  expect(await (await fetch(`http://127.0.0.1:${occupied.port}`)).text()).toBe('owner')
  occupied.stop(true)
}, 30000)

test('fresh demo bootstrap creates ten categorized examples and leaves personal empty', async () => {
  const base = await runtime()
  const response = await fetch(`${base}/api/libraries/demo/items`)
  const data = await response.json() as { items: { id: string; category: string; notes: string; coverImage: string | null; rating: number | null }[] }
  expect(data.items).toHaveLength(10)
  expect(Object.fromEntries(['anime', 'movies', 'books', 'series', 'games'].map(category => [category, data.items.filter(item => item.category === category).length]))).toEqual({ anime: 2, movies: 2, books: 2, series: 2, games: 2 })
  expect(data.items.every(item => item.notes.trim().length > 0 && item.coverImage?.startsWith('/demo-covers/'))).toBe(true)
  const personal = await fetch(`${base}/api/libraries/personal/items`)
  expect((await personal.json()).items).toEqual([])
  const progressItem = data.items.find(item => item.category === 'anime' && item.rating === 7)!
  const detail = await fetch(`${base}/api/libraries/demo/items/${progressItem.id}`)
  expect(await detail.json()).toMatchObject({ details: { episode: 4, totalEpisodes: 10 } })
}, 30000)

test('local covers stay library-owned across gateway routing and demo reset', async () => {
  const base = await runtime()
  const png = readFileSync(new URL('../api/fixtures/local-cover.png', import.meta.url))
  const createCover = (library: 'demo' | 'personal', title: string) => fetch(`${base}/api/libraries/${library}/items`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ category: 'books', title, localCover: { mimeType: 'image/png', dataBase64: png.toString('base64') } }),
  })
  const personalCreated = await createCover('personal', 'Personal cover')
  const personal = (await personalCreated.json() as { item: { id: string; coverImage: string } }).item
  const demoCreated = await createCover('demo', 'Disposable demo cover')
  const demo = (await demoCreated.json() as { item: { id: string; coverImage: string } }).item
  expect(personalCreated.status).toBe(201)
  expect(demoCreated.status).toBe(201)
  expect(personal.coverImage).toMatch(/^\/api\/libraries\/personal\/items\//)
  expect(demo.coverImage).toMatch(/^\/api\/libraries\/demo\/items\//)
  expect(Buffer.from(await (await fetch(`${base}${personal.coverImage}`)).arrayBuffer())).toEqual(png)
  expect(Buffer.from(await (await fetch(`${base}${demo.coverImage}`)).arrayBuffer())).toEqual(png)
  const crossed = personal.coverImage.replace('/api/libraries/personal/', '/api/libraries/demo/')
  expect((await fetch(`${base}${crossed}`)).status).toBe(404)

  const reset = await fetch(`${base}/api/libraries/demo/reset`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ confirm: true }) })
  expect(reset.status).toBe(200)
  expect((await fetch(`${base}${demo.coverImage}`)).status).toBe(404)
  const personalImage = await fetch(`${base}${personal.coverImage}`)
  expect(personalImage.status).toBe(200)
  expect(Buffer.from(await personalImage.arrayBuffer())).toEqual(png)
  expect((await (await fetch(`${base}/api/libraries/personal/items/${personal.id}`)).json() as { item: { coverImage: string } }).item.coverImage).toBe(personal.coverImage)
}, 30000)

test('ordinary restart preserves demo edits and interrupted bootstrap retries without duplicate rows', async () => {
  const root = mkdtempSync(join(tmpdir(), 'saga-restart-')); dirs.push(root)
  const ports = await Promise.all([freePort(), freePort(), freePort()])
  const options = { host: '127.0.0.1', port: ports[0]!, demoPort: ports[1]!, personalPort: ports[2]!, dataRoot: root, webOrigins: ['http://127.0.0.1:34391'] }
  const first = await runGateway(options); runtimes.push(first)
  const base = `http://127.0.0.1:${ports[0]}`
  const demo = await (await fetch(`${base}/api/libraries/demo/items`)).json() as { items: { id: string; title: string }[] }
  expect(demo.items).toHaveLength(10)
  const chosen = demo.items.find(item => item.title === 'The Glass Orbit')!
  const edited = await fetch(`${base}/api/libraries/demo/items/${chosen.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ notes: 'Edited by demo visitor' }) })
  expect(edited.status).toBe(200)
  await first.stop()
  const restarted = await runGateway(options); runtimes.push(restarted)
  const afterRestart = await (await fetch(`${base}/api/libraries/demo/items/${chosen.id}`)).json() as { item: { notes: string } }
  expect(afterRestart.item.notes).toBe('Edited by demo visitor')
  expect(((await (await fetch(`${base}/api/libraries/demo/items`)).json()) as { items: unknown[] }).items).toHaveLength(10)
  await restarted.stop()
  writeFileSync(join(root, 'demo-bootstrap.json'), JSON.stringify({ version: 1, state: 'initializing' }))
  const retried = await runGateway(options); runtimes.push(retried)
  expect(((await (await fetch(`${base}/api/libraries/demo/items`)).json()) as { items: unknown[] }).items).toHaveLength(10)
}, 30000)

test('bootstrap interrupted after committed entries resumes from marker and idempotency keys', async () => {
  const root = mkdtempSync(join(tmpdir(), 'saga-partial-bootstrap-')); dirs.push(root)
  const ports = await Promise.all([freePort(), freePort(), freePort()])
  const options = { host: '127.0.0.1', port: ports[0]!, demoPort: ports[1]!, personalPort: ports[2]!, dataRoot: root, webOrigins: ['http://127.0.0.1:34391'] }
  const base = `http://127.0.0.1:${ports[0]}`
  const interrupted = await runGateway({ ...options, bootstrapFaultAfterForTest: 3 }); runtimes.push(interrupted)
  expect((await fetch(`${base}/api/libraries`)).status).toBe(503)
  expect((await fetch(`${base}/api/libraries/demo/items`)).status).toBe(503)
  expect(await (await fetch(`${base}/api/libraries/personal/items`)).json()).toEqual({ items: [] })
  await interrupted.stop()
  const restarted = await runGateway(options); runtimes.push(restarted)
  const complete = await (await fetch(`${base}/api/libraries/demo/items`)).json() as { items: { id: string; title: string; category: string; notes: string }[] }
  expect(complete.items).toHaveLength(10)
  expect(new Set(complete.items.map(item => item.id)).size).toBe(10)
  expect(new Set(complete.items.map(item => item.title)).size).toBe(10)
  expect(complete.items.every(item => item.notes.trim().length > 0)).toBe(true)
  const episode = complete.items.find(item => item.title === 'Moss Radio Club')!
  expect(await (await fetch(`${base}/api/libraries/demo/items/${episode.id}`)).json()).toMatchObject({ item: { notes: 'Good late-evening viewing; keeping this one in progress.' }, details: { episode: 4, totalEpisodes: 10 } })
  expect(Object.fromEntries(['anime', 'movies', 'books', 'series', 'games'].map(category => [category, complete.items.filter(item => item.category === category).length]))).toEqual({ anime: 2, movies: 2, books: 2, series: 2, games: 2 })
  const book = complete.items.find(item => item.title === 'The Lantern Archive')!
  expect(await (await fetch(`${base}/api/libraries/demo/items/${book.id}`)).json()).toMatchObject({ details: { currentChapter: 5, currentPage: 72, totalChapters: 20 } })
  expect(await (await fetch(`${base}/api/libraries/personal/items`)).json()).toEqual({ items: [] })
}, 30000)

test('invalid bootstrap marker keeps demo unavailable while personal remains usable', async () => {
  const root = mkdtempSync(join(tmpdir(), 'saga-bad-marker-')); dirs.push(root)
  writeFileSync(join(root, 'demo-bootstrap.json'), '{bad json')
  const ports = await Promise.all([freePort(), freePort(), freePort()])
  const instance = await runGateway({ host: '127.0.0.1', port: ports[0]!, demoPort: ports[1]!, personalPort: ports[2]!, dataRoot: root, webOrigins: ['http://127.0.0.1:34391'] })
  runtimes.push(instance)
  const base = `http://127.0.0.1:${ports[0]}`
  expect((await fetch(`${base}/api/libraries`)).status).toBe(503)
  expect((await fetch(`${base}/api/libraries/demo/items`)).status).toBe(503)
  expect((await fetch(`${base}/api/libraries/personal/items`)).status).toBe(200)
  expect(await (await fetch(`${base}/api/libraries/personal/items`)).json()).toEqual({ items: [] })
}, 30000)

test('two process contexts keep same-title creates separate and readable', async () => {
  const base = await runtime()
  expect((await create(base, 'demo', 'Shared Title')).status).toBe(201)
  expect((await create(base, 'personal', 'Shared Title')).status).toBe(201)
  const demoTitles = (await items(base, 'demo')).map(x => x.title)
  const personalTitles = (await items(base, 'personal')).map(x => x.title)
  expect(demoTitles).toContain('Shared Title')
  expect(demoTitles).toHaveLength(11)
  expect(personalTitles).toEqual(['Shared Title'])
  expect((await fetch(`${base}/api/libraries/unknown/items`)).status).toBe(404)
}, 30000)

test('demo reset preserves personal records and rejects unsafe browser mutations', async () => {
  const base = await runtime()
  await create(base, 'demo', 'Demo row'); await create(base, 'personal', 'Personal row')
  expect((await fetch(`${base}/api/libraries/demo/reset`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status).toBe(400)
  const badHost = await fetch(`${base}/api/libraries`, { headers: { host: 'attacker.example' } })
  expect(badHost.status).toBe(403)
  const noOriginForm = await fetch(`${base}/api/libraries/personal/items`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'title=Injected' })
  expect(noOriginForm.status).toBe(415)
  const form = await fetch(`${base}/api/libraries/personal/api/items`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'http://evil.example' }, body: 'title=Injected' })
  expect(form.status).toBe(403)
  const origin = await fetch(`${base}/api/libraries/personal/api/items`, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://evil.example' }, body: JSON.stringify({ category: 'books', title: 'Injected' }) })
  expect(origin.status).toBe(403)
  const missingOrigin = await fetch(`${base}/api/libraries/personal/items`, { method: 'POST', headers: { 'content-type': 'application/json', 'sec-fetch-site': 'cross-site' }, body: JSON.stringify({ category: 'books', title: 'Injected' }) })
  expect(missingOrigin.status).toBe(403)
  expect((await fetch(`${base}/api/libraries`)).status).toBe(200)
  expect(await (await fetch(`${base}/api/libraries`)).json()).toEqual({ libraries: [{ id: 'demo', available: true }, { id: 'personal', available: true }] })
  expect((await fetch(`${base}/api/libraries/personal/reset`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ confirm: true }) })).status).toBe(404)
  const reset = await fetch(`${base}/api/libraries/demo/reset`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ confirm: true }) })
  expect(reset.status).toBe(200)
  const restored = (await items(base, 'demo')).map(x => x.title).sort()
  expect(restored).toEqual(['A Clock for the Tide', 'A Field Guide to Small Weather', 'Copper Garden', 'Last Stop, Quiet Platform', 'Moss Radio Club', 'Night Ferry Atlas', 'The Blue Hour Workshop', 'The Glass Orbit', 'The Lantern Archive', 'The Paper Kingdom'].sort())
  expect((await items(base, 'personal')).map(x => x.title)).toEqual(['Personal row'])
}, 30000)

test('personal availability stays true during an actual demo reset', async () => {
  const base = await runtime()
  await create(base, 'personal', 'Personal row')
  let resetFinished = false
  const resetPromise = fetch(`${base}/api/libraries/demo/reset`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ confirm: true }) })
    .finally(() => { resetFinished = true })
  let observedDuringReset = false
  let personalUnavailableDuringReset = false
  let resetStatus = 0
  const readinessDeadline = Date.now() + 10_000
  while (!resetFinished && Date.now() < readinessDeadline) {
    const response = await fetch(`${base}/api/libraries`)
    const body = await response.json() as { libraries: { id: string; available: boolean }[] }
    if (!resetFinished) {
      observedDuringReset = true
      personalUnavailableDuringReset ||= !body.libraries.find(library => library.id === 'personal')?.available
      const personal = await items(base, 'personal')
      personalUnavailableDuringReset ||= personal.map(item => item.title).join(',') !== 'Personal row'
    }
  }
  resetStatus = (await resetPromise).status
  expect(observedDuringReset).toBe(true)
  expect(personalUnavailableDuringReset).toBe(false)
  expect(resetStatus).toBe(200)
}, 30000)

test('web origin override is trusted by gateway and child API but other origins fail', async () => {
  const ports = await Promise.all([freePort(), freePort(), freePort()])
  const root = mkdtempSync(join(tmpdir(), 'saga-origin-')); dirs.push(root)
  const instance = await runGateway({ host: '127.0.0.1', port: ports[0]!, demoPort: ports[1]!, personalPort: ports[2]!, dataRoot: root, webOrigins: ['http://localhost:41237'] })
  runtimes.push(instance)
  const base = `http://127.0.0.1:${ports[0]}`
  expect((await fetch(`${base}/api/libraries`, { headers: { origin: 'http://localhost:41237' } })).status).toBe(200)
  const trustedApi = await fetch(`http://127.0.0.1:${ports[1]}/api/items`, { headers: { origin: 'http://localhost:41237' } })
  expect(trustedApi.status).toBe(403)
  const childWrite = await fetch(`http://127.0.0.1:${ports[1]}/api/items`, { method: 'POST', headers: { origin: 'http://localhost:41237', 'content-type': 'application/json' }, body: JSON.stringify({ category: 'books', title: 'Bypass' }) })
  expect(childWrite.status).toBe(403)
  const proxiedWrite = await fetch(`${base}/api/libraries/demo/items`, { method: 'POST', headers: { origin: 'http://localhost:41237', 'content-type': 'application/json', 'x-saga-runtime-capability': 'attacker-supplied' }, body: JSON.stringify({ category: 'books', title: 'Gateway only' }) })
  expect(proxiedWrite.status).toBe(201)
  expect((await fetch(`http://127.0.0.1:${ports[1]}/api/items`, { headers: { origin: 'http://localhost:41238' } })).status).toBe(403)
  expect((await fetch(`${base}/api/libraries/demo/items`, { headers: { origin: 'http://localhost:41238' } })).status).toBe(403)
}, 30000)

test('reset drain timeout restores demo readiness and allows the delayed committed write to finish', async () => {
  const base = await runtime()
  await create(base, 'personal', 'Keep during busy reset')
  const encoder = new TextEncoder()
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      await gate
      controller.enqueue(encoder.encode(JSON.stringify({ category: 'books', title: 'Delayed drain write' })))
      controller.close()
    },
  })
  const write = fetch(`${base}/api/libraries/demo/items`, { method: 'POST', headers: { 'content-type': 'application/json' }, body, duplex: 'half' } as RequestInit & { duplex: 'half' })
  await Bun.sleep(100)
  const reset = await fetch(`${base}/api/libraries/demo/reset`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ confirm: true }) })
  expect(reset.status).toBe(409)
  const availability = await (await fetch(`${base}/api/libraries`)).json() as { libraries: { id: string; available: boolean }[] }
  expect(availability.libraries.find(library => library.id === 'demo')?.available).toBe(true)
  expect((await fetch(`${base}/api/libraries/demo/items`)).status).toBe(200)
  release()
  expect((await write).status).toBe(201)
  expect((await items(base, 'demo')).map(item => item.title)).toContain('Delayed drain write')
  expect((await items(base, 'personal')).map(item => item.title)).toEqual(['Keep during busy reset'])
}, 15000)

test('partial startup failure stops the already spawned API child', async () => {
  const ports = await Promise.all([freePort(), freePort(), freePort()])
  const root = mkdtempSync(join(tmpdir(), 'saga-partial-start-')); dirs.push(root)
  // Unsafe second fixed path fails after demo has spawned; no owned child or port may remain.
  const { symlinkSync } = await import('node:fs')
  symlinkSync('/dev/null', join(root, 'personal.sqlite'))
  await expect(runGateway({ host: '127.0.0.1', port: ports[0]!, demoPort: ports[1]!, personalPort: ports[2]!, dataRoot: root, webOrigins: ['http://127.0.0.1:34391'] })).rejects.toThrow('Unsafe database file')
  for (const port of ports) {
    const probe = Bun.serve({ hostname: '127.0.0.1', port, fetch: () => new Response('free') })
    expect(probe.port).toBe(port)
    probe.stop(true)
  }
}, 30000)

test('unexpected owned API child death marks it unavailable and returns 503', async () => {
  const base = await runtime()
  await runtimes[runtimes.length - 1]!.terminateLibraryForTest('personal')
  await Bun.sleep(50)
  const unavailable = await fetch(`${base}/api/libraries`)
  expect(unavailable.status).toBe(503)
  expect(await unavailable.json()).toEqual({ libraries: [{ id: 'demo', available: true }, { id: 'personal', available: false }] })
  expect((await fetch(`${base}/api/libraries/personal/items`)).status).toBe(503)
}, 30000)

test('terminated child port replacement never receives gateway traffic', async () => {
  const base = await runtime()
  const instance = runtimes[runtimes.length - 1]!
  let replacement: ReturnType<typeof Bun.serve> | undefined
  try {
    const personalPort = await instance.terminateLibraryForTest('personal')
    replacement = Bun.serve({ hostname: '127.0.0.1', port: personalPort, fetch: () => Response.json({ ownedReplacement: true }) })
    const proxied = await fetch(`${base}/api/libraries/personal/items`)
    expect(proxied.status).toBe(503)
    expect(await proxied.text()).not.toContain('ownedReplacement')
  } finally {
    replacement?.stop(true)
  }
}, 30000)

import { cp, lstat, mkdir, mkdtemp, readdir, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { ConvexHttpClient } from 'convex/browser'
import { makeFunctionReference } from 'convex/server'

// Bootstrap two independently guarded local deployments from source-only copies.
const root = await realpath('.')
const dataArg = process.env.SAGA_DATA_ROOT
if (!dataArg || !isAbsolute(dataArg) || await realpath(dataArg) !== dataArg) throw new Error('SAGA_DATA_ROOT must be an existing canonical absolute directory.')
const dataStat = await lstat(dataArg)
if (!dataStat.isDirectory() || dataStat.uid !== process.getuid?.() || (dataStat.mode & 0o077)) throw new Error('SAGA_DATA_ROOT must be an owned private directory (0700).')
const inside = (parent: string, path: string) => { const rel = relative(parent, path); return rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel)) }
if (inside(root, dataArg) || inside(dataArg, root)) throw new Error('Keep Saga data outside the source tree.')
for (const key of ['CONVEX_DEPLOYMENT', 'CONVEX_DEPLOY_KEY', 'CONVEX_SELF_HOSTED_URL', 'CONVEX_SELF_HOSTED_ADMIN_KEY', 'CONVEX_URL', 'VITE_CONVEX_URL', 'VITE_SAGA_DEMO_URL', 'VITE_SAGA_PERSONAL_URL']) if (process.env[key]) throw new Error(`Refusing inherited ${key}.`)
const base = { PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: dataArg, TMPDIR: process.env.TMPDIR ?? '/tmp', TERM: 'dumb' }
const temp = await mkdtemp(resolve(tmpdir(), 'saga-pair-'))
const children: ChildProcess[] = []
const exits = new Map<ChildProcess, Promise<number>>()
let stopping = false
let stopPromise: Promise<void> | undefined
function track(child: ChildProcess) {
  children.push(child)
  exits.set(child, new Promise(done => {
    child.once('exit', code => done(code ?? 1))
    child.once('error', () => done(1))
  }))
  return child
}
function stop() {
  if (stopPromise) return stopPromise
  stopping = true
  stopPromise = (async () => {
    const live = children.filter(child => child.exitCode === null && child.signalCode === null)
    for (const child of live) child.kill('SIGTERM')
    await Promise.all(live.map(async child => {
      const exited = await Promise.race([exits.get(child)!.then(() => true), new Promise<false>(done => setTimeout(() => done(false), 5000))])
      if (!exited && child.pid) {
        // Each direct child was started in its own process group by this launcher.
        try { process.kill(-child.pid, 'SIGKILL') } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error
        }
        await exits.get(child)
      }
    }))
    await rm(temp, { recursive: true, force: true })
  })()
  return stopPromise
}
// Bun's script runner can forward a terminal signal already delivered to this
// process group. Keep handlers installed until cleanup completes, even on repeats.
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => { void stop().then(() => process.exit(0)) })
try {
  const roots: string[] = []
  for (const mode of ['demo', 'personal'] as const) {
    if (stopping) break
    const copy = resolve(temp, mode); roots.push(copy); await mkdir(copy)
    for (const path of ['convex', 'convex.json', 'scripts', 'src', 'package.json', 'bun.lock', 'tsconfig.json', 'vite.config.ts']) await cp(resolve(root, path), resolve(copy, path), { recursive: true, filter: source => !source.split(sep).some(part => part === 'node_modules' || part === '.env' || part.startsWith('.env.') || part === '.convex') })
    await symlink(await realpath(resolve(root, 'node_modules')), resolve(copy, 'node_modules'), 'dir')
    for (const workspace of ['src/web', 'src/shared', 'src/api']) {
      const modules = resolve(root, workspace, 'node_modules')
      const target = await realpath(modules).catch(() => null)
      if (target) await symlink(target, resolve(copy, workspace, 'node_modules'), 'dir')
    }
    const state = resolve(dataArg, `${mode}-state`); const home = resolve(dataArg, `${mode}-home`)
    for (const path of [state, home]) {
      await mkdir(path, { mode: 0o700, recursive: true })
      const stat = await lstat(path)
      if (!stat.isDirectory() || stat.uid !== process.getuid?.() || (stat.mode & 0o077) || await realpath(path) !== path) throw new Error('Saga state paths must be private owned directories without symlinks.')
    }
    const resume = (await readdir(state)).length > 0 || (await readdir(home)).length > 0
    // A pending marker is created before initialization and removed only after
    // the seed succeeds. A resumed older library without this marker is never reset.
    const seedPending = resolve(dataArg, '.fictional-books-seed-pending')
    if (mode === 'demo' && !resume) {
      try { await writeFile(seedPending, '', { flag: 'wx', mode: 0o600 }) } catch (error: any) {
        if (error.code !== 'EEXIST' || !(await lstat(seedPending)).isFile()) throw error
      }
    }
    const env = { ...base, SAGA_LIBRARY_MODE: mode, SAGA_CONVEX_STATE_DIR: state, SAGA_CONVEX_HOME: home }
    if (stopping) break
    const initializer = track(spawn('bun', ['--no-env-file', 'scripts/convex-initialize-local.ts', ...(resume ? ['--resume'] : [])], { cwd: copy, env, stdio: 'inherit', detached: true }))
    const initStatus = await exits.get(initializer)!
    if (stopping) break
    if (initStatus !== 0) throw new Error(`Could not initialize ${mode} library.`)
    const child = track(spawn('bun', ['--no-env-file', 'scripts/convex-local.ts', 'dev'], { cwd: copy, env, stdio: 'inherit', detached: true }))
    const endpoint = mode === 'demo' ? 'http://127.0.0.1:3210' : 'http://127.0.0.1:3220'
    let ready = false
    for (let i = 0; i < 420 && child.exitCode === null && child.signalCode === null; i++) {
      await new Promise(done => setTimeout(done, 500))
      if (stopping) break
      if (spawnSync('bun', ['--no-env-file', 'scripts/convex-local.ts', 'verify', endpoint, '--quiet'], { cwd: copy, env: base, stdio: 'ignore' }).status === 0) { ready = true; break }
    }
    if (!ready) throw new Error(`Local ${mode} library did not become ready.`)
    if (mode === 'demo' && await lstat(seedPending).then(() => true, error => {
      if (error.code === 'ENOENT') return false
      throw error
    })) {
      // Seed the accepted fictional Books example only on first initialization.
      // Never reset an already initialized library on a later launch.
      const client = new ConvexHttpClient(endpoint)
      await client.mutation(makeFunctionReference<'mutation'>('books:resetDemo'), { confirmation: 'RESET_FICTIONAL_BOOKS_DEMO' })
      await rm(seedPending)
    }
  }
  if (stopping) await stop()
  else {
    const web = track(spawn('bun', ['--no-env-file', 'scripts/convex-web-pair.ts'], { cwd: roots[0], env: { ...base, SAGA_PERSONAL_SOURCE: roots[1], SAGA_WEB_PORT: process.env.SAGA_WEB_PORT ?? '34391' }, stdio: 'inherit', detached: true }))
    // Initializers have already exited; watch the two backends and web instead.
    const result = await Promise.race(children.filter(child => child !== web && child.exitCode === null && child.signalCode === null).map(child => exits.get(child)!).concat(exits.get(web)!))
    if (!stopping) process.exitCode = result || 1
  }
} finally { await stop() }

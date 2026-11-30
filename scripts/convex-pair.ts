import { cp, lstat, mkdir, mkdtemp, readdir, realpath, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'

// Bootstrap one guarded local deployment from a source-only copy, then serve the web app against it.
const root = await realpath('.')
const dataArg = process.env.SAGA_DATA_ROOT
if (!dataArg || !isAbsolute(dataArg) || await realpath(dataArg) !== dataArg) throw new Error('SAGA_DATA_ROOT must be an existing canonical absolute directory.')
const dataStat = await lstat(dataArg)
if (!dataStat.isDirectory() || dataStat.uid !== process.getuid?.() || (dataStat.mode & 0o077)) throw new Error('SAGA_DATA_ROOT must be an owned private directory (0700).')
const inside = (parent: string, path: string) => { const rel = relative(parent, path); return rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel)) }
if (inside(root, dataArg) || inside(dataArg, root)) throw new Error('Keep Saga data outside the source tree.')
for (const key of ['CONVEX_DEPLOYMENT', 'CONVEX_DEPLOY_KEY', 'CONVEX_SELF_HOSTED_URL', 'CONVEX_SELF_HOSTED_ADMIN_KEY', 'CONVEX_URL', 'VITE_CONVEX_URL', 'VITE_SAGA_BOOKS_CONVEX']) if (process.env[key]) throw new Error(`Refusing inherited ${key}.`)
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
  const copy = resolve(temp, 'library')
  await mkdir(copy)
  for (const path of ['convex', 'scripts', 'src', 'package.json', 'bun.lock', 'tsconfig.json', 'vite.config.ts']) await cp(resolve(root, path), resolve(copy, path), { recursive: true, filter: source => !source.split(sep).some(part => part === 'node_modules' || part === '.env' || part.startsWith('.env.') || part === '.convex') })
  await symlink(await realpath(resolve(root, 'node_modules')), resolve(copy, 'node_modules'), 'dir')
  for (const workspace of ['src/web', 'src/shared', 'src/api']) {
    const target = await realpath(resolve(root, workspace, 'node_modules')).catch(() => null)
    if (target) await symlink(target, resolve(copy, workspace, 'node_modules'), 'dir')
  }
  const state = resolve(dataArg, 'state'); const home = resolve(dataArg, 'home')
  for (const path of [state, home]) {
    await mkdir(path, { mode: 0o700, recursive: true })
    const stat = await lstat(path)
    if (!stat.isDirectory() || stat.uid !== process.getuid?.() || (stat.mode & 0o077) || await realpath(path) !== path) throw new Error('Saga state paths must be private owned directories without symlinks.')
  }
  const resume = (await readdir(state)).length > 0 || (await readdir(home)).length > 0
  const env = { ...base, SAGA_LIBRARY_MODE: 'personal', SAGA_CONVEX_STATE_DIR: state, SAGA_CONVEX_HOME: home }
  if (!stopping) {
    const initStatus = await exits.get(track(spawn('bun', ['--no-env-file', 'scripts/convex-initialize-local.ts', ...(resume ? ['--resume'] : [])], { cwd: copy, env, stdio: 'inherit', detached: true })))!
    if (initStatus !== 0) throw new Error('Could not initialize the local library.')
  }
  const endpoint = 'http://127.0.0.1:3220'
  const verify = (quiet: boolean) => spawnSync('bun', ['--no-env-file', 'scripts/convex-local.ts', 'verify', endpoint, ...(quiet ? ['--quiet'] : [])], { cwd: copy, env: base, stdio: quiet ? 'ignore' : 'inherit' }).status === 0
  const backend = stopping ? undefined : track(spawn('bun', ['--no-env-file', 'scripts/convex-local.ts', 'dev'], { cwd: copy, env, stdio: 'inherit', detached: true }))
  let ready = false
  for (let i = 0; backend && i < 420 && backend.exitCode === null && backend.signalCode === null && !stopping; i++) {
    await new Promise(done => setTimeout(done, 500))
    if (verify(true)) { ready = true; break }
  }
  if (!stopping) {
    if (!backend || !ready) throw new Error('The local library did not become ready.')
    const port = process.env.SAGA_WEB_PORT ?? '34391'
    if (!/^\d+$/.test(port)) throw new Error('SAGA_WEB_PORT must be numeric.')
    const web = track(spawn('bun', ['--no-env-file', '../../node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', port, '--strictPort', '--config', '../../vite.config.ts'], {
      cwd: resolve(copy, 'src/web'), env: { ...base, VITE_SAGA_BOOKS_CONVEX: 'true', VITE_CONVEX_URL: endpoint }, stdio: 'inherit', detached: true,
    }))
    // Stop everything if the backend loses its ownership marker or either process exits.
    const monitor = setInterval(() => { if (!verify(true)) void stop().then(() => process.exit(1)) }, 750)
    const result = await Promise.race([exits.get(backend)!, exits.get(web)!])
    clearInterval(monitor)
    if (!stopping) process.exitCode = result || 1
  }
} finally { await stop() }

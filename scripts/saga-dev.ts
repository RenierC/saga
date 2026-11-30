import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { resolve } from 'node:path'

// `bun dev`: one local Convex backend plus the web app, run in place with hot reload.
// Backend state lives in .convex/ (gitignored); the Convex CLI cache and its own HOME live in
// .saga-data/ (or SAGA_DATA_ROOT). Delete both folders and .env.local for a fresh library.
const root = process.cwd()
const cloudPort = 3220
const sitePort = 3221
const webPort = process.env.SAGA_WEB_PORT ?? '34391'
const endpoint = `http://127.0.0.1:${cloudPort}`

// Never point the app at a real deployment.
for (const key of ['CONVEX_DEPLOYMENT', 'CONVEX_DEPLOY_KEY', 'CONVEX_SELF_HOSTED_URL', 'CONVEX_SELF_HOSTED_ADMIN_KEY', 'CONVEX_URL', 'VITE_CONVEX_URL']) {
  if (process.env[key]) throw new Error(`Refusing to start: ${key} is set in your environment. Unset it; this launcher only runs a local anonymous deployment.`)
}
if (!/^\d+$/.test(webPort)) throw new Error('SAGA_WEB_PORT must be numeric.')

// The pinned Convex CLI binds its local backend to 0.0.0.0 unless patches/convex@*.patch is applied.
const convexBin = resolve(root, 'node_modules/.bin/convex')
const bundle = readFileSync(resolve(root, 'node_modules/convex/dist/cli.bundle.cjs'), 'utf8')
if (!bundle.includes('"--interface",\n    "127.0.0.1"')) throw new Error('The loopback patch for Convex is missing. Run `bun install --frozen-lockfile`.')

const home = resolve(process.env.SAGA_DATA_ROOT ?? resolve(root, '.saga-data'), 'home')
mkdirSync(home, { recursive: true, mode: 0o700 })
const env = { PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: home, TMPDIR: process.env.TMPDIR ?? '/tmp', TERM: process.env.TERM ?? 'xterm', CONVEX_AGENT_MODE: 'anonymous' }

const free = (port: number) => new Promise<boolean>(done => {
  const probe = createServer().once('error', () => done(false))
  probe.listen({ host: '127.0.0.1', port, exclusive: true }, () => probe.close(() => done(true)))
})
for (const port of [cloudPort, sitePort, Number(webPort)]) {
  if (!(await free(port))) throw new Error(`Port ${port} is already in use. Is another \`bun dev\` running?`)
}

const children: ChildProcess[] = []
const start = (command: string, args: string[], options: { cwd: string; env: Record<string, string> }) => {
  const child = spawn(command, args, { ...options, stdio: 'inherit', detached: true })
  children.push(child)
  return child
}
let stopping = false
function stop(code: number) {
  if (stopping) return
  stopping = true
  for (const child of children) if (child.pid) try { process.kill(-child.pid, 'SIGTERM') } catch { /* already gone */ }
  setTimeout(() => process.exit(code), 1500)
}
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => stop(0))

const convex = start('bun', [convexBin, 'dev', '--local-cloud-port', String(cloudPort), '--local-site-port', String(sitePort), '--typecheck', 'enable', '--codegen', 'enable'], { cwd: root, env })
convex.once('exit', code => stop(code ?? 1))

// Most functions refuse to run until the deployment has a library mode (removed with the demo code in milestone 4).
let bound = false
for (let attempt = 0; attempt < 120 && !bound && !stopping; attempt++) {
  await Bun.sleep(2000)
  bound = spawnSync('bun', [convexBin, 'run', 'runtime:setLibraryMode', '{"mode":"personal"}'], { cwd: root, env, stdio: 'ignore' }).status === 0
}
if (!bound) { console.error('The local Convex backend did not become ready.'); stop(1) }
else {
  const web = start('bun', [resolve(root, 'node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', webPort, '--strictPort', '--config', '../../vite.config.ts'], {
    cwd: resolve(root, 'src/web'), env: { ...env, VITE_SAGA_BOOKS_CONVEX: 'true', VITE_CONVEX_URL: endpoint },
  })
  web.once('exit', code => stop(code ?? 1))
  console.log(`\nSaga is up: http://127.0.0.1:${webPort}  (Convex ${endpoint}). Ctrl+C stops both.\n`)
}

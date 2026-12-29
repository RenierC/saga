import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import { createServer } from 'node:net'
import { resolve } from 'node:path'

// `bun dev`: one local Convex backend plus the web app, run in place with hot reload.
// Backend state lives in .convex/ (gitignored); the Convex CLI cache and its own HOME live in
// .saga-data/. Delete both folders and .env.local for a fresh library.
//
// Other stacks set SAGA_DATA_ROOT, SAGA_WEB_PORT, SAGA_CLOUD_PORT and SAGA_SITE_PORT: the throwaway e2e
// run, and `bun run library` (the real library, in library/ under scripts/library-home.ts). Their
// .convex/ and .env.local then live under SAGA_DATA_ROOT, so they never touch the scratch library the
// default `bun dev` is serving. Only the Convex CLI's download cache is shared.
//
// SAGA_WEB=preview builds the client and serves the bundle instead of the Vite dev server: that is how
// the always-on library runs (`bun run library:serve`, the saga-library user service and the Docker image).
const root = process.cwd()
const cloudPort = Number(process.env.SAGA_CLOUD_PORT ?? 3220)
const sitePort = Number(process.env.SAGA_SITE_PORT ?? 3221)
const webPort = process.env.SAGA_WEB_PORT ?? '34391'
// Only the Docker image sets SAGA_WEB_HOST (to 0.0.0.0), so a published container port can reach the web app.
// The Convex backend stays on loopback either way: the web app proxies /api to it.
const webHost = process.env.SAGA_WEB_HOST ?? '127.0.0.1'
const preview = process.env.SAGA_WEB === 'preview'
const endpoint = `http://127.0.0.1:${cloudPort}`

// Never point the app at a real deployment.
for (const key of [
  'CONVEX_DEPLOYMENT',
  'CONVEX_DEPLOY_KEY',
  'CONVEX_SELF_HOSTED_URL',
  'CONVEX_SELF_HOSTED_ADMIN_KEY',
  'CONVEX_URL',
  'VITE_CONVEX_URL',
]) {
  if (process.env[key])
    throw new Error(
      `Refusing to start: ${key} is set in your environment. Unset it; this launcher only runs a local anonymous deployment.`,
    )
}
for (const [name, port] of [
  ['SAGA_WEB_PORT', webPort],
  ['SAGA_CLOUD_PORT', cloudPort],
  ['SAGA_SITE_PORT', sitePort],
])
  if (!/^\d+$/.test(String(port))) throw new Error(`${name} must be numeric.`)

// The pinned Convex CLI binds its local backend to 0.0.0.0 unless patches/convex@*.patch is applied.
const convexBin = resolve(root, 'node_modules/.bin/convex')
const bundle = readFileSync(resolve(root, 'node_modules/convex/dist/cli.bundle.cjs'), 'utf8')
if (!bundle.includes('"--interface",\n    "127.0.0.1"'))
  throw new Error('The loopback patch for Convex is missing. Run `bun install --frozen-lockfile`.')

// HOME holds only the Convex CLI's caches (including the downloaded backend binary), so every stack shares it.
const home = resolve(root, '.saga-data', 'home')
mkdirSync(home, { recursive: true, mode: 0o700 })
// The Convex CLI keeps its local backend state (.convex/) and writes .env.local in its project directory.
// With a custom data root that directory is a stand-in under it that links to the real code.
let convexDir = root
if (process.env.SAGA_DATA_ROOT) {
  convexDir = resolve(process.env.SAGA_DATA_ROOT, 'project')
  mkdirSync(convexDir, { recursive: true })
  for (const name of ['convex', 'package.json', 'node_modules']) {
    rmSync(resolve(convexDir, name), { force: true })
    symlinkSync(resolve(root, name), resolve(convexDir, name))
  }
}
const env = {
  PATH: process.env.PATH ?? '/usr/bin:/bin',
  HOME: home,
  TMPDIR: process.env.TMPDIR ?? '/tmp',
  TERM: process.env.TERM ?? 'xterm',
  CONVEX_AGENT_MODE: 'anonymous',
}

const free = (port: number) =>
  new Promise<boolean>((done) => {
    const probe = createServer().once('error', () => done(false))
    probe.listen({ host: '127.0.0.1', port, exclusive: true }, () => probe.close(() => done(true)))
  })
for (const port of [cloudPort, sitePort, Number(webPort)]) {
  if (!(await free(port)))
    throw new Error(
      `Port ${port} is already in use. Is another \`bun dev\` running, or the library service (\`systemctl --user status saga-library\`)?`,
    )
}

// The client finds Convex through its own origin; vite.config.ts proxies /api to the backend port.
const viteEnv = {
  ...env,
  SAGA_WEB_PORT: webPort,
  SAGA_CLOUD_PORT: String(cloudPort),
  // Only the default scratch library says so in the UI; `bun run library` and e2e never do.
  VITE_SAGA_SCRATCH: process.env.SAGA_DATA_ROOT ? '' : '1',
}
// --no-env-file: Bun would load the .env.local the Convex CLI writes here, and its VITE_CONVEX_URL makes the client act
// as the hosted build (vite.config.ts → envDir only stops Vite's own loading).
const viteArgs = (args: string[]) => [
  '--no-env-file',
  resolve(root, 'node_modules/vite/bin/vite.js'),
  ...args,
  '--config',
  'vite.config.ts',
]
if (preview && spawnSync('bun', viteArgs(['build']), { cwd: root, env: viteEnv, stdio: 'inherit' }).status !== 0)
  throw new Error('The client build failed.')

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
  for (const child of children)
    if (child.pid)
      try {
        process.kill(-child.pid, 'SIGTERM')
      } catch {
        /* already gone */
      }
  setTimeout(() => process.exit(code), 1500)
}
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => stop(0))

const convex = start(
  'bun',
  [
    convexBin,
    'dev',
    '--local-cloud-port',
    String(cloudPort),
    '--local-site-port',
    String(sitePort),
    '--typecheck',
    'enable',
    '--codegen',
    'enable',
  ],
  { cwd: convexDir, env },
)
convex.once('exit', (code) => stop(code ?? 1))

const web = start(
  'bun',
  viteArgs([preview ? 'preview' : 'serve', '--host', webHost, '--port', webPort, '--strictPort']),
  {
    cwd: root,
    env: viteEnv,
  },
)
web.once('exit', (code) => stop(code ?? 1))
console.log(
  `\nSaga: http://127.0.0.1:${webPort}  (Convex ${endpoint}). The page works once the log shows "Convex functions ready" (about a minute on a fresh library). Ctrl+C stops both.\n`,
)

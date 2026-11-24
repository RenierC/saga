import { realpath } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'

// Both backends must already be launched by their own guarded source copies.
// The browser gets only these fixed loopback endpoints, never paths or keys.
const demoRoot = await realpath('.')
const supplied = process.env.SAGA_PERSONAL_SOURCE
if (!supplied) throw new Error('Set SAGA_PERSONAL_SOURCE to the initialized personal source copy.')
const personalRoot = await realpath(supplied)
if (personalRoot === demoRoot) throw new Error('The two libraries require separate source copies.')
for (const key of ['CONVEX_DEPLOY_KEY', 'CONVEX_SELF_HOSTED_URL', 'CONVEX_SELF_HOSTED_ADMIN_KEY', 'VITE_CONVEX_URL', 'VITE_SAGA_DEMO_URL', 'VITE_SAGA_PERSONAL_URL']) {
  if (process.env[key]) throw new Error(`Refusing inherited ${key}.`)
}
const baseEnv = { PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: process.env.HOME ?? '/tmp', TMPDIR: process.env.TMPDIR ?? '/tmp', TERM: 'dumb' }
const targets = [[demoRoot, 'http://127.0.0.1:3210'], [personalRoot, 'http://127.0.0.1:3220']] as const
function verify(quiet: boolean) {
  return targets.every(([cwd, url]) => spawnSync('bun', ['--no-env-file', 'scripts/convex-local.ts', 'verify', url, ...(quiet ? ['--quiet'] : [])], { cwd, env: baseEnv, stdio: quiet ? 'ignore' : 'inherit' }).status === 0)
}
if (!verify(false)) throw new Error('Both owned local libraries must be ready before web startup.')
const port = process.env.SAGA_WEB_PORT ?? '34391'
if (!/^\d+$/.test(port)) throw new Error('SAGA_WEB_PORT must be numeric.')
const child = Bun.spawn(['bun', '--no-env-file', '../../node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', port, '--strictPort', '--config', '../../vite.config.ts'], {
  cwd: 'src/web', env: { ...baseEnv, VITE_SAGA_BOOKS_CONVEX: 'true', VITE_SAGA_DEMO_URL: targets[0][1], VITE_SAGA_PERSONAL_URL: targets[1][1] }, stdout: 'inherit', stderr: 'inherit', stdin: 'inherit',
})
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => child.kill(signal))
const monitor = setInterval(() => { if (!verify(true)) child.kill('SIGTERM') }, 750)
const code = await child.exited
clearInterval(monitor)
process.exit(code)

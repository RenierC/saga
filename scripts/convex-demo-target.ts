import { lstat, readFile, realpath } from 'node:fs/promises'
import { isAbsolute, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'

export function assertDemoEndpoint(endpoint: string) {
  if (endpoint !== 'http://127.0.0.1:3210') throw new Error('Expected the explicit Saga local demo endpoint http://127.0.0.1:3210; refusing other targets.')
}

/** Resolve only an explicitly selected, initialized, currently owned local copy.
 * Runtime credentials remain in memory and are never returned to the operator.
 */
export async function openDemoTarget(source: string, endpoint: string) {
  assertDemoEndpoint(endpoint)
  if (!isAbsolute(source) || await realpath(source) !== source) throw new Error('Source must be a canonical absolute path to the initialized local source copy.')
  for (const key of ['CONVEX_DEPLOYMENT', 'CONVEX_DEPLOY_KEY', 'CONVEX_SELF_HOSTED_URL', 'CONVEX_SELF_HOSTED_ADMIN_KEY', 'CONVEX_URL', 'VITE_CONVEX_URL', 'SAGA_LIBRARY_MODE']) {
    if (process.env[key]) throw new Error(`Refusing inherited ${key}; select the local demo explicitly in a clean environment.`)
  }
  const link = resolve(source, '.convex/local/default')
  if (!(await lstat(link)).isSymbolicLink()) throw new Error('Selected source is not initialized by the Saga local launcher.')
  const state = await realpath(link)
  const stat = await lstat(state)
  if (!stat.isDirectory() || stat.uid !== process.getuid?.() || (stat.mode & 0o077)) throw new Error('Local state must be a private directory owned by the current user.')
  const marker = JSON.parse(await readFile(resolve(state, 'saga-local.json'), 'utf8')) as { mode?: unknown; home?: unknown }
  if (marker.mode !== 'demo' || typeof marker.home !== 'string' || !isAbsolute(marker.home)) throw new Error('Selected local target is not a configured demo.')
  const config = JSON.parse(await readFile(resolve(state, 'config.json'), 'utf8')) as { deploymentName?: unknown; ports?: { cloud?: unknown; site?: unknown }; adminKey?: unknown; backendVersion?: unknown }
  if (typeof config.deploymentName !== 'string' || !/^anonymous-[\w-]+$/.test(config.deploymentName) || config.ports?.cloud !== 3210 || config.ports?.site !== 3211 || typeof config.adminKey !== 'string' || !config.adminKey || typeof config.backendVersion !== 'string' || !config.backendVersion) throw new Error('Selected target is not the expected anonymous local demo deployment.')
  const adminKey = config.adminKey
  const home = marker.home
  function verifyOwner() {
    const result = spawnSync('bun', ['--no-env-file', 'scripts/convex-local.ts', 'verify', endpoint, '--quiet'], {
      cwd: source,
      env: { PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: home, TMPDIR: process.env.TMPDIR ?? '/tmp', TERM: 'dumb' },
      stdio: 'pipe',
    })
    if (result.status !== 0) throw new Error('No matching ready Saga launcher owns this local source/target. Start it using the local runbook first.')
  }
  async function call<T = unknown>(path: string, args: Record<string, unknown> = {}): Promise<T> {
    verifyOwner()
    const response = await fetch(`${endpoint}/api/function`, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30_000),
      headers: { 'Content-Type': 'application/json', Authorization: `Convex ${adminKey}` },
      body: JSON.stringify({ path, args, format: 'convex_encoded_json' }),
    })
    if (!response.ok) throw new Error(`Local demo operation failed (HTTP ${response.status}); inspect status before retrying.`)
    const result = await response.json() as { status?: string; value?: T; errorMessage?: string }
    // Never echo arbitrary backend output: it may include deployment material.
    if (result.status !== 'success') throw new Error('Local demo operation was refused or failed; inspect status before retrying.')
    return result.value as T
  }
  verifyOwner()
  if (await call('runtime:libraryMode') !== 'demo') throw new Error('Backend did not confirm demo mode; no operation performed.')
  return { source, endpoint, deployment: config.deploymentName, call }
}

import { lstat, readFile, realpath, unlink, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { assertPortsFree, libraryPorts, localCliEnv, spawnPatchedConvex } from './convex-runtime';

const root = await realpath('.');
const stateLink = resolve('.convex/local/default');
if (!(await lstat(stateLink)).isSymbolicLink()) throw new Error('Use the Saga initializer in a fresh source copy first.');
const state = await realpath(stateLink);
const marker = JSON.parse(await readFile(resolve(state, 'saga-local.json'), 'utf8')) as { mode: string; home: string };
const ports = libraryPorts(marker.mode);
const endpoint = `http://127.0.0.1:${ports.cloud}`;
const config = JSON.parse(await readFile(resolve(state, 'config.json'), 'utf8')) as {
  deploymentName: string; ports: { cloud: number; site: number }; adminKey: string; backendVersion: string;
};
if (!/^anonymous-[\w-]+$/.test(config.deploymentName) || config.ports.cloud !== ports.cloud || config.ports.site !== ports.site || !config.adminKey || !config.backendVersion) {
  throw new Error('Refusing to run: unexpected Saga local deployment configuration.');
}
const deployment = `anonymous:${config.deploymentName}`;
const envText = await readFile('.env.local', 'utf8');
const env = new Map(envText.split(/\r?\n/).flatMap(line => {
  const match = line.match(/^([A-Z_]+)=([^#]*)(?:#.*)?$/);
  return match ? [[match[1], match[2].trim()]] : [];
}));
if (env.get('CONVEX_DEPLOYMENT') !== deployment || env.get('VITE_CONVEX_URL') !== endpoint ||
    (process.env.CONVEX_DEPLOYMENT && process.env.CONVEX_DEPLOYMENT !== deployment)) {
  throw new Error('Refusing to run: environment does not match Saga local deployment configuration.');
}
for (const key of ['CONVEX_DEPLOY_KEY', 'CONVEX_SELF_HOSTED_URL', 'CONVEX_SELF_HOSTED_ADMIN_KEY']) {
  if (process.env[key] || env.has(key)) throw new Error(`Refusing local operation with ${key} configured.`);
}
const ownerPath = resolve(state, 'saga-launcher.lock');
const readyPath = resolve('.convex', 'saga-ready');
// Same local admin request as the pinned CLI. Do not expose this key to Vite.
async function runtimeFunction(path: 'runtime:libraryMode' | 'runtime:setLibraryMode', args = {}) {
  const response = await fetch(`${endpoint}/api/function`, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(1500),
    headers: { 'Content-Type': 'application/json', Authorization: `Convex ${config.adminKey}` },
    body: JSON.stringify({ path, args, format: 'convex_encoded_json' }),
  });
  if (!response.ok) throw new Error('Local Convex admin request failed.');
  const result = await response.json() as { status: string; value: unknown };
  if (result.status !== 'success') throw new Error('Local Convex runtime function did not succeed.');
  return result.value;
}

if (process.argv[2] === 'verify') {
  if ((process.argv[3] ?? endpoint) !== endpoint) throw new Error('Endpoint does not match Saga local deployment.');
  const owner = JSON.parse(await readFile(ownerPath, 'utf8')) as { pid: number; root: string; nonce: string };
  if (owner.root !== root || !Number.isSafeInteger(owner.pid) || owner.pid <= 1 || (await readFile(readyPath, 'utf8')) !== owner.nonce) throw new Error('No ready Saga launcher for this source copy.');
  process.kill(owner.pid, 0);
  if (await runtimeFunction('runtime:libraryMode') !== marker.mode) throw new Error('Local deployment did not confirm the expected library mode.');
  if (process.argv[4] !== '--quiet') console.log('PASS owned anonymous local Convex endpoint verified');
} else if (process.argv[2] === 'dev') {
  if (process.env.SAGA_LIBRARY_MODE && process.env.SAGA_LIBRARY_MODE !== marker.mode) throw new Error('SAGA_LIBRARY_MODE conflicts with the initialized library.');
  const nonce = crypto.randomUUID();
  await writeFile(ownerPath, JSON.stringify({ pid: process.pid, root, nonce }), { flag: 'wx', mode: 0o600 });
  try {
    await assertPortsFree(ports);
    const child = spawnPatchedConvex(root, ['dev', '--env-file', '.env.local', '--typecheck', 'enable', '--codegen', 'enable',
      '--local-cloud-port', String(ports.cloud), '--local-site-port', String(ports.site), '--local-backend-version', config.backendVersion], {
      cwd: root, env: localCliEnv(marker.home), stdio: ['ignore', 'inherit', 'inherit'], detached: true,
    });
    const controller = new AbortController();
    let exited = false;
    const childExit = new Promise<number>(done => {
      child.once('exit', (code, signal) => { exited = true; done(code ?? (signal ? 1 : 0)); });
      child.once('error', error => { exited = true; console.error(`Convex CLI failed to start: ${error.message}`); done(1); });
    });
    const stop = () => { controller.abort(); child.kill('SIGTERM'); };
    for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, stop);
    try {
      // A fresh anonymous cache may still be downloading the local dashboard.
      const deadline = Date.now() + 180_000;
      let bound = false;
      while (!exited && !controller.signal.aborted && Date.now() < deadline) {
        let existing: unknown;
        try { existing = await runtimeFunction('runtime:libraryMode'); }
        catch { await Bun.sleep(500); continue; }
        if (existing !== null && existing !== marker.mode) throw new Error('Convex backend is bound to a different library mode.');
        if (existing === null) await runtimeFunction('runtime:setLibraryMode', { mode: marker.mode });
        bound = true;
        break;
      }
      if (!controller.signal.aborted) {
        if (!bound || exited) throw new Error('Convex CLI did not make the requested local library ready.');
        await writeFile(readyPath, nonce, { mode: 0o600 });
        console.log(`PASS Saga local library ready: ${marker.mode} at ${endpoint}`);
      }
      process.exitCode = await childExit;
    } finally {
      await unlink(readyPath).catch(() => undefined);
      stop();
      // Only this child has a process group created by this launcher.
      await Promise.race([childExit, Bun.sleep(3000)]);
      if (child.pid) {
        try { process.kill(-child.pid, 'SIGKILL'); } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
        }
      }
      await childExit;
      for (const signal of ['SIGINT', 'SIGTERM'] as const) process.off(signal, stop);
    }
  } finally {
    await unlink(ownerPath);
  }
} else {
  throw new Error('Usage: scripts/convex-local.ts dev|verify [endpoint]');
}

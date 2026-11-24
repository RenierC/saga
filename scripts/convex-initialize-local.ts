import { lstat, mkdir, readdir, readFile, realpath, symlink, writeFile } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { spawn } from 'node:child_process';
import { assertPortsFree, libraryPorts, localCliEnv, resolvePatchedConvexCli } from './convex-runtime';

const root = await realpath('.');
const envPath = resolve('.env.local');
if (!process.env.SAGA_CONVEX_STATE_DIR) throw new Error('Set SAGA_CONVEX_STATE_DIR to a durable directory outside source and test-results.');
if (!process.env.SAGA_CONVEX_HOME) throw new Error('Set SAGA_CONVEX_HOME to an isolated cache/HOME directory outside source and test-results.');
const stateDirectory = process.env.SAGA_CONVEX_STATE_DIR;
const cacheHome = process.env.SAGA_CONVEX_HOME;
const mode = process.env.SAGA_LIBRARY_MODE;
const ports = libraryPorts(mode);
const resume = process.argv[2] === '--resume';
if ((!resume && process.argv.length > 2) || process.argv.length > 3) throw new Error('Expected no arguments or --resume.');
const forbidden = [
  'CONVEX_DEPLOYMENT', 'CONVEX_DEPLOY_KEY', 'CONVEX_SELF_HOSTED_URL',
  'CONVEX_SELF_HOSTED_ADMIN_KEY', 'CONVEX_URL', 'VITE_CONVEX_URL',
  'CONVEX_TEAM', 'CONVEX_PROJECT',
];
for (const key of forbidden) {
  if (process.env[key]) throw new Error(`Refusing local initialization: inherited ${key} is set.`);
}
const entry = async (path: string) => lstat(path).catch(error => {
  if (error.code === 'ENOENT') return null;
  throw error;
});
for (const name of ['.env', '.env.local', '.convex']) {
  if (await entry(resolve(name))) throw new Error(`Refusing initialization: ${name} exists. Use a fresh source copy.`);
}
const within = (parent: string, child: string) => {
  const rel = relative(parent, child);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
};
for (const dir of [stateDirectory, cacheHome]) {
  const stat = await lstat(dir);
  if (!isAbsolute(dir) || await realpath(dir) !== dir || !stat.isDirectory() || stat.uid !== process.getuid?.() || (stat.mode & 0o077) !== 0 || within(root, dir) || within(dir, root)) {
    throw new Error('Use existing, private (0700), canonical directories you own, outside the checkout.');
  }
}
if (within(stateDirectory, cacheHome) || within(cacheHome, stateDirectory)) throw new Error('Keep durable state and isolated Convex HOME in separate directories.');
const marker = resolve(stateDirectory, 'saga-local.json');
const identity = JSON.stringify({ mode, home: cacheHome });
const statePath = resolve(stateDirectory, 'config.json');
if (resume) {
  if (!(await entry(marker))?.isFile() || (await readFile(marker, 'utf8')) !== identity || !(await entry(statePath))?.isFile()) throw new Error('Refusing to resume: expected Saga state with matching mode and Convex HOME.');
} else if ((await readdir(stateDirectory)).length || (await readdir(cacheHome)).length) {
  throw new Error('Refusing to initialize nonempty directories; use --resume only for matching Saga state.');
}
const cliPath = resolvePatchedConvexCli(root);
await assertPortsFree(ports);
if (!resume) await writeFile(marker, identity, { flag: 'wx', mode: 0o600 });
const projectStateParent = resolve('.convex/local');
const projectDeploymentState = resolve(projectStateParent, 'default');
await mkdir('.convex', { mode: 0o700 });
await mkdir(projectStateParent, { mode: 0o700 });
await symlink(stateDirectory, projectDeploymentState, 'dir');
if (resume) {
  const config = JSON.parse(await readFile(statePath, 'utf8'));
  if (!/^anonymous-[\w-]+$/.test(config.deploymentName) || config.ports?.cloud !== ports.cloud || config.ports?.site !== ports.site) throw new Error('Refusing to attach unexpected deployment state.');
  await writeFile(envPath, `CONVEX_DEPLOYMENT=anonymous:${config.deploymentName}\nVITE_CONVEX_URL=http://127.0.0.1:${ports.cloud}\nVITE_CONVEX_SITE_URL=http://127.0.0.1:${ports.site}\n`, { flag: 'wx', mode: 0o600 });
  console.log('PASS attached existing Saga Convex state without copying data.');
  process.exit(0);
}
process.umask(0o077);
console.log('Initializing a fresh anonymous local Convex deployment with the guarded Convex 1.50.0 CLI.');
console.log('CLI anonymous mode is explicitly forced with CONVEX_AGENT_MODE=anonymous and fixed loopback ports; cloud credentials and account HOME are unavailable.');
const child = spawn('bun', [
  cliPath, 'dev', '--once', '--local-cloud-port', String(ports.cloud), '--local-site-port', String(ports.site),
  '--typecheck', 'enable', '--codegen', 'enable',
], { cwd: root, env: localCliEnv(cacheHome), stdio: 'inherit', detached: true });
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => child.kill(signal));
const code = await new Promise<number>((resolveExit, reject) => {
  child.once('error', reject);
  child.once('exit', (status, signal) => resolveExit(status ?? (signal ? 1 : 0)));
});
// The CLI may exit before its backend workers. This group belongs only to the
// initializer, including on a successful --once run.
if (child.pid) {
  try { process.kill(-child.pid, 'SIGTERM'); } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
  }
  try { process.kill(-child.pid, 'SIGKILL'); } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
  }
}
if (code !== 0) throw new Error(`Convex anonymous local initializer failed with exit code ${code}.`);
if (!(await entry(envPath))?.isFile() || !(await entry(statePath))?.isFile()) throw new Error('Convex CLI exited without generating the required local state.');
console.log('PASS anonymous local configuration generated in this worktree.');

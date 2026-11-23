import { readFileSync, realpathSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';

const expectedVersion = '1.50.0';
const launchPatch = 'const commandArgs = [\n    "--interface",\n    "127.0.0.1",\n    "--port"';

export function libraryPorts(mode: string | undefined) {
  if (mode !== 'demo' && mode !== 'personal') throw new Error('Set SAGA_LIBRARY_MODE=demo or personal.');
  return mode === 'demo' ? { cloud: 3210, site: 3211 } : { cloud: 3220, site: 3221 };
}

export async function assertPortsFree(ports: { cloud: number; site: number }) {
  await Promise.all(Object.values(ports).map(port => new Promise<void>((done, fail) => {
    const probe = createServer().once('error', () => fail(new Error(`Refusing local startup: loopback port ${port} is unavailable.`)));
    probe.listen({ host: '127.0.0.1', port, exclusive: true }, () => probe.close(error => error ? fail(error) : done()));
  })));
}

export function localCliEnv(home: string) {
  return { PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: home, TMPDIR: process.env.TMPDIR ?? '/tmp',
    TERM: 'dumb', CI: '1', CONVEX_AGENT_MODE: 'anonymous' };
}

export function resolvePatchedConvexCli(workspaceRoot: string): string {
  const cliPath = realpathSync(resolve(workspaceRoot, 'node_modules/.bin/convex'));
  const packageRoot = resolve(dirname(cliPath), '..');
  if (resolve(packageRoot, 'bin/main.js') !== cliPath) {
    throw new Error('Refusing Convex startup: resolved executable is not the package bin/main.js.');
  }

  const packageJson = JSON.parse(readFileSync(resolve(packageRoot, 'package.json'), 'utf8')) as {
    name?: string;
    version?: string;
  };
  if (packageJson.name !== 'convex' || packageJson.version !== expectedVersion) {
    throw new Error(`Refusing Convex startup: expected convex@${expectedVersion}.`);
  }

  const main = readFileSync(cliPath, 'utf8');
  if (!main.includes('../dist/cli.bundle.cjs')) {
    throw new Error('Refusing Convex startup: package entrypoint does not load the expected CLI bundle.');
  }
  const bundle = readFileSync(resolve(packageRoot, 'dist/cli.bundle.cjs'), 'utf8');
  if (!bundle.includes(launchPatch)) {
    throw new Error('Refusing Convex startup: the invoked Convex CLI bundle lacks the verified loopback patch.');
  }
  return cliPath;
}

export function spawnPatchedConvex(
  workspaceRoot: string,
  args: string[],
  options: Parameters<typeof spawn>[2],
  spawnProcess: typeof spawn = spawn,
) {
  const cliPath = resolvePatchedConvexCli(workspaceRoot);
  return spawnProcess('bun', [cliPath, ...args], options);
}

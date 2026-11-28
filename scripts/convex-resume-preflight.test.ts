import { afterEach, expect, test } from 'bun:test';
import {
  chmodSync, copyFileSync, lstatSync, mkdirSync, mkdtempSync, readFileSync,
  readlinkSync, readdirSync, rmSync, writeFileSync,
} from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { parseResumeConfig } from './convex-resume-preflight';

const ports = { cloud: 3210, site: 3211 };
const testResults = resolve(import.meta.dir, '..', 'test-results');
let fixtureRoot: string | undefined;
afterEach(() => {
  if (fixtureRoot) rmSync(fixtureRoot, { recursive: true, force: true });
  fixtureRoot = undefined;
});

function inventory(root: string) {
  const entries: Record<string, string> = {};
  const visit = (directory: string, prefix = '') => {
    for (const name of readdirSync(directory).sort()) {
      const path = join(directory, name);
      const key = prefix ? `${prefix}/${name}` : name;
      const stat = lstatSync(path);
      if (stat.isSymbolicLink()) entries[key] = `link:${readlinkSync(path)}`;
      else if (stat.isDirectory()) {
        entries[key] = `dir:${stat.mode & 0o777}`;
        visit(path, key);
      } else if (stat.isFile()) entries[key] = `file:${stat.mode & 0o777}:${readFileSync(path).toString('hex')}`;
      else entries[key] = `other:${stat.mode & 0o777}`;
    }
  };
  visit(root);
  return entries;
}

test('validates anonymous deployment name and exact ports without accepting malformed shapes', () => {
  expect(parseResumeConfig(JSON.stringify({ deploymentName: 'anonymous-local_1', ports }), ports).deploymentName)
    .toBe('anonymous-local_1');
  expect(() => parseResumeConfig(JSON.stringify({ deploymentName: 'named-prod', ports }), ports))
    .toThrow('Refusing to attach unexpected deployment state.');
  expect(() => parseResumeConfig(JSON.stringify({ deploymentName: 'anonymous-local_1', ports: { cloud: 9999, site: 3211 } }), ports))
    .toThrow('Refusing to attach unexpected deployment state.');
  expect(() => parseResumeConfig(JSON.stringify({ deploymentName: 'anonymous-local_1', ports: { cloud: 3210, site: 9999 } }), ports))
    .toThrow('Refusing to attach unexpected deployment state.');
  expect(() => parseResumeConfig('{broken json', ports)).toThrow();
  expect(() => parseResumeConfig('null', ports)).toThrow();
  expect(() => parseResumeConfig('[]', ports)).toThrow();
  expect(() => parseResumeConfig(JSON.stringify({ deploymentName: 'anonymous-local_1' }), ports))
    .toThrow('Refusing to attach unexpected deployment state.');
});

test('actual resume initializer rejects malformed or unexpected configs before mutating source, state, or cache', () => {
  mkdirSync(testResults, { recursive: true, mode: 0o700 });
  fixtureRoot = mkdtempSync(join(testResults, 'saga-resume-preflight-'));
  chmodSync(fixtureRoot, 0o700);

  const cases = [
    ['malformed JSON', '{broken json', 'JSON Parse error'],
    ['unexpected deployment', JSON.stringify({ deploymentName: 'named-prod', ports }), 'Refusing to attach unexpected deployment state.'],
    ['wrong cloud port', JSON.stringify({ deploymentName: 'anonymous-fixture', ports: { cloud: 9999, site: 3211 } }), 'Refusing to attach unexpected deployment state.'],
    ['wrong site port', JSON.stringify({ deploymentName: 'anonymous-fixture', ports: { cloud: 3210, site: 9999 } }), 'Refusing to attach unexpected deployment state.'],
  ] as const;

  for (const [label, configText, expectedError] of cases) {
    const run = join(fixtureRoot, label.replace(/ /g, '-'));
    const source = join(run, 'source');
    const state = join(run, 'state');
    const cache = join(run, 'cache');
    const runnerHome = join(run, 'runner-home');
    for (const directory of [source, state, cache, runnerHome]) mkdirSync(directory, { recursive: true, mode: 0o700 });
    for (const directory of [source, state, cache, runnerHome]) chmodSync(directory, 0o700);

    copyFileSync(join(import.meta.dir, 'convex-initialize-local.ts'), join(source, 'convex-initialize-local.ts'));
    copyFileSync(join(import.meta.dir, 'convex-resume-preflight.ts'), join(source, 'convex-resume-preflight.ts'));
    writeFileSync(join(source, 'launcher-wrapper.ts'), `
import { mock } from 'bun:test';
mock.module('./convex-runtime', () => ({
  libraryPorts: (mode: string) => mode === 'demo' ? { cloud: 3210, site: 3211 } : { cloud: 3220, site: 3221 },
  assertPortsFree: async () => {},
  resolvePatchedConvexCli: () => ${JSON.stringify(join(source, 'not-run-cli'))},
  localCliEnv: () => ({}),
}));
process.argv = [process.argv[0], 'convex-initialize-local.ts', '--resume'];
await import('./convex-initialize-local.ts').catch((error) => {
  console.error(error?.stack ?? String(error));
  process.exitCode = 1;
});
`);
    const home = resolve(cache);
    writeFileSync(join(state, 'saga-local.json'), JSON.stringify({ mode: 'demo', home }));
    writeFileSync(join(state, 'config.json'), configText);
    writeFileSync(join(state, 'state-fixture.bin'), Buffer.from([0, 1, 0xff, 0x80]));
    writeFileSync(join(cache, 'cache-fixture.bin'), Buffer.from([0xfe, 0, 2, 0x7f]));
    for (const path of [
      join(state, 'saga-local.json'), join(state, 'config.json'), join(state, 'state-fixture.bin'),
      join(cache, 'cache-fixture.bin'), join(source, 'launcher-wrapper.ts'),
    ]) chmodSync(path, 0o600);

    const before = { source: inventory(source), state: inventory(state), cache: inventory(cache) };
    const result = spawnSync(process.execPath, ['run', 'launcher-wrapper.ts'], {
      cwd: source,
      encoding: 'utf8',
      timeout: 15_000,
      env: {
        PATH: process.env.PATH ?? '/usr/bin:/bin',
        HOME: runnerHome,
        TMPDIR: testResults,
        TERM: 'dumb',
        CI: '1',
        SAGA_CONVEX_STATE_DIR: state,
        SAGA_CONVEX_HOME: cache,
        SAGA_LIBRARY_MODE: 'demo',
      },
    });
    const after = { source: inventory(source), state: inventory(state), cache: inventory(cache) };
    expect(result.error, `${label}: subprocess launch error`).toBeUndefined();
    expect(result.status, `${label}: subprocess must exit, not time out`).not.toBeNull();
    expect(result.status, `${label}: initializer must refuse`).toBe(1);
    expect(result.stderr, `${label}: refusal must come from config validation`).toContain(expectedError);
    expect(after, `${label}: complete source/state/cache inventories`).toEqual(before);
    expect(Object.keys(after.source).some(path => path.startsWith('.convex')),
      `${label}: no Convex source state was created`).toBe(false);
  }
});

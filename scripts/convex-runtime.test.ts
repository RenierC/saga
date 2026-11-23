import { afterEach, expect, test } from 'bun:test';
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnPatchedConvex } from './convex-runtime';

let fixtureRoot: string | undefined;
afterEach(() => {
  if (fixtureRoot) rmSync(fixtureRoot, { recursive: true, force: true });
  fixtureRoot = undefined;
});

test('missing loopback patch is rejected before a Convex child can spawn', () => {
  fixtureRoot = mkdtempSync(join(tmpdir(), 'saga-convex-runtime-'));
  const packageRoot = join(fixtureRoot, 'node_modules', 'convex');
  mkdirSync(join(packageRoot, 'bin'), { recursive: true });
  mkdirSync(join(packageRoot, 'dist'), { recursive: true });
  mkdirSync(join(fixtureRoot, 'node_modules', '.bin'), { recursive: true });
  writeFileSync(join(packageRoot, 'package.json'), JSON.stringify({ name: 'convex', version: '1.50.0' }));
  writeFileSync(join(packageRoot, 'bin', 'main.js'), 'import("../dist/cli.bundle.cjs");');
  writeFileSync(join(packageRoot, 'dist', 'cli.bundle.cjs'), 'const commandArgs = ["--port"];');
  symlinkSync('../convex/bin/main.js', join(fixtureRoot, 'node_modules', '.bin', 'convex'));

  let spawned = false;
  const fakeSpawn = (() => { spawned = true; throw new Error('unexpected spawn'); }) as unknown as Parameters<typeof spawnPatchedConvex>[3];
  expect(() => spawnPatchedConvex(fixtureRoot!, ['dev'], {}, fakeSpawn)).toThrow('lacks the verified loopback patch');
  expect(spawned).toBe(false);
});

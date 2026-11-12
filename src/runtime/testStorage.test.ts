import { afterAll, expect, test } from 'bun:test'
import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dir, '../..')
const safetyRoot = path.join(root, 'test-results/test-storage-safety')
mkdirSync(safetyRoot, { recursive: true })
const owned = mkdtempSync(path.join(safetyRoot, 'probe-'))
const discovery = path.join(owned, 'discovery.test.ts')
const openProbe = path.join(owned, 'open.test.ts')
// The discovery/rejection probe can never import application or DB code.
writeFileSync(discovery, `import { expect, test } from 'bun:test'
test('preload discovery', () => {
  expect(process.env.SAGA_DB_PATH).toBe(process.env.PROBE_EXPECTED_PATH)
  console.log('DISCOVERY_ASSERTION_PASSED')
})\n`)
// The separate open probe fails closed before dynamically importing the DB.
writeFileSync(openProbe, `import { expect, test } from 'bun:test'
test('safe database import', async () => {
  const expected = process.env.PROBE_EXPECTED_PATH
  if (!expected || process.env.SAGA_DB_PATH !== expected || (expected !== ':memory:' && expected !== process.env.PROBE_OWNED_FILE)) throw new Error('Refusing unverified DB import')
  const { DB_PATH, sqlite } = await import(process.env.PROBE_DB_MODULE!)
  expect(DB_PATH).toBe(expected)
  const rows = sqlite.query('PRAGMA database_list').all() as Array<{ file: string }>
  expect(rows[0]?.file).toBe(expected === ':memory:' ? '' : expected)
  sqlite.close()
  console.log('SAFE_DB_IMPORT_PASSED')
})\n`)
afterAll(() => rmSync(owned, { recursive: true, force: true }))

async function probe(cwd: string, file: string, input: string | undefined, expected: string, ownedFile = '', cwdFlag = false) {
  const env: Record<string, string> = {
    PATH: process.env.PATH ?? '', PROBE_EXPECTED_PATH: expected,
    PROBE_OWNED_FILE: ownedFile, PROBE_DB_MODULE: path.join(root, 'src/db/index.ts'),
  }
  if (input !== undefined) env.SAGA_DB_PATH = input
  const child = Bun.spawn([process.execPath, 'test', '--no-env-file', ...(cwdFlag ? ['--cwd', cwd] : []), file], { cwd: cwdFlag ? root : cwd, env, stdout: 'pipe', stderr: 'pipe' })
  const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
  return { stdout, stderr, code }
}

for (const [name, cwd, cwdFlag] of [['root', root, false], ['API workspace', path.join(root, 'src/api'), false], ['API --cwd', path.join(root, 'src/api'), true]] as const) {
  test(`${name}: config defaults unset storage to memory and preserves explicit memory`, async () => {
    for (const input of [undefined, ':memory:']) {
      const result = await probe(cwd, discovery, input, ':memory:', '', cwdFlag)
      expect(result.code, result.stderr).toBe(0)
      expect(result.stdout).toContain('DISCOVERY_ASSERTION_PASSED')
    }
    const result = await probe(cwd, openProbe, ':memory:', ':memory:', '', cwdFlag)
    expect(result.code, result.stderr).toBe(0)
    expect(result.stdout).toContain('SAFE_DB_IMPORT_PASSED')
  })

  test(`${name}: accepts and opens an owned file; rejects an outside path without importing DB`, async () => {
    const fixture = path.join(owned, `${name.replace(/ /g, '-')}.sqlite`)
    const discovered = await probe(cwd, discovery, fixture, fixture, '', cwdFlag)
    expect(discovered.code, discovered.stderr).toBe(0)
    expect(discovered.stdout).toContain('DISCOVERY_ASSERTION_PASSED')
    const opened = await probe(cwd, openProbe, fixture, fixture, fixture, cwdFlag)
    expect(opened.code, opened.stderr).toBe(0)
    expect(opened.stdout).toContain('SAFE_DB_IMPORT_PASSED')
    expect(existsSync(fixture)).toBe(true)
    const outside = path.join(root, `synthetic-test-storage-${crypto.randomUUID()}.sqlite`)
    const rejected = await probe(cwd, discovery, outside, outside, '', cwdFlag)
    expect(rejected.code).not.toBe(0)
    expect(rejected.stderr).toContain('Test database must be')
    expect(rejected.stdout).not.toContain('DISCOVERY_ASSERTION_PASSED')
    expect(existsSync(outside)).toBe(false)
  })
}

test('the DB-opening probe fails closed if its path assertion does not match', async () => {
  const fixture = path.join(owned, 'must-not-open.sqlite')
  const result = await probe(root, openProbe, ':memory:', fixture, fixture)
  expect(result.code).not.toBe(0)
  expect(result.stderr).toContain('Refusing unverified DB import')
  expect(result.stdout).not.toContain('SAFE_DB_IMPORT_PASSED')
  expect(existsSync(fixture)).toBe(false)
})

test('rejects symlinked files and directories, hardlinks and sidecars without touching their sentinel', async () => {
  const original = path.join(owned, 'sentinel'); writeFileSync(original, 'unchanged')
  const sym = path.join(owned, 'link.sqlite'); symlinkSync(original, sym)
  const hard = path.join(owned, 'hard.sqlite'); linkSync(original, hard)
  const dirLink = path.join(owned, 'link-dir'); symlinkSync(owned, dirLink)
  const sidecar = path.join(owned, 'sidecar.sqlite'); linkSync(original, sidecar + '-wal')
  for (const target of [sym, hard, path.join(dirLink, 'new.sqlite'), sidecar]) {
    const rejected = await probe(root, discovery, target, target)
    expect(rejected.code).not.toBe(0)
    expect(rejected.stderr).toContain('Unsafe test database path')
    expect(rejected.stdout).not.toContain('DISCOVERY_ASSERTION_PASSED')
    expect(readFileSync(original, 'utf8')).toBe('unchanged')
  }
})

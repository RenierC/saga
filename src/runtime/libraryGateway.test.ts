import { afterEach, expect, test } from 'bun:test'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, linkSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assertFixedDatabaseSafe, resolveLibrary, stopOwnedProcess } from './libraryGateway'

const tempDirs: string[] = []
function temp() { const p = mkdtempSync(join(tmpdir(), 'saga-runtime-test-')); tempDirs.push(p); return p }
afterEach(() => { for (const p of tempDirs.splice(0)) rmSync(p, { recursive: true, force: true }) })

test('forced termination waits until the owned process exits', async () => {
  const child = Bun.spawn(['bun', '-e', "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000)"], { env: { PATH: Bun.env.PATH ?? '', HOME: Bun.env.HOME ?? '', TMPDIR: Bun.env.TMPDIR ?? '/tmp', TERM: Bun.env.TERM ?? 'xterm' }, stdout: 'ignore', stderr: 'ignore' })
  await Bun.sleep(50)
  await stopOwnedProcess(child, 30)
  expect(await child.exited).not.toBe(0)
}, 5000)

test('rejects unknown and malformed library identifiers', () => {
  expect(() => resolveLibrary('other')).toThrow()
  expect(() => resolveLibrary('../personal')).toThrow()
})

test('fixed database guard rejects symlink and hardlink paths', () => {
  const dir = temp(); const db = join(dir, 'demo.sqlite'); writeFileSync(db, 'owned')
  expect(() => assertFixedDatabaseSafe(db, dir, 'demo.sqlite')).not.toThrow()
  const sym = join(dir, 'sym.sqlite'); symlinkSync(db, sym)
  const hard = join(dir, 'hard.sqlite'); linkSync(db, hard)
  expect(() => assertFixedDatabaseSafe(sym, dir, 'demo.sqlite')).toThrow()
  expect(() => assertFixedDatabaseSafe(hard, dir, 'demo.sqlite')).toThrow()
  expect(() => assertFixedDatabaseSafe(join(dir, 'else.sqlite'), dir, 'demo.sqlite')).toThrow()
})

test('accepts only fixed database basename beneath a real root', () => {
  const dir = temp(); mkdirSync(join(dir, 'nested'))
  expect(() => assertFixedDatabaseSafe(join(dir, 'demo.sqlite'), dir, 'demo.sqlite')).not.toThrow()
  expect(() => assertFixedDatabaseSafe(join(dir, 'nested', 'demo.sqlite'), dir, 'demo.sqlite')).toThrow()
})

import { describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Database } from 'bun:sqlite'
import { validateDatabaseSchema } from './schemaValidation'

describe('personal schema preflight', () => {
  test('fails closed for an incomplete database without writing migrations', () => {
    const dir = mkdtempSync(join(tmpdir(), 'saga-schema-'))
    const path = join(dir, 'db.sqlite')
    try {
      const sqlite = new Database(path)
      sqlite.exec('CREATE TABLE items (id TEXT)')
      sqlite.close()
      expect(() => validateDatabaseSchema(path)).toThrow(/schema mismatch/)
      const check = new Database(path, { readonly: true })
      expect(check.query("SELECT name FROM sqlite_master WHERE type='table' AND name='user_settings'").get()).toBeNull()
      check.close()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

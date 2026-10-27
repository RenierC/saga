import { ensureDatabaseReady } from './index'

if (!Bun.env.SAGA_DB_PATH || !Bun.env.SAGA_DB_PATH.startsWith('/')) {
  throw new Error('explicit absolute SAGA_DB_PATH is required for migration')
}

console.log('[migrate] Running migrations...')
ensureDatabaseReady()
console.log('[migrate] Done.')

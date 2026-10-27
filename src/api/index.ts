/**
 * Saga API — Hono router
 * phase 2: route modules co-located by domain under src/api/routes/
 */
import { ensureDatabaseReady } from '../db'
import { PORT } from './shared/server'
import { createApp } from './app'

ensureDatabaseReady()

export default {
  hostname: '127.0.0.1',
  port: PORT,
  fetch: createApp({ runtimeChildCapability: Bun.env.SAGA_RUNTIME_CHILD_CAPABILITY }).fetch,
}

import path from 'node:path'
import { runGateway } from '../src/runtime/libraryGateway'

const webPort = Number(Bun.env.SAGA_E2E_WEB_PORT ?? 33004)
const instance = await runGateway({
  host: '127.0.0.1',
  port: Number(Bun.env.SAGA_E2E_GATEWAY_PORT ?? 33190),
  demoPort: Number(Bun.env.SAGA_E2E_DEMO_PORT ?? 33191),
  personalPort: Number(Bun.env.SAGA_E2E_PERSONAL_PORT ?? 33192),
  dataRoot: path.resolve('test-results/saga-playwright-gateway'),
  webOrigins: [`http://127.0.0.1:${webPort}`],
  // A trusted, server-owned test entry only; the public gateway has no HTTP
  // route or client-controlled way to select an API executable.
  apiEntry: 'e2e/api-server.ts',
})
const shutdown = () => { void instance.stop().then(() => process.exit(0)) }
process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)

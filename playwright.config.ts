import { defineConfig, devices } from '@playwright/test'
import path from 'node:path'

const gatewayPort = Number(process.env.SAGA_E2E_GATEWAY_PORT ?? 33190)
const demoPort = Number(process.env.SAGA_E2E_DEMO_PORT ?? 33191)
const personalPort = Number(process.env.SAGA_E2E_PERSONAL_PORT ?? 33192)
const webPort = Number(process.env.SAGA_E2E_WEB_PORT ?? 33004)
const safeEnv = {
  PATH: process.env.PATH ?? '',
  HOME: process.env.HOME ?? '',
  TMPDIR: process.env.TMPDIR ?? '/tmp',
  TERM: process.env.TERM ?? 'xterm',
  SAGA_E2E_GATEWAY_PORT: String(gatewayPort),
  SAGA_E2E_DEMO_PORT: String(demoPort),
  SAGA_E2E_PERSONAL_PORT: String(personalPort),
  SAGA_E2E_WEB_PORT: String(webPort),
}

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: 'line',
  outputDir: 'test-results/playwright',
  globalTeardown: './e2e/global-teardown.ts',
  use: {
    baseURL: `http://127.0.0.1:${webPort}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
    ...devices['Desktop Chrome'],
  },
  webServer: [
    {
      command: 'bun e2e/gateway-server.ts',
      cwd: process.cwd(),
      url: `http://127.0.0.1:${gatewayPort}/api/libraries`,
      timeout: 30_000,
      reuseExistingServer: false,
      env: safeEnv,
    },
    {
      command: `bunx --bun vite --host 127.0.0.1 --port ${webPort} --config ../../vite.config.ts`,
      cwd: path.resolve('src/web'),
      url: `http://127.0.0.1:${webPort}/`,
      timeout: 30_000,
      reuseExistingServer: false,
      env: { ...safeEnv, SAGA_API_PORT: String(gatewayPort), SAGA_WEB_PORT: String(webPort) },
    },
  ],
})

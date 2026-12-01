import { defineConfig } from '@playwright/test'
import { ports } from './e2e/ports'

// One smoke of the milestone 2 scenario. It runs its own throwaway stack (fresh data directory, its own
// ports), so it never touches the library a `bun dev` on the default ports is serving.
const dataRoot = '.saga-e2e'
const baseURL = `http://127.0.0.1:${ports.web}`

export default defineConfig({
  testDir: 'e2e',
  timeout: 120_000,
  expect: { timeout: 15_000 },
  workers: 1,
  reporter: 'list',
  use: { baseURL, trace: 'retain-on-failure' },
  webServer: {
    command: `rm -rf ${dataRoot} && SAGA_DATA_ROOT=${dataRoot} SAGA_WEB_PORT=${ports.web} SAGA_CLOUD_PORT=${ports.cloud} SAGA_SITE_PORT=${ports.site} bun dev`,
    url: baseURL,
    // Vite answers long before Convex has pushed functions (about a minute on a fresh library); the smoke
    // waits for a real query to succeed before it starts (e2e/smoke.spec.ts).
    reuseExistingServer: false,
    // `bun dev` stops its Convex and Vite children on SIGTERM; a SIGKILL would orphan them.
    gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
    timeout: 300_000,
  },
})

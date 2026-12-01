import { defineConfig } from '@playwright/test'

// One smoke of the milestone 2 scenario against a running `bun dev` (started here if none is up).
export default defineConfig({
  testDir: 'e2e',
  timeout: 120_000,
  expect: { timeout: 15_000 },
  workers: 1,
  reporter: 'list',
  use: { baseURL: 'http://127.0.0.1:34391', trace: 'retain-on-failure' },
  webServer: { command: 'bun dev', url: 'http://127.0.0.1:34391', reuseExistingServer: true, timeout: 240_000 },
})

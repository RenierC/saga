import { describe, expect, test } from 'bun:test'
import { assertDemoEndpoint, openDemoTarget } from './convex-demo-target'

describe('explicit local demo operator target', () => {
  test('accepts only the fixed local demo URL', () => {
    expect(() => assertDemoEndpoint('http://127.0.0.1:3210')).not.toThrow()
    for (const url of ['http://127.0.0.1:3220', 'https://example.convex.cloud', 'http://localhost:3210', 'http://127.0.0.1:3210/', 'http://user:password@127.0.0.1:3210', 'http://127.0.0.1:3210?target=personal']) {
      expect(() => assertDemoEndpoint(url)).toThrow()
    }
  })
  test('refuses a relative source before reading runtime material', async () => {
    await expect(openDemoTarget('.', 'http://127.0.0.1:3210')).rejects.toThrow('canonical absolute path')
  })
  test('refuses a personal URL before inspecting any source', async () => {
    await expect(openDemoTarget('/nonexistent/operator-test', 'http://127.0.0.1:3220')).rejects.toThrow('refusing other targets')
  })
})

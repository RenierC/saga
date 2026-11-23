import { expect, test, vi } from 'vitest'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'

const fixtures = vi.hoisted(() => ({ status: 200, type: 'image/jpeg', length: '', body: Buffer.from('image'), requestOptions: null as unknown, pinned: null as unknown, response: null as unknown, requestDestroyed: false, streaming: false, answers: [{ address: '8.8.8.8', family: 4 }] }))
vi.mock('node:dns/promises', () => ({ lookup: vi.fn(async () => fixtures.answers) }))
vi.mock('node:https', () => ({
  request: (_url: URL, options: { lookup: (...args: any[]) => void }, receive: (response: any) => void) => {
    fixtures.requestOptions = options
    options.lookup('irrelevant', { family: 4 }, (_error: unknown, address: string, family: number) => { fixtures.pinned = { address, family } })
    const req = new EventEmitter() as EventEmitter & { end: () => void; destroy: () => void }
    req.destroy = () => { fixtures.requestDestroyed = true; req.emit('error', new Error('destroyed')) }
    req.end = () => queueMicrotask(() => {
      const response = new PassThrough() as PassThrough & { statusCode: number; headers: Record<string, string> }
      fixtures.response = response
      response.statusCode = fixtures.status
      response.headers = { 'content-type': fixtures.type, ...(fixtures.length ? { 'content-length': fixtures.length } : {}) }
      receive(response)
      if (!fixtures.streaming) response.end(fixtures.body)
    })
    return req
  },
}))
import { fetchRemoteImage } from './animeRemoteImage'

test('network layer pins DNS result into HTTPS and rejects redirects, type and oversized replies', async () => {
  expect(await fetchRemoteImage('https://example.test/cover.jpg')).toEqual(new Uint8Array(fixtures.body))
  expect(fixtures.pinned).toEqual({ address: '8.8.8.8', family: 4 })
  expect(fixtures.requestOptions).toMatchObject({ family: 4, timeout: 8000 })
  fixtures.status = 302; fixtures.streaming = true; fixtures.requestDestroyed = false
  await expect(fetchRemoteImage('https://example.test/cover.jpg')).rejects.toThrow('redirect')
  expect((fixtures.response as PassThrough).destroyed).toBe(true)
  expect(fixtures.requestDestroyed).toBe(true)
  fixtures.streaming = false
  fixtures.status = 200; fixtures.type = 'text/html'
  await expect(fetchRemoteImage('https://example.test/cover.jpg')).rejects.toThrow('supported image')
  fixtures.type = 'image/jpeg'; fixtures.length = String(8 * 1024 * 1024 + 1)
  await expect(fetchRemoteImage('https://example.test/cover.jpg')).rejects.toThrow('download limit')
  fixtures.length = ''; fixtures.answers = [{ address: '8.8.8.8', family: 4 }, { address: '127.0.0.1', family: 4 }]
  await expect(fetchRemoteImage('https://example.test/cover.jpg')).rejects.toThrow('public addresses')
})

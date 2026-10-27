import { describe, expect, test } from 'bun:test'
import { deflateSync } from 'node:zlib'
import { SteamStoreService } from './services/steamStoreService'

function png(width: number, height: number): Response {

  const crc = (bytes: Uint8Array) => {
    let value = 0xffffffff
    for (const byte of bytes) {
      value ^= byte
      for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0)
    }
    return (value ^ 0xffffffff) >>> 0
  }
  const chunk = (type: string, data: Uint8Array) => {
    const bytes = new Uint8Array(data.length + 12)
    const view = new DataView(bytes.buffer)
    view.setUint32(0, data.length)
    bytes.set(new TextEncoder().encode(type), 4)
    bytes.set(data, 8)
    view.setUint32(8 + data.length, crc(bytes.subarray(4, 8 + data.length)))
    return bytes
  }
  const header = new Uint8Array(13)
  const headerView = new DataView(header.buffer)
  headerView.setUint32(0, width); headerView.setUint32(4, height)
  header.set([8, 2, 0, 0, 0], 8)
  const row = new Uint8Array(width * 3 + 1)
  const raw = new Uint8Array(row.length * height)
  for (let y = 0; y < height; y++) raw.set(row, y * row.length)
  const chunks = [new Uint8Array([137,80,78,71,13,10,26,10]), chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', new Uint8Array())]
  return new Response(Buffer.concat(chunks), { headers: { 'content-type': 'image/png' } })
}

const portraitUrl = 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1145360/library_600x900.jpg'

describe('Steam selected-ID portrait lookup', () => {
  test('adopts verified portrait by selected app ID, bounds the read and caches it', async () => {
    let calls = 0
    const service = new SteamStoreService(async (input, init) => {
      calls++
      expect(String(input)).toBe(portraitUrl)
      expect(new Headers(init?.headers).get('range')).toBe('bytes=0-65535')
      expect(init?.redirect).toBe('manual')
      return png(600, 900)
    })
    expect(await service.fetchPortraitById('1145360')).toEqual({ url: portraitUrl, width: 600, height: 900 })
    expect(await service.fetchPortraitById('1145360')).toEqual({ url: portraitUrl, width: 600, height: 900 })
    expect(calls).toBe(1)
  })

  test('returns confirmed missing and valid nonportrait candidates as absence', async () => {
    for (const response of [new Response(null, { status: 404 }), new Response(null, { status: 410 }), png(900, 600)]) {
      const service = new SteamStoreService(async () => response)
      expect(await service.fetchPortraitById('1145360')).toBeNull()
    }
  })

  test('rejects malformed image data and unexpected non-image response bodies', async () => {
    for (const response of [new Response('bad', { headers: { 'content-type': 'image/png' } }), new Response('no', { headers: { 'content-type': 'text/html' } })]) {
      const service = new SteamStoreService(async () => response)
      await expect(service.fetchPortraitById('1145360')).rejects.toThrow()
    }
  })

  test('honors 429 cooldown without retrying and does not cache failures', async () => {
    let calls = 0
    const service = new SteamStoreService(async () => { calls++; return new Response('', { status: 429, headers: { 'retry-after': '30' } }) }, async () => {}, 1000, () => 10)
    await expect(service.fetchPortraitById('1145360')).rejects.toThrow()
    await expect(service.fetchPortraitById('1145360')).rejects.toThrow()
    expect(calls).toBe(1)
  })

  test.each([
    ['server error', () => new Response('', { status: 503 })],
    ['unexpected redirect', () => new Response(null, { status: 302, headers: { location: portraitUrl } })],
    ['invalid image body', () => new Response('not an image', { headers: { 'content-type': 'image/png' } })],
  ])('does not classify %s as confirmed absence and permits a later recovery', async (_label, response) => {
    let calls = 0
    const service = new SteamStoreService(async () => { calls++; return calls === 1 ? response() : png(600, 900) }, async () => {}, 1000, () => 10)
    await expect(service.fetchPortraitById('1145360')).rejects.toThrow()
    expect(await service.fetchPortraitById('1145360')).toEqual({ url: portraitUrl, width: 600, height: 900 })
    expect(calls).toBe(2)
  })

  test('refuses to read more than the bounded body prefix', async () => {
    let read = 0
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) { controller.enqueue(new Uint8Array(16_384)); read += 16_384 },
      cancel() {},
    }, { highWaterMark: 0 })
    const response = new Response(stream, { headers: { 'content-type': 'image/jpeg' } })
    const service = new SteamStoreService(async () => response)
    await expect(service.fetchPortraitById('1145360')).rejects.toThrow()
    expect(read).toBeLessThanOrEqual(65_536)
  })
})

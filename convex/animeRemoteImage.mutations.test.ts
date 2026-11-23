import { afterEach, expect, test, vi } from 'vitest'
import sharp from 'sharp'
import { fetchRemoteImage, normalizeRemoteImage, publicAddress } from './animeRemoteImage'

const jpeg = async () => new Uint8Array(await sharp({ create: { width: 4, height: 4, channels: 3, background: '#b98325' } }).jpeg().toBuffer())
const deps = (bytes: Uint8Array) => ({ resolve: vi.fn(async () => [{ address: '8.8.8.8', family: 4 }]), download: vi.fn(async () => bytes) })
afterEach(() => vi.restoreAllMocks())

test('rejects private, reserved, mixed-resolution and non-HTTPS destinations before fetching', async () => {
  for (const address of ['127.0.0.1', '10.0.0.1', '100.64.0.1', '169.254.1.1', '192.168.1.1', '198.18.0.1', '::1', 'fc00::1', '::ffff:127.0.0.1', '2001:db8::1']) expect(publicAddress(address)).toBe(false)
  expect(publicAddress('8.8.8.8')).toBe(true)
  expect(publicAddress('2606:4700:4700::1111')).toBe(true)
  const fetch = deps(await jpeg())
  for (const url of ['http://example.test/a', 'https://127.0.0.1/a', 'https://user:pass@example.test/a', 'https://example.test:444/a', 'https://example.test/a#hash']) await expect(fetchRemoteImage(url, fetch)).rejects.toThrow()
  const mixed = { ...fetch, resolve: vi.fn(async () => [{ address: '8.8.8.8', family: 4 }, { address: '10.0.0.1', family: 4 }]) }
  await expect(fetchRemoteImage('https://example.test/a', mixed)).rejects.toThrow('public addresses')
  expect(fetch.download).not.toHaveBeenCalled()
})

test('pins the validated DNS result for download and normalizes JPEG, PNG and WebP', async () => {
  for (const format of ['jpeg', 'png', 'webp'] as const) {
    const input = new Uint8Array(await sharp({ create: { width: 800, height: 600, channels: 3, background: '#b98325' } }).toFormat(format).toBuffer())
    const fetch = deps(input)
    const bytes = await fetchRemoteImage('https://example.test/art', fetch)
    expect(fetch.download).toHaveBeenCalledWith(expect.objectContaining({ hostname: 'example.test' }), { address: '8.8.8.8', family: 4 })
    const image = await normalizeRemoteImage(bytes)
    expect((await sharp(image.detail).metadata()).format).toBe('jpeg')
    expect((await sharp(image.gallery).metadata()).width).toBe(320)
    expect(image.detail.byteLength).toBeLessThanOrEqual(700 * 1024)
    expect(image.gallery.byteLength).toBeLessThanOrEqual(100 * 1024)
  }
})

test('rejects empty, oversized, malformed and decompression-bomb images', async () => {
  await expect(fetchRemoteImage('https://example.test/a', deps(new Uint8Array()))).rejects.toThrow()
  await expect(fetchRemoteImage('https://example.test/a', deps(new Uint8Array(8 * 1024 * 1024 + 1)))).rejects.toThrow()
  await expect(normalizeRemoteImage(new Uint8Array([0xff, 0xd8, 0xff, 0, 1, 2, 3, 4, 5, 6, 7, 8]))).rejects.toThrow()
  const big = await sharp({ create: { width: 5000, height: 4001, channels: 3, background: '#111111' } }).png().toBuffer()
  await expect(normalizeRemoteImage(new Uint8Array(big))).rejects.toThrow()
})

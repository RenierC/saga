import { describe, expect, test } from 'bun:test'
import * as jpeg from 'jpeg-js'
import { normalizeJpegCover, COVER_LIMITS } from '../convex/coverImage'
import { fetchOpenLibraryCover, mayRetryProviderCover, OPEN_LIBRARY_COVER_MAX_BYTES, OPEN_LIBRARY_COVER_TIMEOUT_MS } from '../convex/providerCover'

function raster(width: number, height: number, rgb: [number, number, number] = [34, 89, 147]) {
  const data = new Uint8Array(width * height * 4)
  for (let i = 0; i < data.length; i += 4) { data[i] = rgb[0]; data[i + 1] = rgb[1]; data[i + 2] = rgb[2]; data[i + 3] = 255 }
  return new Uint8Array(jpeg.encode({ width, height, data }, 84).data)
}

function response(bytes: Uint8Array, status = 200, headers: Record<string, string> = {}) {
  const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
  return new Response(copy, { status, headers: { 'content-type': 'image/jpeg', ...headers } })
}

describe('managed JPEG cover processing', () => {
  test('decodes real portrait and landscape rasters and emits bounded aspect-preserving renditions', () => {
    for (const [width, height] of [[600, 900], [1200, 700]]) {
      const output = normalizeJpegCover(raster(width, height))
      expect(output.detail.width).toBeLessThanOrEqual(COVER_LIMITS.detailEdge)
      expect(output.detail.height).toBeLessThanOrEqual(COVER_LIMITS.detailEdge)
      expect(output.gallery.width).toBeLessThanOrEqual(COVER_LIMITS.galleryEdge)
      expect(output.gallery.height).toBeLessThanOrEqual(COVER_LIMITS.galleryEdge)
      expect(output.detail.bytes.byteLength).toBeLessThanOrEqual(COVER_LIMITS.detailBytes)
      expect(output.gallery.bytes.byteLength).toBeLessThanOrEqual(COVER_LIMITS.galleryBytes)
      expect(output.detail.width / output.detail.height).toBeCloseTo(width / height, 2)
      const decoded = jpeg.decode(output.detail.bytes, { useTArray: true })
      expect([decoded.width, decoded.height]).toEqual([output.detail.width, output.detail.height])
    }
  })

  test('rejects invalid containers, oversized input bytes and JPEG dimensions beyond the pixel bound', () => {
    expect(() => normalizeJpegCover(Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]))).toThrow('valid decodable JPEG')
    expect(() => normalizeJpegCover(new Uint8Array(COVER_LIMITS.inputBytes + 1))).toThrow('700 KiB')
    const largeHeader = Uint8Array.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x08, 0x34, 0x10, 0x27, 0x03, 0x01, 0x11, 0, 0x02, 0x11, 0, 0x03, 0x11, 0, 0xff, 0xd9])
    expect(() => normalizeJpegCover(largeHeader)).toThrow()
  })
})

describe('selected Open Library cover fetch boundary', () => {
  const bytes = raster(48, 72)

  test('requests only the selected numeric cover id, with a fixed endpoint, timeout, and controlled redirect policy', async () => {
    let requested = ''
    let options: RequestInit | undefined
    const found = await fetchOpenLibraryCover('712345', async (input, init) => {
      requested = String(input); options = init
      return response(bytes)
    })
    const url = new URL(requested)
    expect(url.origin).toBe('https://covers.openlibrary.org')
    expect(url.pathname).toBe('/b/id/712345-L.jpg')
    expect(url.searchParams.get('default')).toBe('false')
    expect(options?.redirect).toBe('manual')
    expect(options?.signal).toBeInstanceOf(AbortSignal)
    expect(OPEN_LIBRARY_COVER_TIMEOUT_MS).toBe(6_000)
    expect(found).toEqual(bytes)
    await expect(fetchOpenLibraryCover('https://elsewhere.test/x', async () => response(bytes))).rejects.toThrow('identifier is invalid')
  })

  test('follows only the selected Open Library archive entry and its validated image mirror', async () => {
    const requested: string[] = []
    const redirects = [
      new Response(null, { status: 302, headers: { location: 'https://archive.org/download/l_covers_0010/l_covers_0010_61.zip/0010618463-L.jpg' } }),
      new Response(null, { status: 302, headers: { location: 'https://ia600404.us.archive.org/view_archive.php?archive=%2F33%2Fitems%2Fl_covers_0010%2Fl_covers_0010_61.zip&file=0010618463-L.jpg' } }),
      response(bytes),
    ]
    const fetched = await fetchOpenLibraryCover('10618463', async (input, init) => {
      requested.push(String(input))
      expect(init?.redirect).toBe(requested.length < 3 ? 'manual' : 'error')
      return redirects.shift()!
    })
    expect(requested.map((value) => new URL(value).hostname)).toEqual([
      'covers.openlibrary.org', 'archive.org', 'ia600404.us.archive.org',
    ])
    expect(fetched).toEqual(bytes)

    await expect(fetchOpenLibraryCover('10618463', async (_input, init) => {
      if (init?.redirect === 'manual') return new Response(null, { status: 302, headers: { location: 'https://archive.org/download/l_covers_0010/l_covers_0010_61.zip/0010618463-L.jpg' } })
      return new Response(null, { status: 302, headers: { location: 'https://untrusted.example/image.jpg' } })
    })).rejects.toThrow('mirror destination was not valid')
  })

  test('distinguishes confirmed absence from bounded transient failure and permits recovery', async () => {
    expect(await fetchOpenLibraryCover('9', async () => response(new Uint8Array(), 404))).toBeNull()
    let calls = 0
    const recovered = await fetchOpenLibraryCover('10', async () => {
      calls++
      if (calls === 1) throw new DOMException('timed out', 'TimeoutError')
      return response(bytes)
    }).catch(async () => await fetchOpenLibraryCover('10', async () => response(bytes)))
    expect(calls).toBe(1)
    expect(recovered).toEqual(bytes)
  })

  test('rejects oversized provider bodies without accepting a plausible header or response metadata', async () => {
    await expect(fetchOpenLibraryCover('11', async () => response(bytes, 200, { 'content-length': String(OPEN_LIBRARY_COVER_MAX_BYTES + 1) })))
      .rejects.toThrow('8 MiB')
    await expect(fetchOpenLibraryCover('12', async () => response(bytes, 302))).rejects.toThrow('redirect omitted its destination')
  })

  test('permits one explicit transient retry after the initial provider attempt', () => {
    expect(mayRetryProviderCover('failed', 0)).toBe(true)
    expect(mayRetryProviderCover('failed', 1)).toBe(false)
    expect(mayRetryProviderCover('ready', 0)).toBe(false)
    expect(mayRetryProviderCover('absent', 0)).toBe(false)
  })
})

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { normalizeCoverFile } from './localCover'

beforeEach(() => {
  vi.restoreAllMocks()
  vi.stubGlobal('Image', class {
    naturalWidth = 4000
    naturalHeight = 2000
    onload: (() => void) | null = null
    onerror: (() => void) | null = null
    set src(_value: string) { queueMicrotask(() => this.onload?.()) }
  })
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:cover')
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: vi.fn() } as unknown as CanvasRenderingContext2D)
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(callback => callback(new Blob(['webp-data'], { type: 'image/webp' })))
  vi.stubGlobal('FileReader', class {
    result: string | ArrayBuffer | null = 'data:image/webp;base64,d2VicA=='
    onload: (() => void) | null = null
    onerror: (() => void) | null = null
    readAsDataURL() { queueMicrotask(() => this.onload?.()) }
  })
})

describe('normalizeCoverFile', () => {
  it.each(['image/png', 'image/jpeg', 'image/webp'] as const)('decodes %s and emits size-bounded WebP bytes', async mimeType => {
    const nativeCreate = document.createElement.bind(document)
    const canvases: HTMLCanvasElement[] = []
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string, options?: ElementCreationOptions) => {
      const element = nativeCreate(tag, options)
      if (tag === 'canvas') canvases.push(element as HTMLCanvasElement)
      return element
    }) as typeof document.createElement)
    const result = await normalizeCoverFile(new File(['pixels'], `cover.${mimeType.split('/')[1]}`, { type: mimeType }))
    expect(result).toEqual({ mimeType: 'image/webp', dataBase64: 'd2VicA==' })
    expect(canvases[0]?.width).toBe(1600)
    expect(canvases[0]?.height).toBe(800)
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:cover')
  })

  it('rejects SVG and unsupported formats without attempting decode', async () => {
    await expect(normalizeCoverFile(new File(['<svg/>'], 'cover.svg', { type: 'image/svg+xml' }))).rejects.toThrow(/PNG, JPEG, or WebP/)
    expect(URL.createObjectURL).not.toHaveBeenCalled()
  })

  it('rejects oversized input and excessive pixel counts with useful feedback', async () => {
    const oversized = new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'big.png', { type: 'image/png' })
    await expect(normalizeCoverFile(oversized)).rejects.toThrow(/10 MiB/)
    vi.stubGlobal('Image', class {
      naturalWidth = 9000; naturalHeight = 9000; onload: (() => void) | null = null; onerror: (() => void) | null = null
      set src(_value: string) { queueMicrotask(() => this.onload?.()) }
    })
    await expect(normalizeCoverFile(new File(['image'], 'huge.png', { type: 'image/png' }))).rejects.toThrow(/dimensions are too large/)
  })

  it('rejects malformed image containers and revokes the temporary object URL', async () => {
    vi.stubGlobal('Image', class {
      naturalWidth = 0; naturalHeight = 0; onload: (() => void) | null = null; onerror: (() => void) | null = null
      set src(_value: string) { queueMicrotask(() => this.onerror?.()) }
    })
    await expect(normalizeCoverFile(new File(['bad'], 'cover.webp', { type: 'image/webp' }))).rejects.toThrow(/valid image/)
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:cover')
  })
})

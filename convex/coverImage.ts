import * as jpeg from 'jpeg-js'

export const COVER_LIMITS = {
  inputBytes: 700 * 1024,
  decodedPixels: 20_000_000,
  detailEdge: 1280,
  detailBytes: 700 * 1024,
  galleryEdge: 320,
  galleryBytes: 100 * 1024,
} as const

export type CoverRendition = { bytes: Uint8Array; width: number; height: number }
export type ManagedCover = { detail: CoverRendition; gallery: CoverRendition }

function resizeRgba(source: Uint8Array, sw: number, sh: number, width: number, height: number) {
  const target = new Uint8Array(width * height * 4)
  const scaleX = sw / width
  const scaleY = sh / height
  for (let y = 0; y < height; y++) {
    const sy = (y + 0.5) * scaleY - 0.5
    const y0 = Math.max(0, Math.floor(sy))
    const y1 = Math.min(sh - 1, y0 + 1)
    const fy = Math.max(0, sy - y0)
    for (let x = 0; x < width; x++) {
      const sx = (x + 0.5) * scaleX - 0.5
      const x0 = Math.max(0, Math.floor(sx))
      const x1 = Math.min(sw - 1, x0 + 1)
      const fx = Math.max(0, sx - x0)
      const dst = (y * width + x) * 4
      const a = (y0 * sw + x0) * 4
      const b = (y0 * sw + x1) * 4
      const c = (y1 * sw + x0) * 4
      const d = (y1 * sw + x1) * 4
      for (let channel = 0; channel < 3; channel++) {
        const top = source[a + channel]! * (1 - fx) + source[b + channel]! * fx
        const bottom = source[c + channel]! * (1 - fx) + source[d + channel]! * fx
        target[dst + channel] = Math.round(top * (1 - fy) + bottom * fy)
      }
      target[dst + 3] = 255
    }
  }
  return target
}

function encode(rgba: Uint8Array, width: number, height: number, maximum: number): CoverRendition {
  const encoded = jpeg.encode({ data: rgba, width, height }, 82).data
  if (encoded.byteLength > maximum) throw new Error('Cover could not be reduced within the storage budget. Choose a simpler image.')
  return { bytes: new Uint8Array(encoded), width, height }
}

export function validateCoverInputLength(length: number, maxInputBytes = COVER_LIMITS.inputBytes) {
  if (length === 0 || length > maxInputBytes) throw new Error(`Cover input must be non-empty and no larger than ${Math.floor(maxInputBytes / 1024)} KiB.`)
}

export function normalizeJpegCover(input: Uint8Array, maxInputBytes = COVER_LIMITS.inputBytes): ManagedCover {
  validateCoverInputLength(input.byteLength, maxInputBytes)
  let decoded: { width: number; height: number; data: Uint8Array }
  try {
    decoded = jpeg.decode(input, { useTArray: true, maxResolutionInMP: 20, maxMemoryUsageInMB: 112 })
  } catch {
    throw new Error('Cover is not a valid decodable JPEG image.')
  }
  const { width: sourceWidth, height: sourceHeight, data } = decoded
  if (!sourceWidth || !sourceHeight || sourceWidth * sourceHeight > COVER_LIMITS.decodedPixels) throw new Error('Cover dimensions exceed the 20 megapixel limit.')
  const detailScale = Math.min(1, COVER_LIMITS.detailEdge / Math.max(sourceWidth, sourceHeight))
  const detailWidth = Math.max(1, Math.round(sourceWidth * detailScale))
  const detailHeight = Math.max(1, Math.round(sourceHeight * detailScale))
  const detailRgba = resizeRgba(data, sourceWidth, sourceHeight, detailWidth, detailHeight)
  const detail = encode(detailRgba, detailWidth, detailHeight, COVER_LIMITS.detailBytes)
  const galleryScale = Math.min(1, COVER_LIMITS.galleryEdge / Math.max(sourceWidth, sourceHeight))
  const galleryWidth = Math.max(1, Math.round(sourceWidth * galleryScale))
  const galleryHeight = Math.max(1, Math.round(sourceHeight * galleryScale))
  const galleryRgba = resizeRgba(data, sourceWidth, sourceHeight, galleryWidth, galleryHeight)
  const gallery = encode(galleryRgba, galleryWidth, galleryHeight, COVER_LIMITS.galleryBytes)
  return { detail, gallery }
}

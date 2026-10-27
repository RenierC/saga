import { createHash } from 'node:crypto'

export const MAX_LOCAL_COVER_BYTES = 2 * 1024 * 1024
export const MAX_LOCAL_COVER_BASE64 = Math.ceil(MAX_LOCAL_COVER_BYTES / 3) * 4
export const MAX_MUTATION_JSON_BYTES = 3 * 1024 * 1024

export type LocalCoverMimeType = 'image/png' | 'image/jpeg' | 'image/webp'
export type DecodedLocalCover = { mimeType: LocalCoverMimeType; bytes: Buffer; digest: string }

export class LocalCoverValidationError extends Error {}

function pngCrc32(bytes: Buffer, start: number, end: number): number {
  let crc = 0xffffffff
  for (let index = start; index < end; index++) {
    crc ^= bytes[index]!
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function isPng(bytes: Buffer): boolean {
  if (bytes.length < 45 || !bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return false
  let offset = 8
  let sawHeader = false
  let sawData = false
  let sawEnd = false
  while (offset < bytes.length) {
    if (offset + 12 > bytes.length) return false
    const size = bytes.readUInt32BE(offset)
    const chunkEnd = offset + size + 12
    if (chunkEnd > bytes.length) return false
    const kind = bytes.toString('ascii', offset + 4, offset + 8)
    if (bytes.readUInt32BE(offset + 8 + size) !== pngCrc32(bytes, offset + 4, offset + 8 + size)) return false
    if (!sawHeader) {
      if (kind !== 'IHDR' || size !== 13 || bytes.readUInt32BE(offset + 8) === 0 || bytes.readUInt32BE(offset + 12) === 0) return false
      sawHeader = true
    } else if (kind === 'IHDR') return false
    if (kind === 'IDAT') sawData = true
    if (kind === 'IEND') {
      if (size !== 0 || !sawData || chunkEnd !== bytes.length) return false
      sawEnd = true
      break
    }
    offset = chunkEnd
  }
  return sawHeader && sawData && sawEnd
}

function isJpeg(bytes: Buffer): boolean {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[bytes.length - 2] !== 0xff || bytes[bytes.length - 1] !== 0xd9) return false
  let offset = 2
  let sawFrame = false
  let sawScan = false
  while (offset < bytes.length - 2) {
    if (bytes[offset] !== 0xff) return false
    while (bytes[offset] === 0xff) offset++
    const marker = bytes[offset++]
    if (marker === 0xda) { sawScan = true; break }
    if (marker === 0xd8 || marker === 0x01 || (marker! >= 0xd0 && marker! <= 0xd7)) continue
    if (offset + 2 > bytes.length - 2) return false
    const segmentLength = bytes.readUInt16BE(offset)
    if (segmentLength < 2 || offset + segmentLength > bytes.length - 2) return false
    if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker!)) {
      if (segmentLength < 8 || bytes.readUInt16BE(offset + 3) === 0 || bytes.readUInt16BE(offset + 5) === 0) return false
      sawFrame = true
    }
    offset += segmentLength
  }
  return sawFrame && sawScan
}

function isWebp(bytes: Buffer): boolean {
  if (bytes.length < 20 || bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.readUInt32LE(4) !== bytes.length - 8 || bytes.toString('ascii', 8, 12) !== 'WEBP') return false
  let offset = 12
  let sawFrame = false
  while (offset + 8 <= bytes.length) {
    const type = bytes.toString('ascii', offset, offset + 4)
    const size = bytes.readUInt32LE(offset + 4)
    const end = offset + 8 + size
    if (end > bytes.length) return false
    if (type === 'VP8 ' || type === 'VP8L' || type === 'VP8X') {
      if (size < (type === 'VP8X' ? 10 : type === 'VP8L' ? 5 : 10)) return false
      if (type === 'VP8 ' && bytes.toString('hex', offset + 11, offset + 14) !== '9d012a') return false
      if (type === 'VP8L' && bytes[offset + 8] !== 0x2f) return false
      if (type !== 'VP8X') sawFrame = true
    }
    offset = end + (size & 1)
  }
  return sawFrame && offset === bytes.length
}

export function decodeLocalCover(input: { mimeType: string; dataBase64: string } | null | undefined): DecodedLocalCover | null {
  if (input == null) return null
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(input.mimeType)) throw new LocalCoverValidationError('Unsupported local cover type')
  const encoded = input.dataBase64
  if (typeof encoded !== 'string' || encoded.length === 0 || encoded.length > MAX_LOCAL_COVER_BASE64 || encoded.length % 4 !== 0 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) {
    throw new LocalCoverValidationError('Invalid or oversized base64 cover')
  }
  const bytes = Buffer.from(encoded, 'base64')
  if (bytes.length === 0 || bytes.length > MAX_LOCAL_COVER_BYTES || bytes.toString('base64') !== encoded) throw new LocalCoverValidationError('Invalid or oversized base64 cover')
  const actual: LocalCoverMimeType | null = isPng(bytes) ? 'image/png' : isJpeg(bytes) ? 'image/jpeg' : isWebp(bytes) ? 'image/webp' : null
  if (!actual || actual !== input.mimeType) throw new LocalCoverValidationError('Cover bytes do not match declared raster type')
  return { mimeType: actual, bytes, digest: createHash('sha256').update(bytes).digest('hex') }
}

export function localCoverUrl(itemId: string, digest: string, libraryMode?: string): string {
  const prefix = libraryMode === 'demo' || libraryMode === 'personal' ? `/api/libraries/${libraryMode}` : '/api'
  return `${prefix}/items/${encodeURIComponent(itemId)}/cover?v=${digest}`
}

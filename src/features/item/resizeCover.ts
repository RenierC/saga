const MAX_SOURCE_BYTES = 20 * 1024 * 1024
const MAX_PIXELS = 20_000_000
const MAX_EDGE = 1280
const MAX_OUTPUT_BYTES = 700 * 1024

/** Decodes an image in the browser and re-encodes it as a JPEG of at most 1280 px, ready to upload. */
export async function resizeCover(file: File): Promise<Blob> {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type))
    throw new Error('Choose a PNG, JPEG, or WebP image.')
  if (!file.size || file.size > MAX_SOURCE_BYTES) throw new Error('Image must be non-empty and no larger than 20 MiB.')
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    throw new Error('That file is not a valid decodable image.')
  }
  try {
    if (!bitmap.width || !bitmap.height || bitmap.width * bitmap.height > MAX_PIXELS)
      throw new Error('Image dimensions exceed the 20 megapixel limit.')
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Your browser could not process this image.')
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const output = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.84))
    if (!output || output.type !== 'image/jpeg') throw new Error('Your browser could not convert this image to JPEG.')
    if (!output.size || output.size > MAX_OUTPUT_BYTES)
      throw new Error('Cover is still too large after optimization. Choose a simpler image.')
    return output
  } finally {
    bitmap.close()
  }
}

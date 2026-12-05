const MAX_SOURCE_BYTES = 20 * 1024 * 1024
const MAX_PIXELS = 20_000_000
const MAX_EDGE = 1280
const MAX_OUTPUT_BYTES = 700 * 1024

/** Decodes an image in the browser and re-encodes it as a JPEG of at most 1280 px, ready to upload. */
export async function resizeCover(file: File): Promise<Blob> {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type))
    throw new Error('Choose a PNG, JPEG or WebP image.')
  if (!file.size || file.size > MAX_SOURCE_BYTES) throw new Error('Choose an image under 20 MB.')
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    throw new Error('That file isn’t an image the browser can read.')
  }
  try {
    if (!bitmap.width || !bitmap.height || bitmap.width * bitmap.height > MAX_PIXELS)
      throw new Error('That image is too large. Choose a smaller one.')
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Your browser couldn’t process this image.')
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const output = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.84))
    if (!output || output.type !== 'image/jpeg') throw new Error('Your browser couldn’t convert this image.')
    if (!output.size || output.size > MAX_OUTPUT_BYTES)
      throw new Error('That cover is still too large after resizing. Choose a simpler image.')
    return output
  } finally {
    bitmap.close()
  }
}

import type { CreateItemRequest } from './sagaApi'

export type LocalCoverInput = NonNullable<CreateItemRequest['localCover']>
const MAX_SOURCE_BYTES = 10 * 1024 * 1024
const MAX_PIXELS = 40_000_000
const MAX_EDGE = 1600
const MAX_OUTPUT_BYTES = 2 * 1024 * 1024

export async function normalizeCoverFile(file: File): Promise<LocalCoverInput> {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
    throw new Error('Choose a PNG, JPEG, or WebP image.')
  }
  if (file.size <= 0 || file.size > MAX_SOURCE_BYTES) {
    throw new Error('Image must be non-empty and no larger than 10 MiB.')
  }
  const sourceUrl = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = sourceUrl
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () => reject(new Error('That file is not a valid image.'))
    })
    const width = image.naturalWidth
    const height = image.naturalHeight
    if (!width || !height || width * height > MAX_PIXELS) throw new Error('Image dimensions are too large to process.')
    const ratio = Math.min(1, MAX_EDGE / Math.max(width, height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(width * ratio))
    canvas.height = Math.max(1, Math.round(height * ratio))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Your browser could not process this image.')
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', 0.84))
    if (!blob || blob.type !== 'image/webp') throw new Error('Your browser could not convert this image to WebP.')
    if (blob.size > MAX_OUTPUT_BYTES) throw new Error('Cover is still too large after optimization. Choose a smaller image.')
    const dataBase64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onerror = () => reject(new Error('Could not read the optimized image.'))
      reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
      reader.readAsDataURL(blob)
    })
    if (!dataBase64) throw new Error('Could not read the optimized image.')
    return { mimeType: 'image/webp', dataBase64 }
  } finally {
    URL.revokeObjectURL(sourceUrl)
  }
}

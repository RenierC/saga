import { Hono } from 'hono'
import { itemRepository } from '../repositories/itemRepository'

export const localCoverRoute = new Hono().get('/items/:id/cover', async (c) => {
  const id = c.req.param('id')
  const requestedDigest = c.req.query('v') ?? ''
  if (!/^[a-f0-9]{64}$/.test(requestedDigest)) return c.notFound()
  const cover = await itemRepository.findCover(id)
  if (!cover || cover.digest !== requestedDigest) return c.notFound()
  const etag = `"${cover.digest}"`
  const headers = new Headers({
    'content-type': cover.mimeType,
    'content-length': String(cover.bytes.byteLength),
    'x-content-type-options': 'nosniff',
    'cache-control': 'private, max-age=0, must-revalidate',
    etag,
  })
  if (c.req.header('if-none-match') === etag) return new Response(null, { status: 304, headers })
  return new Response(new Uint8Array(cover.bytes), { status: 200, headers })
})

export type LocalCoverRoute = typeof localCoverRoute

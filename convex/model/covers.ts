import type { Infer } from 'convex/values'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import type { Id } from '../_generated/dataModel'
import type { cover } from '../schema'
import type { Item } from './items'
import * as valid from '../shared/validators'
import { refuseInDemo } from './demo'

export type Cover = Infer<typeof cover>
export type CoverChoice =
  { kind: 'url'; url: string } | { kind: 'upload'; storageId: Id<'_storage'> } | { kind: 'provider' } | { kind: 'none' }

const MAX_UPLOAD_BYTES = 2 * 1024 * 1024

export async function coverUrl(ctx: QueryCtx, value: Cover) {
  if (!value) return null
  return value.kind === 'url' ? value.url : sameOrigin(await ctx.storage.getUrl(value.storageId))
}

/** Storage URLs name the backend's loopback address; the client reaches it through its own origin's /api. */
export function sameOrigin<T extends string | null>(url: T): T {
  if (url === null) return url
  const { pathname, search } = new URL(url)
  return (pathname + search) as T
}

async function resolve(ctx: MutationCtx, item: Item, choice: CoverChoice): Promise<Cover> {
  switch (choice.kind) {
    case 'url':
      return { kind: 'url', url: valid.httpsUrl(choice.url) }
    case 'provider':
      if (!item.providerCoverUrl) valid.fail('This item has no provider artwork')
      return { kind: 'url', url: item.providerCoverUrl }
    case 'none':
      return null
    case 'upload': {
      refuseInDemo('Uploading a cover')
      const file = await ctx.db.system.get('_storage', choice.storageId)
      if (!file || !file.contentType?.startsWith('image/') || file.size > MAX_UPLOAD_BYTES)
        valid.fail('Upload an image of 2 MB or less')
      return { kind: 'upload', storageId: choice.storageId }
    }
  }
}

/** Sets an item's cover and deletes the upload it replaces, in the same mutation. */
export async function setCover(ctx: MutationCtx, item: Item, choice: CoverChoice) {
  const next = await resolve(ctx, item, choice)
  await ctx.db.patch('items', item._id, { cover: next, updatedAt: Date.now() })
  if (item.cover?.kind === 'upload' && !(next?.kind === 'upload' && next.storageId === item.cover.storageId)) {
    await ctx.storage.delete(item.cover.storageId)
  }
}

/** Deletes the item's uploaded cover file, if any (used when the item is removed). */
export async function deleteUpload(ctx: MutationCtx, item: Item) {
  if (item.cover?.kind === 'upload') await ctx.storage.delete(item.cover.storageId)
}

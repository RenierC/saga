"use node";

import { v } from 'convex/values'
import { action } from './_generated/server'
import type { ActionCtx } from './_generated/server'
import { internal } from './_generated/api'
import { normalizeJpegCover, validateCoverInputLength } from './coverImage'
import { safeUrl } from './coverUrl'
import { fetchOpenLibraryCover } from './providerCover'
import { fetchRemoteImage, normalizeRemoteImage } from './animeRemoteImage'
import type { Id } from './_generated/dataModel'
import { requireLocalAction } from './policy'

function jpegBlob(bytes: Uint8Array) {
  const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
  return new Blob([copy], { type: 'image/jpeg' })
}

async function storeRenditions(ctx: ActionCtx, renditions: ReturnType<typeof normalizeJpegCover>) {
  const detailId = await ctx.storage.store(jpegBlob(renditions.detail.bytes))
  try {
    const galleryId = await ctx.storage.store(jpegBlob(renditions.gallery.bytes))
    return { detailId, galleryId }
  } catch (error) {
    await ctx.storage.delete(detailId).catch(() => undefined)
    throw error
  }
}

async function loadProviderJob(ctx: ActionCtx, id: Id<'items'>, job: { revision: number; coverId: string }): Promise<string> {
  if (!job) return 'skipped'
  let stored: { detailId: Id<'_storage'>; galleryId: Id<'_storage'> } | undefined
  try {
    const bytes = await fetchOpenLibraryCover(job.coverId)
    if (!bytes) {
      await ctx.runMutation(internal.books.failProviderCover, { id, revision: job.revision, state: 'absent' })
      return 'absent'
    }
    const renditions = normalizeJpegCover(bytes, 8 * 1024 * 1024)
    stored = await storeRenditions(ctx, renditions)
    const attached = await ctx.runMutation(internal.books.finishProviderCover, { id, revision: job.revision, coverId: job.coverId, ...stored })
    if (!attached) throw new Error('Provider cover was superseded before it could be attached.')
    return 'ready'
  } catch (error) {
    if (stored) await ctx.runMutation(internal.books.cleanupCoverAssets, { ids: [stored.detailId, stored.galleryId] }).catch(() => undefined)
    await ctx.runMutation(internal.books.failProviderCover, { id, revision: job.revision, state: 'failed' }).catch(() => undefined)
    throw error
  }
}

async function loadProviderCover(ctx: ActionCtx, id: Id<'items'>, retry: boolean): Promise<string> {
  const job = await ctx.runMutation(internal.books.beginProviderCover, { id, retry })
  return job ? await loadProviderJob(ctx, id, job) : 'skipped'
}

export const saveCustom = action({
  args: { id: v.id('items'), bytes: v.bytes() }, returns: v.null(),
  handler: async (ctx, { id, bytes }) => {
    await requireLocalAction(ctx)
    validateCoverInputLength(bytes.byteLength)
    const revision = await ctx.runMutation(internal.books.beginCustomCover, { id })
    if (revision === null) throw new Error('Book no longer exists or another artwork upload is already in progress.')
    let stored: { detailId: Id<'_storage'>; galleryId: Id<'_storage'> } | undefined
    try {
      const renditions = normalizeJpegCover(new Uint8Array(bytes))
      stored = await storeRenditions(ctx, renditions)
      const attached = await ctx.runMutation(internal.books.finishCustomCover, { id, revision, ...stored })
      if (!attached) throw new Error('Artwork changed while this cover was processing. Keep the current cover and try again.')
      return null
    } catch (error) {
      if (stored) await ctx.runMutation(internal.books.cleanupCoverAssets, { ids: [stored.detailId, stored.galleryId] }).catch(() => undefined)
      await ctx.runMutation(internal.books.failCustomCover, { id, revision }).catch(() => undefined)
      throw error
    }
  },
})

async function saveIntentCover(ctx: ActionCtx, args: { id: Id<'items'>; intentId: string; expectedRevision: number; fingerprint: string }, make: () => Promise<{ detail: Uint8Array; gallery: Uint8Array }>): Promise<null> {
  const job = await ctx.runMutation(internal.books.beginIntentCover, args)
  if (job.replay) return null
  let stored: { detailId: Id<'_storage'>; galleryId: Id<'_storage'> } | undefined
  try {
    const renditions = await make()
    stored = await storeRenditions(ctx, { detail: { bytes: renditions.detail, width: 0, height: 0 }, gallery: { bytes: renditions.gallery, width: 0, height: 0 } })
    const attached = await ctx.runMutation(internal.books.finishCustomCover, { id: args.id, revision: job.revision, intentId: args.intentId, ...stored })
    if (!attached) throw new Error('Artwork changed while this cover was processing.')
    return null
  } catch (error) {
    if (stored) await ctx.runMutation(internal.books.cleanupCoverAssets, { ids: [stored.detailId, stored.galleryId] }).catch(() => undefined)
    await ctx.runMutation(internal.books.failCustomCover, { id: args.id, revision: job.revision }).catch(() => undefined)
    throw error
  }
}

export const saveCustomIntent = action({
  args: { id: v.id('items'), intentId: v.string(), expectedRevision: v.number(), jpeg: v.bytes() }, returns: v.null(),
  handler: async (ctx, args): Promise<null> => {
    await requireLocalAction(ctx)
    validateCoverInputLength(args.jpeg.byteLength)
    const bytes = new Uint8Array(args.jpeg)
    const hash = await crypto.subtle.digest('SHA-256', bytes)
    const digest = Array.from(new Uint8Array(hash)).map(byte => byte.toString(16).padStart(2, '0')).join('')
    const fingerprint = JSON.stringify({ kind: 'custom', id: args.id, expectedRevision: args.expectedRevision, digest })
    return await saveIntentCover(ctx, { id: args.id, intentId: args.intentId, expectedRevision: args.expectedRevision, fingerprint }, async () => {
      const result = normalizeJpegCover(bytes)
      return { detail: result.detail.bytes, gallery: result.gallery.bytes }
    })
  },
})

export const saveRemoteIntent = action({
  args: { id: v.id('items'), intentId: v.string(), expectedRevision: v.number(), url: v.string() }, returns: v.null(),
  handler: async (ctx, args): Promise<null> => {
    await requireLocalAction(ctx)
    safeUrl(args.url)
    const fingerprint = JSON.stringify({ kind: 'remote', id: args.id, expectedRevision: args.expectedRevision, url: args.url })
    return await saveIntentCover(ctx, { id: args.id, intentId: args.intentId, expectedRevision: args.expectedRevision, fingerprint }, async () => normalizeRemoteImage(await fetchRemoteImage(args.url)))
  },
})

export const loadProvider = action({
  args: { id: v.id('items'), retry: v.boolean() }, returns: v.string(),
  handler: async (ctx, { id, retry }) => { await requireLocalAction(ctx); return await loadProviderCover(ctx, id, retry); },
})

export const restoreProvider = action({
  args: { id: v.id('items') }, returns: v.string(),
  handler: async (ctx, { id }): Promise<string> => {
    await requireLocalAction(ctx)
    const job: { revision: number; coverId: string } | null = await ctx.runMutation(internal.books.beginProviderRestore, { id })
    return job ? await loadProviderJob(ctx, id, job) : 'ready'
  },
})

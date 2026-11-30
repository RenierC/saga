import { convexTest } from 'convex-test'
import { anyApi } from 'convex/server'
import { expect, test } from 'vitest'
import schema from './schema'
import { api, internal } from './_generated/api'

declare global { interface ImportMeta { glob(pattern: string): Record<string, () => Promise<any>> } }
const modules = Object.fromEntries(Object.entries(import.meta.glob('./**/*.{ts,js}')).filter(([path]) => !path.includes('.test.') && !path.endsWith('/vitest.config.ts')))
const artwork = anyApi.animeArtwork
async function fixture() { const t = convexTest(schema, modules); await t.mutation(internal.runtime.setLibraryMode, { mode: 'demo' }); const { id } = await t.mutation(api.anime.create, { title: 'Cover fixture', year: null, totalEpisodes: null, intentId: 'create-cover' }); return { t, id } }

test('custom replacement retains old cover until attached; removal invalidates pending job and cleans unreferenced assets', async () => {
  const { t, id } = await fixture()
  const first = await t.mutation(artwork.beginCustomCover, { id, intentId: 'first', expectedRevision: 0, fingerprint: 'first-fp' })
  const assets = await t.run(async ctx => ({ detailId: await ctx.storage.store(new Blob(['detail'], { type: 'image/jpeg' })), galleryId: await ctx.storage.store(new Blob(['gallery'], { type: 'image/jpeg' })) }))
  expect(await t.mutation(artwork.finishCustomCover, { id, intentId: 'first', revision: first.revision, fingerprint: 'first-fp', ...assets })).toBe(true)
  const second = await t.mutation(artwork.beginCustomCover, { id, intentId: 'second', expectedRevision: 1, fingerprint: 'second-fp' })
  expect((await t.run(ctx => ctx.db.get(id)))?.customCover).toEqual(assets)
  await t.mutation(artwork.setArtwork, { id, intentId: 'remove', expectedRevision: 2, choice: { kind: 'removed' } })
  expect(await t.mutation(artwork.finishCustomCover, { id, intentId: 'second', revision: second.revision, fingerprint: 'second-fp', ...assets })).toBe(false)
  expect(await t.run(async ctx => Boolean(await ctx.db.system.get(assets.detailId) || await ctx.db.system.get(assets.galleryId)))).toBe(false)
  const row = await t.run(ctx => ctx.db.get(id)); expect(row).toMatchObject({ coverMode: 'removed', coverRevision: 3 }); expect(row?.customCover).toBeUndefined()
  await expect(t.mutation(artwork.setArtwork, { id, intentId: 'stale', expectedRevision: 1, choice: { kind: 'provider' } })).rejects.toThrow('changed')
})

test('an artwork intent can replay but cannot be reused with different payload', async () => {
  const { t, id } = await fixture(); const args = { id, intentId: 'remove', expectedRevision: 0, choice: { kind: 'removed' as const } }
  await t.mutation(artwork.setArtwork, args); await t.mutation(artwork.setArtwork, args)
  await expect(t.mutation(artwork.setArtwork, { ...args, choice: { kind: 'provider' } })).rejects.toThrow('different submission')
})


test('overlapping identical custom attempts both succeed and only unused rendition assets are deleted', async () => {
  const { t, id } = await fixture()
  const args = { id, intentId: 'same', expectedRevision: 0, fingerprint: 'same-fingerprint' }
  const first = await t.mutation(artwork.beginCustomCover, args)
  const retry = await t.mutation(artwork.beginCustomCover, args)
  expect(retry).toEqual(first)
  const store = () => t.run(async ctx => ({ detailId: await ctx.storage.store(new Blob(['detail'], { type: 'image/jpeg' })), galleryId: await ctx.storage.store(new Blob(['gallery'], { type: 'image/jpeg' })) }))
  const attached = await store(), unused = await store()
  expect(await t.mutation(artwork.finishCustomCover, { id, intentId: 'same', revision: first.revision, fingerprint: args.fingerprint, ...attached })).toBe(true)
  expect(await t.mutation(artwork.finishCustomCover, { id, intentId: 'same', revision: retry.revision, fingerprint: args.fingerprint, ...unused })).toBe(true)
  const row = await t.run(ctx => ctx.db.get(id)); expect(row?.customCover).toEqual(attached)
  expect(await t.run(async ctx => [Boolean(await ctx.db.system.get(attached.detailId)), Boolean(await ctx.db.system.get(attached.galleryId)), Boolean(await ctx.db.system.get(unused.detailId)), Boolean(await ctx.db.system.get(unused.galleryId))])).toEqual([true, true, false, false])
  await expect(t.mutation(artwork.finishCustomCover, { id, intentId: 'same', revision: retry.revision, fingerprint: 'different', ...attached })).rejects.toThrow('different submission')
})

test('a picked remote URL or the provider poster is stored as a plain URL and shown as the cover', async () => {
  const { t, id } = await fixture()
  await expect(t.mutation(artwork.setArtwork, { id, intentId: 'no-poster', expectedRevision: 0, choice: { kind: 'provider' } })).rejects.toThrow('provider artwork')
  await t.mutation(artwork.setArtwork, { id, intentId: 'remote', expectedRevision: 0, choice: { kind: 'remote', url: 'https://example.test/a.jpg' } })
  expect(await t.query(api.anime.get, { id })).toMatchObject({ coverUrl: 'https://example.test/a.jpg', coverRevision: 1 })
  await expect(t.mutation(artwork.setArtwork, { id, intentId: 'http', expectedRevision: 1, choice: { kind: 'remote', url: 'http://example.test/a.jpg' } })).rejects.toThrow()
})

import { convexTest } from 'convex-test'
import { expect, test, vi } from 'vitest'
import { encode } from 'jpeg-js'
import schema from './schema'
import { api, internal } from './_generated/api'

declare global { interface ImportMeta { glob(pattern: string): Record<string, () => Promise<any>> } }
const modules = Object.fromEntries(Object.entries(import.meta.glob('./**/*.{ts,js}')).filter(([path]) => !path.includes('.test.') && !path.endsWith('/vitest.config.ts')))
const fixture = vi.hoisted(() => ({ fetch: async (_url: string): Promise<Uint8Array> => new Uint8Array([1]) }))
vi.mock('./animeRemoteImage', () => ({
  fetchRemoteImage: (url: string) => fixture.fetch(url),
  normalizeRemoteImage: async (bytes: Uint8Array) => ({ detail: bytes, gallery: new Uint8Array([...bytes, 1]) }),
}))
const initialJpeg = Uint8Array.from(encode({ width: 2, height: 2, data: Buffer.alloc(16, 255) }, 80).data).buffer
const provider = { id: '42', canonicalUrl: 'https://kitsu.io/anime/42', posterUrl: 'https://cdn.example.test/poster.jpg', details: { description: null, totalEpisodes: null, animeType: null, airingStatus: null } }
async function setup() {
  const t = convexTest(schema, modules)
  await t.mutation(internal.runtime.setLibraryMode, { mode: 'demo' })
  const { id } = await t.mutation(api.anime.create, { title: 'Art fixture', year: null, totalEpisodes: null, provider, intentId: 'create' })
  await t.action(api.animeCovers.saveCustom, { id, intentId: 'original', expectedRevision: 0, jpeg: initialJpeg })
  return { t, id }
}
const bytes = (t: ReturnType<typeof convexTest>, id: any) => t.run(async ctx => {
  const row = await ctx.db.get('items', id)
  if (!row || row.category !== 'anime' || !row.customCover) return null
  return { cover: row.customCover, detailPresent: Boolean(await ctx.storage.get(row.customCover.detailId)), mode: row.coverMode }
})

test('failed remote request preserves previous bytes and same intent/revision retries; conflicting fingerprint is rejected', async () => {
  const { t, id } = await setup(); const before = await bytes(t, id)
  const args = { id, intentId: 'remote', expectedRevision: 1, choice: { kind: 'remote' as const, url: 'https://example.test/a.jpg' } }
  fixture.fetch = async () => { throw new Error('offline') }
  await expect(t.action(api.animeCovers.replaceRemote, args)).rejects.toThrow('offline')
  expect((await bytes(t, id))?.cover).toEqual(before?.cover)
  await expect(t.action(api.animeCovers.replaceRemote, { ...args, choice: { kind: 'remote', url: 'https://example.test/b.jpg' } })).rejects.toThrow()
  fixture.fetch = async () => new Uint8Array([7, 8, 9])
  await t.action(api.animeCovers.replaceRemote, args)
  const after = await bytes(t, id)
  expect(after?.mode).toBe('provider'); expect(after?.cover).not.toEqual(before?.cover)
  expect(await t.run(async ctx => Boolean(await ctx.storage.get(before!.cover.detailId)))).toBe(false)
  await t.action(api.animeCovers.replaceRemote, args)
  expect((await bytes(t, id))?.cover).toEqual(after?.cover)
})

test('provider retry is identity-bound, and remove or delete during fetch prevents resurrection', async () => {
  const { t, id } = await setup()
  let release!: (value: Uint8Array) => void; let entered!: () => void
  const waiting = new Promise<void>(resolve => { entered = resolve })
  fixture.fetch = async () => { entered(); return await new Promise<Uint8Array>(resolve => { release = resolve }) }
  const args = { id, intentId: 'provider', expectedRevision: 1, choice: { kind: 'provider' as const } }
  const pending = t.action(api.animeCovers.replaceRemote, args)
  await waiting
  await t.mutation(api.animeArtwork.setArtwork, { id, intentId: 'remove', expectedRevision: 2, choice: { kind: 'removed' } })
  release(new Uint8Array([5]))
  await expect(pending).rejects.toThrow('changed')
  expect((await t.query(api.anime.get, { id }))?.coverUrl).toBeNull()
  await expect(t.action(api.animeCovers.replaceRemote, args)).rejects.toThrow('changed')
  fixture.fetch = async () => new Uint8Array([6])
  await t.action(api.animeCovers.replaceRemote, { ...args, intentId: 'new-provider', expectedRevision: 3 })
  const restored = await bytes(t, id); expect(restored?.mode).toBe('provider')
  await t.mutation(api.anime.remove, { id })
  await expect(t.action(api.animeCovers.replaceRemote, { ...args, intentId: 'new-provider', expectedRevision: 3 })).rejects.toThrow('no longer exists')
  expect(await t.run(async ctx => Boolean(await ctx.storage.get(restored!.cover.detailId)))).toBe(false)
})

test('identical concurrent provider actions converge and remove duplicate bytes', async () => {
  const { t, id } = await setup()
  const releases: Array<(value: Uint8Array) => void> = []
  let both!: () => void; const entered = new Promise<void>(resolve => { both = resolve })
  fixture.fetch = async () => await new Promise<Uint8Array>(resolve => { releases.push(resolve); if (releases.length === 2) both() })
  const args = { id, intentId: 'same-provider', expectedRevision: 1, choice: { kind: 'provider' as const } }
  const first = t.action(api.animeCovers.replaceRemote, args)
  const second = t.action(api.animeCovers.replaceRemote, args)
  await entered
  releases.forEach(resolve => resolve(new Uint8Array([7, 9])))
  await expect(Promise.all([first, second])).resolves.toEqual([null, null])
  const refs = await t.run(ctx => ctx.db.query('coverReferences').withIndex('by_item', q => q.eq('itemId', id)).take(10))
  expect(refs).toHaveLength(2)
  await t.action(api.animeCovers.replaceRemote, args)
  expect(await t.run(ctx => ctx.db.query('coverReferences').withIndex('by_item', q => q.eq('itemId', id)).take(10))).toHaveLength(2)
})

test('delete during remote fetch prevents its late attachment and replay', async () => {
  const { t, id } = await setup()
  let release!: (value: Uint8Array) => void; let entered!: () => void
  const waiting = new Promise<void>(resolve => { entered = resolve })
  fixture.fetch = async () => { entered(); return await new Promise<Uint8Array>(resolve => { release = resolve }) }
  const args = { id, intentId: 'late-delete', expectedRevision: 1, choice: { kind: 'provider' as const } }
  const pending = t.action(api.animeCovers.replaceRemote, args)
  await waiting; await t.mutation(api.anime.remove, { id }); release(new Uint8Array([3]))
  await expect(pending).rejects.toThrow('changed')
  expect(await t.query(api.anime.get, { id })).toBeNull()
  expect(await t.run(ctx => ctx.db.query('coverReferences').withIndex('by_item', q => q.eq('itemId', id)).take(10))).toHaveLength(0)
  await expect(t.action(api.animeCovers.replaceRemote, args)).rejects.toThrow('no longer exists')
})

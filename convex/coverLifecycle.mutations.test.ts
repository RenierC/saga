import { convexTest } from "convex-test";
import { afterEach, expect, test, vi } from "vitest";
import schema from "./schema";
import { api, internal } from "./_generated/api";

declare global {
  interface ImportMeta { glob(pattern: string): Record<string, () => Promise<any>> }
}

const modules = Object.fromEntries(Object.entries(import.meta.glob("./**/*.{ts,js}"))
  .filter(([path]) => !path.includes(".test.") && !path.endsWith("/vitest.config.ts"))) as Record<string, () => Promise<any>>;
const fakeEpoch = 1_800_000_000_000;

afterEach(() => vi.useRealTimers());

async function newBook(t: ReturnType<typeof convexTest>, options: { mode?: "provider" | "custom" | "removed"; state?: "none" | "failed" | "absent" | "ready"; retries?: number; coverId?: string } = {}) {
  await t.mutation(internal.runtime.setLibraryMode, { mode: "demo" });
  return await t.run(async ctx => await ctx.db.insert("items", {
    category: "books", title: "Fixture book", author: "Fixture author", status: "watchlist", rating: null,
    consumptionCount: null, revisit: null, note: "",
    sourceKey: crypto.randomUUID(), source: { provider: "openlibrary", id: crypto.randomUUID(), summary: "Fixture", coverId: options.coverId ?? "321" },
    coverMode: options.mode ?? "provider", coverState: options.state ?? "none", providerCoverRetries: options.retries ?? 0,
  }));
}

test("begin schedules actual lease expiry; expiry retains retry budget and late completion is rejected", async () => {
  vi.useFakeTimers({ now: fakeEpoch });
  const t = convexTest(schema, modules);
  const id = await newBook(t);
  const lateAssets = await t.run(async ctx => ({
    detailId: await ctx.storage.store(new Blob(["late detail"], { type: "image/jpeg" })),
    galleryId: await ctx.storage.store(new Blob(["late gallery"], { type: "image/jpeg" })),
  }));
  const begin = await t.mutation(internal.books.beginProviderCover, { id, retry: false });
  expect(begin).toMatchObject({ revision: 1, coverId: "321" });
  const scheduled = await t.run(async ctx => await ctx.db.system.query("_scheduled_functions").collect());
  expect(scheduled).toHaveLength(1);
  expect(scheduled[0]).toMatchObject({ name: "books:expireCoverJob", args: [{ id, revision: 1 }] });

  vi.advanceTimersByTime(5 * 60_000 + 1);
  await t.finishInProgressScheduledFunctions();
  const recovered = await t.run(async ctx => await ctx.db.get(id));
  expect(recovered).toMatchObject({ coverState: "failed", coverMode: "provider", providerCoverRetries: 0, coverRevision: 2 });
  expect(recovered?.category === "books" ? recovered.coverJob : undefined).toBeUndefined();
  expect(await t.mutation(internal.books.finishProviderCover, { id, revision: 1, coverId: "321", ...lateAssets })).toBe(false);

  const retry = await t.mutation(internal.books.beginProviderCover, { id, retry: true });
  expect(retry).toMatchObject({ revision: 3, coverId: "321" });
  const retrying = await t.run(async ctx => await ctx.db.get(id));
  expect(retrying?.category === "books" ? retrying.providerCoverRetries : undefined).toBe(1);
  vi.advanceTimersByTime(5 * 60_000 + 1);
  await t.finishInProgressScheduledFunctions();
  const retryExpired = await t.run(async ctx => await ctx.db.get(id));
  expect(retryExpired).toMatchObject({ coverState: "failed", providerCoverRetries: 1 });
  expect(await t.mutation(internal.books.beginProviderCover, { id, retry: true })).toBeNull();
});

test("a restore failure retains valid custom references; remove supersedes delayed finish", async () => {
  const t = convexTest(schema, modules);
  const { id, detailId, galleryId } = await t.run(async ctx => {
    const detailId = await ctx.storage.store(new Blob(["detail"], { type: "image/jpeg" }));
    const galleryId = await ctx.storage.store(new Blob(["gallery"], { type: "image/jpeg" }));
    const id = await ctx.db.insert("items", { category: "books",
      title: "Custom fixture", status: "watchlist", rating: null, consumptionCount: null, revisit: null, note: "", source: { provider: "openlibrary", id: "work-custom", summary: "Fixture", coverId: "654" }, coverMode: "custom", coverState: "ready",
      providerCoverRetries: 0, customCover: { detailId, galleryId },
    });
    await ctx.db.insert("coverReferences", { itemId: id, storageId: detailId });
    await ctx.db.insert("coverReferences", { itemId: id, storageId: galleryId });
    return { id, detailId, galleryId };
  });
  await t.mutation(internal.runtime.setLibraryMode, { mode: "demo" });
  const restore = await t.mutation(internal.books.beginProviderRestore, { id });
  expect(restore).toMatchObject({ revision: 1, coverId: "654" });
  await t.mutation(internal.books.failProviderCover, { id, revision: restore!.revision, state: "failed" });
  let book = await t.run(async ctx => await ctx.db.get(id));
  expect(book).toMatchObject({ coverMode: "custom", coverState: "ready", customCover: { detailId, galleryId } });
  expect(await t.run(async ctx => Boolean(await ctx.db.system.get(detailId) && await ctx.db.system.get(galleryId)))).toBe(true);

  const nextRestore = await t.mutation(internal.books.beginProviderRestore, { id });
  expect(nextRestore).not.toBeNull();
  await t.mutation(api.books.removeCover, { id });
  const late = await t.run(async ctx => {
    const detailId = await ctx.storage.store(new Blob(["new detail"], { type: "image/jpeg" }));
    const galleryId = await ctx.storage.store(new Blob(["new gallery"], { type: "image/jpeg" }));
    return { detailId, galleryId };
  });
  expect(await t.mutation(internal.books.finishProviderCover, { id, revision: nextRestore!.revision, coverId: "654", ...late })).toBe(false);
  book = await t.run(async ctx => await ctx.db.get(id));
  expect(book).toMatchObject({ coverMode: "removed", coverState: "none" });
  expect(book?.category === "books" ? book.coverJob : undefined).toBeUndefined();
  expect(await t.run(async ctx => Boolean(await ctx.db.system.get(detailId) || await ctx.db.system.get(galleryId)))).toBe(false);
  expect(await t.run(async ctx => Boolean(await ctx.db.system.get(late.detailId) && await ctx.db.system.get(late.galleryId)))).toBe(true);
});

test("indexed cover ownership remains safe above the former Books count bound", async () => {
  vi.useFakeTimers({ now: fakeEpoch });
  const t = convexTest(schema, modules);
  await t.mutation(internal.runtime.setLibraryMode, { mode: "demo" });
  const refs = await t.run(async ctx => {
    const storageId = await ctx.storage.store(new Blob(["referenced"], { type: "image/jpeg" }));
    for (let index = 0; index < 101; index++) {
      const itemId = await ctx.db.insert("items", { category: "books",
      title: `Bound fixture ${index}`, status: "watchlist", rating: null, consumptionCount: null, revisit: null, note: "",
      source: { provider: "openlibrary", id: `bound-${index}`, summary: "Fixture" },
      ...(index === 0 ? { coverStorageId: storageId } : {}),
      });
      if (index === 0) await ctx.db.insert("coverReferences", { itemId, storageId });
    }
    return storageId;
  });
  vi.advanceTimersByTime(60 * 60_000 + 1);
  const result = await t.mutation(internal.books.reconcileCoverStorage, { cursor: null });
  expect(result).toMatchObject({ deleted: 0, isDone: true });
  expect(await t.run(async ctx => Boolean(await ctx.db.system.get(refs)))).toBe(true);
});

test("reconciliation deletes only old orphan JPEGs and retains referenced and fresh assets", async () => {
  vi.useFakeTimers({ now: fakeEpoch });
  const t = convexTest(schema, modules);
  await t.mutation(internal.runtime.setLibraryMode, { mode: "demo" });
  const seeded = await t.run(async ctx => {
    const referenced = await ctx.storage.store(new Blob(["referenced"], { type: "image/jpeg" }));
    const orphan = await ctx.storage.store(new Blob(["orphan"], { type: "image/jpeg" }));
    const id = await ctx.db.insert("items", { category: "books",
      title: "Referenced asset fixture", status: "watchlist", rating: null, consumptionCount: null, revisit: null, note: "",
      source: { provider: "openlibrary", id: "reconcile-reference", summary: "Fixture" }, coverStorageId: referenced,
    });
    await ctx.db.insert("coverReferences", { itemId: id, storageId: referenced });
    return { referenced, orphan, id };
  });
  vi.advanceTimersByTime(60 * 60_000 + 1);
  const fresh = await t.run(async ctx => await ctx.storage.store(new Blob(["fresh"], { type: "image/jpeg" })));
  const result = await t.mutation(internal.books.reconcileCoverStorage, { cursor: null });
  expect(result).toMatchObject({ deleted: 1, isDone: true });
  expect(await t.run(async ctx => Boolean(await ctx.db.system.get(seeded.referenced)))).toBe(true);
  expect(await t.run(async ctx => await ctx.db.system.get(seeded.orphan))).toBeNull();
  expect(await t.run(async ctx => Boolean(await ctx.db.system.get(fresh)))).toBe(true);
  expect(await t.run(async ctx => await ctx.db.get(seeded.id))).toMatchObject({ coverStorageId: seeded.referenced });
});

test("book cover intent reconciles completion, rejects conflicts and protects newer artwork", async () => {
  const t = convexTest(schema, modules);
  const id = await newBook(t);
  const args = { id, intentId: "palette-cover-intent", fingerprint: "immutable payload", expectedRevision: 0 };
  const first = await t.mutation(internal.books.beginIntentCover, args);
  await expect(t.mutation(internal.books.beginIntentCover, args)).rejects.toThrow("still processing");
  await expect(t.mutation(internal.books.beginIntentCover, { ...args, fingerprint: "different" })).rejects.toThrow("different submission");
  await t.mutation(internal.books.failCustomCover, { id, revision: first.revision });
  const retry = await t.mutation(internal.books.beginIntentCover, args);
  expect(retry.revision).toBe(first.revision + 1);
  const assets = await t.run(async ctx => ({ detailId: await ctx.storage.store(new Blob(["detail"], { type: "image/jpeg" })), galleryId: await ctx.storage.store(new Blob(["gallery"], { type: "image/jpeg" })) }));
  expect(await t.mutation(internal.books.finishCustomCover, { id, revision: retry.revision, intentId: args.intentId, ...assets })).toBe(true);
  expect(await t.mutation(internal.books.beginIntentCover, args)).toEqual({ revision: retry.revision, replay: true });
  expect((await t.run(ctx => ctx.db.get(id)))?.customCover).toEqual(assets);
  await t.mutation(api.books.removeCover, { id });
  expect(await t.mutation(internal.books.beginIntentCover, args)).toEqual({ revision: retry.revision, replay: true });
  expect((await t.run(ctx => ctx.db.get(id)))?.coverMode).toBe("removed");

  const secondId = await newBook(t);
  const stale = { ...args, id: secondId, intentId: "stale-cover-intent" };
  const held = await t.mutation(internal.books.beginIntentCover, stale);
  await t.mutation(api.books.removeCover, { id: secondId });
  expect(await t.mutation(internal.books.finishCustomCover, { id: secondId, revision: held.revision, intentId: stale.intentId, ...assets })).toBe(false);
  await expect(t.mutation(internal.books.beginIntentCover, stale)).rejects.toThrow("Artwork changed");
});

test("expired book intent can retry only while its revision remains current", async () => {
  vi.useFakeTimers({ now: fakeEpoch });
  const t = convexTest(schema, modules);
  const id = await newBook(t);
  const args = { id, intentId: "expired-intent", fingerprint: "same bytes", expectedRevision: 0 };
  const first = await t.mutation(internal.books.beginIntentCover, args);
  vi.advanceTimersByTime(5 * 60_000 + 1);
  await t.finishInProgressScheduledFunctions();
  const retry = await t.mutation(internal.books.beginIntentCover, args);
  expect(retry.revision).toBe(first.revision + 2);
  await t.mutation(internal.books.failCustomCover, { id, revision: retry.revision });
  await t.mutation(api.books.removeCover, { id });
  await expect(t.mutation(internal.books.beginIntentCover, args)).rejects.toThrow("Artwork changed");
});

test("public book and anime cover handlers reject definitive invalid input before changing artwork", async () => {
  const t = convexTest(schema, modules);
  const book = await newBook(t);
  const anime = (await t.mutation(api.anime.create, { title: "Input bounds", year: null, totalEpisodes: null, intentId: "bounds-anime" })).id;
  const before = async (id: typeof book) => t.run(async ctx => ({ item: await ctx.db.get(id), bookIntents: await ctx.db.query("bookCoverIntents").collect(), intents: await ctx.db.query("itemIntents").collect() }));
  const bookBefore = await before(book);
  for (const jpeg of [new Uint8Array(0).buffer, new Uint8Array(700 * 1024 + 1).buffer]) {
    await expect(t.action(api.bookCovers.saveCustomIntent, { id: book, intentId: "invalid-book", expectedRevision: 0, jpeg })).rejects.toThrow();
    expect(await before(book)).toEqual(bookBefore);
  }
  for (const url of ['x'.repeat(2001), 'bad url', 'http://example.test/a', 'https://user:pass@example.test/a', 'https://example.test:444/a', 'https://example.test/a#fragment']) {
    await expect(t.action(api.bookCovers.saveRemoteIntent, { id: book, intentId: "invalid-remote", expectedRevision: 0, url })).rejects.toThrow();
    expect(await before(book)).toEqual(bookBefore);
  }
  const animeBefore = await before(anime);
  await expect(t.action(api.animeCovers.saveCustom, { id: anime, intentId: "invalid-anime", expectedRevision: 0, jpeg: new Uint8Array(700 * 1024 + 1).buffer })).rejects.toThrow();
  expect(await before(anime)).toEqual(animeBefore);
  await expect(t.action(api.animeCovers.replaceRemote, { id: anime, intentId: "invalid-anime-url", expectedRevision: 0, choice: { kind: 'remote', url: 'http://example.test/a' } })).rejects.toThrow();
  expect(await before(anime)).toEqual(animeBefore);
});

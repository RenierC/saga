import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import schema from "./schema";
import { api, internal } from "./_generated/api";

declare global { interface ImportMeta { glob(pattern: string): Record<string, () => Promise<any>> } }
const modules = Object.fromEntries(Object.entries(import.meta.glob("./**/*.{ts,js}"))
  .filter(([path]) => !path.includes(".test.") && !path.endsWith("/vitest.config.ts"))) as Record<string, () => Promise<any>>;
const movieApi = (api as any).movies;
const movieInternal = (internal as any).movies;
async function fixture() {
  const t = convexTest(schema, modules);
  await t.mutation(internal.runtime.setLibraryMode, { mode: "demo" });
  return t;
}
const paginationOpts = { numItems: 20, cursor: null };

test("Cinemeta identity, same-title manual records, and stable create intents are independent", async () => {
  const t = await fixture();
  const args = { intentId: "cinemeta-add-1", title: "Shared Film", year: 2024, provider: { id: "tt1234567", posterUrl: "https://images.example/poster.jpg" } };
  const [first, concurrent] = await Promise.all([
    t.mutation(movieApi.create, args),
    t.mutation(movieApi.create, { ...args, intentId: "cinemeta-add-concurrent" }),
  ]);
  expect(first).toMatchObject({ created: true });
  expect(concurrent.id).toBe(first.id);
  expect(await t.mutation(movieApi.create, args)).toEqual({ id: first.id, created: false });
  expect(await t.mutation(movieApi.create, { ...args, intentId: "different-intent", title: "Other display title" })).toEqual({ id: first.id, created: false });
  await expect(t.mutation(movieApi.create, { ...args, title: "Changed" })).rejects.toThrow("different submission");
  const distinct = await t.mutation(movieApi.create, { intentId: "manual-same-title", title: "Shared Film" });
  expect(distinct.id).not.toBe(first.id);
  expect(await t.query(movieApi.providerMatches, { ids: ["tt1234567", "tt7654321"] })).toEqual([{ id: "tt1234567", itemId: first.id }]);
  const result = await t.query(movieApi.list, { paginationOpts });
  expect(result.page.map((row: any) => row._id)).toEqual(expect.arrayContaining([first.id, distinct.id]));
  expect(result.page.find((row: any) => row._id === first.id)).not.toHaveProperty("note");
  expect(result.page.find((row: any) => row._id === first.id)).not.toHaveProperty("source");
  expect(await t.query(movieApi.get, { id: String(first.id) })).toMatchObject({ source: { canonicalUrl: "https://www.imdb.com/title/tt1234567/" } });
});

test("movie validation and legacy lifecycle history preserve explicit unknowns", async () => {
  const t = await fixture();
  const { id } = await t.mutation(movieApi.create, { intentId: "unknown-count-create", title: "Unknown count", provider: { id: "tt1234572" } });
  await t.mutation(movieApi.updateCount, { id, intentId: "unknown-count", change: { kind: "correct", value: null, expected: 0 } });
  await expect(t.mutation(movieApi.updateCount, { id, intentId: "unknown-increment", change: { kind: "increment" } })).rejects.toThrow("unknown");
  await expect(t.mutation(movieApi.updateCount, { id, intentId: "unknown-fraction", change: { kind: "correct", value: 1.5, expected: null } })).rejects.toThrow("whole number");
  await t.mutation(movieApi.updateCount, { id, intentId: "unknown-correct", change: { kind: "correct", value: 2, expected: null } });
  await expect(t.mutation(movieApi.editDetails, { id, intentId: "bad-year", expectedRevision: 0, title: "Unknown count", details: { year: 1799 } })).rejects.toThrow("1800");
  await expect(t.mutation(movieApi.editDetails, { id, intentId: "bad-runtime", expectedRevision: 0, title: "Unknown count", details: { runtime: 0 } })).rejects.toThrow("positive");
  await t.mutation(movieApi.editDetails, { id, intentId: "clear-director", expectedRevision: 0, title: "Unknown count", details: { director: null } });
  await t.mutation(movieApi.editDetails, { id, intentId: "clear-director-again", expectedRevision: 1, title: "Unknown count", details: { director: null } });
  const target = await t.query(movieInternal.enrichmentTarget, { id });
  expect(target).toEqual({ providerId: "tt1234572", revision: 1 });
  await t.mutation(movieInternal.applyEnrichment, { id, providerId: "tt1234572", revision: 1, details: { director: "Should not reappear" } });
  expect(await t.query(movieApi.get, { id: String(id) })).toMatchObject({ details: { director: null }, detailsRevision: 1 });
});

test("movie lifecycle preserves unknowns, checks stale writes, and keeps count changes out of history", async () => {
  const t = await fixture();
  const { id } = await t.mutation(movieApi.create, { intentId: "lifecycle-create", title: "Lifecycle", provider: { id: "tt1234568" } });
  expect(await t.query(movieApi.get, { id: String(id) })).toMatchObject({ consumptionCount: 0, rating: null, revisit: null, details: {} });
  await t.mutation(movieApi.editDetails, { id, intentId: "details-edit", expectedRevision: 0, title: "Edited", details: { runtime: 103, plot: null, director: "Ada" } });
  await expect(t.mutation(movieApi.editDetails, { id, intentId: "details-stale", expectedRevision: 0, title: "Stale", details: {} })).rejects.toThrow("changed");
  await t.mutation(movieApi.updatePersonal, { id, intentId: "rating-set", change: { field: "rating", value: 8, expected: null } });
  await expect(t.mutation(movieApi.updatePersonal, { id, intentId: "rating-stale", change: { field: "rating", value: 7, expected: null } })).rejects.toThrow("changed");
  await t.mutation(movieApi.updatePersonal, { id, intentId: "note-set", change: { field: "note", value: "Personal", expected: "" } });
  await t.mutation(movieApi.updatePersonal, { id, intentId: "revisit-set", change: { field: "revisit", value: false, expected: null } });
  await t.mutation(movieApi.updatePersonal, { id, intentId: "status-set", change: { field: "status", value: "in_progress", expected: "watchlist" } });
  await t.mutation(movieApi.updateCount, { id, intentId: "count-correct", change: { kind: "correct", value: 0, expected: 0 } });
  await t.mutation(movieApi.updateCount, { id, intentId: "count-increment", change: { kind: "increment" } });
  await t.mutation(movieApi.updateCount, { id, intentId: "count-increment", change: { kind: "increment" } });
  const item = await t.query(movieApi.get, { id: String(id) });
  expect(item).toMatchObject({ title: "Edited", note: "Personal", rating: 8, revisit: false, consumptionCount: 1, details: { runtime: 103, plot: null, director: "Ada" }, detailsRevision: 1 });
  const history = await t.query(movieApi.activityFor, { id, paginationOpts });
  expect(history.page.map((row: any) => row.meaning)).toEqual(expect.arrayContaining(["item_added", "details_edited", "rating_changed", "note_added", "revisit_changed", "status_changed"]));
  expect(history.page.find((row: any) => row.meaning === "status_changed").payload).toEqual({ from: "watchlist", to: "in_progress" });
  expect(history.page.some((row: any) => row.meaning.includes("count") || row.meaning.includes("watch"))).toBe(false);
  expect(history.page.every((row: any) => row.occurredAt === null)).toBe(true);
  await t.mutation(movieApi.updateCount, { id, intentId: "count-unknown", change: { kind: "correct", value: null, expected: 1 } });
  expect(await t.query(movieApi.get, { id: String(id) })).toMatchObject({ consumptionCount: null });
});

test("remove immediately hides item, removes provider identity, and preserves deleted intent receipt", async () => {
  const t = await fixture();
  const args = { intentId: "remove-create", title: "Remove me", provider: { id: "tt1234569" } };
  const { id } = await t.mutation(movieApi.create, args);
  await t.mutation(movieApi.remove, { id, intentId: "remove-intent" });
  await t.mutation(movieApi.remove, { id, intentId: "remove-intent" });
  expect(await t.query(movieApi.get, { id: String(id) })).toBeNull();
  expect(await t.query(movieApi.providerMatches, { ids: ["tt1234569"] })).toEqual([]);
  await expect(t.mutation(movieApi.create, args)).rejects.toThrow("deleted");
  await expect(t.mutation(movieApi.remove, { id, intentId: "remove-create" })).rejects.toThrow("different submission");
  expect((await t.query(movieApi.activityFor, { id, paginationOpts })).page).toEqual([]);
});

  test("enrichment is revision and provider safe and never overwrites explicit values", async () => {
  const t = await fixture();
  const { id } = await t.mutation(movieApi.create, { intentId: "enrich-create", title: "Enrich", year: 2020, provider: { id: "tt1234570" } });
  const target = await t.query(movieInternal.enrichmentTarget, { id });
  expect(target).toEqual({ providerId: "tt1234570", revision: 0 });
  const applied = await t.mutation(movieInternal.applyEnrichment, { id, providerId: "tt1234570", revision: 0, details: { year: 2021, runtime: 111, director: "Enriched", imdbRating: 7.5 }, posterUrl: "https://images.example/fallback.jpg" });
  expect(applied).toEqual({ applied: true, stale: false });
  expect(await t.query(movieApi.get, { id: String(id) })).toMatchObject({ details: { year: 2020, runtime: 111, director: "Enriched" }, detailsRevision: 1 });
  expect(await t.mutation(movieInternal.applyEnrichment, { id, providerId: "tt1234570", revision: 0, details: { plot: "stale" } })).toEqual({ applied: false, stale: true });
});

test("custom cover replacement is revision-checked, referenced, and safely released", async () => {
  const t = await fixture();
  const { id } = await t.mutation(movieApi.create, { intentId: "cover-create", title: "Cover fixture" });
  const createAssets = async () => t.run(async (ctx: any) => ({
    detailId: await ctx.storage.store(new Blob(["detail bytes"], { type: "image/jpeg" })),
    galleryId: await ctx.storage.store(new Blob(["gallery bytes"], { type: "image/jpeg" })),
  }));
  const firstJob = await t.mutation(movieInternal.beginCustomCover, { id, intentId: "cover-one", expectedRevision: 0, fingerprint: "cover-fp-1" });
  const firstAssets = await createAssets();
  expect(await t.mutation(movieInternal.finishCustomCover, { id, intentId: "cover-one", revision: firstJob.revision, ...firstAssets })).toBe(true);
  expect(await t.query(movieApi.get, { id: String(id) })).toMatchObject({ coverMode: "custom", coverRevision: 1 });
  expect(await t.run(async (ctx: any) => Boolean(await ctx.db.system.get(firstAssets.detailId) && await ctx.db.system.get(firstAssets.galleryId)))).toBe(true);

  const secondJob = await t.mutation(movieInternal.beginCustomCover, { id, intentId: "cover-two", expectedRevision: 1, fingerprint: "cover-fp-2" });
  await expect(t.mutation(movieInternal.finishCustomCover, { id, intentId: "cover-two", revision: secondJob.revision, ...firstAssets })).rejects.toThrow("unshared");
  expect(await t.query(movieApi.get, { id: String(id) })).toMatchObject({ coverMode: "custom", coverRevision: secondJob.revision });
  expect(await t.run(async (ctx: any) => Boolean(await ctx.db.system.get(firstAssets.detailId) && await ctx.db.system.get(firstAssets.galleryId)))).toBe(true);
  const lateAssets = await createAssets();
  await t.mutation(movieApi.setArtwork, { id, intentId: "cover-removed", expectedRevision: secondJob.revision, choice: { kind: "removed" } });
  expect(await t.mutation(movieInternal.finishCustomCover, { id, intentId: "cover-two", revision: secondJob.revision, ...lateAssets })).toBe(false);
  expect(await t.query(movieApi.get, { id: String(id) })).toMatchObject({ coverMode: "removed", coverUrl: null });
  expect(await t.run(async (ctx: any) => Boolean(await ctx.db.system.get(firstAssets.detailId) || await ctx.db.system.get(firstAssets.galleryId)))).toBe(false);
  await t.mutation((internal as any).books.cleanupCoverAssets, { ids: [lateAssets.detailId, lateAssets.galleryId] });
  expect(await t.run(async (ctx: any) => Boolean(await ctx.db.system.get(lateAssets.detailId) || await ctx.db.system.get(lateAssets.galleryId)))).toBe(false);

  const interrupted = await t.mutation(movieInternal.beginCustomCover, { id, intentId: "cover-retry", expectedRevision: 3, fingerprint: "cover-retry-fingerprint" });
  await t.mutation(movieInternal.failCustomCover, { id, revision: interrupted.revision });
  const retried = await t.mutation(movieInternal.beginCustomCover, { id, intentId: "cover-retry", expectedRevision: 3, fingerprint: "cover-retry-fingerprint" });
  expect(retried).toMatchObject({ replay: false, revision: interrupted.revision });
  const retryAssets = await createAssets();
  expect(await t.mutation(movieInternal.finishCustomCover, { id, intentId: "cover-retry", revision: retried.revision, ...retryAssets })).toBe(true);
  expect(await t.query(movieApi.get, { id: String(id) })).toMatchObject({ coverMode: "custom", coverRevision: retried.revision });
});

test("remote artwork is distinct from provider art and completed custom intent never supersedes newer art", async () => {
  const t = await fixture();
  const { id } = await t.mutation(movieApi.create, { intentId: "art-create", title: "Art", provider: { id: "tt1234571", posterUrl: "https://images.example/provider.jpg" } });
  await t.mutation(movieApi.setArtwork, { id, intentId: "art-remote", expectedRevision: 0, choice: { kind: "remote", url: "https://images.example/override.jpg" } });
  expect(await t.query(movieApi.get, { id: String(id) })).toMatchObject({ providerPosterUrl: "https://images.example/provider.jpg", remoteCoverUrl: "https://images.example/override.jpg", coverUrl: "https://images.example/override.jpg" });
  await t.mutation(movieApi.setArtwork, { id, intentId: "art-restore", expectedRevision: 1, choice: { kind: "provider" } });
  expect(await t.query(movieApi.get, { id: String(id) })).toMatchObject({ providerPosterUrl: "https://images.example/provider.jpg", coverUrl: "https://images.example/provider.jpg" });
  const job = await t.mutation(movieInternal.beginCustomCover, { id, intentId: "custom-durable", expectedRevision: 2, fingerprint: "exact-custom" });
  const assets = await t.run(async (ctx: any) => ({ detailId: await ctx.storage.store(new Blob(["d"], { type: "image/jpeg" })), galleryId: await ctx.storage.store(new Blob(["g"], { type: "image/jpeg" })) }));
  expect(await t.mutation(movieInternal.finishCustomCover, { id, intentId: "custom-durable", revision: job.revision, ...assets })).toBe(true);
  await t.mutation(movieApi.setArtwork, { id, intentId: "art-removed-later", expectedRevision: 3, choice: { kind: "removed" } });
  await t.mutation(movieInternal.applyEnrichment, { id, providerId: "tt1234571", revision: 0, details: {}, posterUrl: "https://images.example/late-provider.jpg" });
  await expect(t.mutation(movieInternal.beginCustomCover, { id, intentId: "older-unfinished", expectedRevision: 3, fingerprint: "old-fingerprint" })).rejects.toThrow("Artwork changed");
  expect(await t.mutation(movieInternal.beginCustomCover, { id, intentId: "custom-durable", expectedRevision: 4, fingerprint: "exact-custom" })).toMatchObject({ replay: true });
  expect(await t.query(movieApi.get, { id: String(id) })).toMatchObject({ coverMode: "removed", coverUrl: null, providerPosterUrl: "https://images.example/provider.jpg" });
});

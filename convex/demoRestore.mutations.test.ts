import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { makeFunctionReference } from "convex/server";
import schema from "./schema";
import { api, internal } from "./_generated/api";

declare global { interface ImportMeta { glob(pattern: string): Record<string, () => Promise<any>> } }
const modules = Object.fromEntries(Object.entries(import.meta.glob("./**/*.{ts,js}"))
  .filter(([path]) => !path.includes(".test.") && !path.endsWith("/vitest.config.ts"))) as Record<string, () => Promise<any>>;
const capture = makeFunctionReference<"mutation">("demoRestore:beginBaseline");
const advanceCapture = makeFunctionReference<"mutation">("demoRestore:captureNext");
const startRestore = makeFunctionReference<"mutation">("demoRestore:start");
const advanceRestore = makeFunctionReference<"mutation">("demoRestore:advance");
const status = makeFunctionReference<"query">("demoRestore:status");
const lifecycle = makeFunctionReference<"query">("runtime:lifecycle");
const cleanupAssets = makeFunctionReference<"mutation">("books:cleanupCoverAssets");
const failOperation = makeFunctionReference<"mutation">("demoRestore:fail");

test("captured demo baseline restores the complete linked graph with fresh item IDs", async () => {
  const t = convexTest(schema, modules);
  await t.mutation(internal.runtime.setLibraryMode, { mode: "demo" });
  expect(await t.query(lifecycle, {})).toEqual({ generation: 0, status: "ready", busy: false });
  const assets = await t.run(async ctx => ({
    detailId: await ctx.storage.store(new Blob(["baseline detail"], { type: "image/jpeg" })),
    galleryId: await ctx.storage.store(new Blob(["baseline gallery"], { type: "image/jpeg" })),
  }));
  const fixture = await t.run(async ctx => {
    const itemId = await ctx.db.insert("items", {
      category: "movies", title: "Fixture Movie", originalCreationTime: Date.parse("2020-01-02T00:00:00.000Z"), details: { year: 2020 }, status: "completed", rating: 8,
      consumptionCount: null, revisit: null, note: "illustrative", source: { provider: "cinemeta", id: "movie-1", summary: "provider text" },
      sourceKey: "cinemeta:movie-1", titleSortV1: "fixture movie", ratingSortV1: 8, galleryUpdatedAtV1: 1,
      coverMode: "custom", customCover: assets, coverRevision: 1,
    });
    const intentId = await ctx.db.insert("itemIntents", { intentId: "fixture-intent", fingerprint: "fixture", category: "movies", itemId, deleted: false });
    const providerId = await ctx.db.insert("providerRecords", { category: "movies", provider: "cinemeta", providerId: "movie-1", itemId });
    await ctx.db.insert("coverReferences", { itemId, storageId: assets.detailId });
    await ctx.db.insert("coverReferences", { itemId, storageId: assets.galleryId });
    await ctx.db.insert("activity", { itemId, category: "movies", meaning: "item_added", payload: {}, occurredAt: null, recordedAt: Date.parse("2020-01-02T00:00:00.000Z") });
    await ctx.db.insert("activity", { itemId, category: "movies", meaning: "rating_changed", payload: { rating: 8 }, occurredAt: "2020-02-03T00:00:00.000Z", recordedAt: Date.parse("2020-02-04T00:00:00.000Z") });
    return { itemId, intentId, providerId, recordedAt: Date.parse("2020-02-04T00:00:00.000Z"), itemCreatedAt: Date.parse("2020-01-02T00:00:00.000Z") };
  });
  await t.run(async ctx => {
    const itemId = await ctx.db.insert("items", {
      category: "anime", title: "Fixture Anime", originalCreationTime: Date.parse("2021-01-02T00:00:00.000Z"), titleSortV1: "fixture anime", galleryUpdatedAtV1: 1, searchText: "Fixture Anime",
      year: 2021, totalEpisodes: 12, status: "in_progress", rating: null, ratingSortV1: 0, consumptionCount: null, revisit: null,
      note: "", source: { provider: "kitsu", id: "42", summary: "provider summary", canonicalUrl: "https://kitsu.io/anime/42" }, sourceKey: "kitsu:42",
    });
    await ctx.db.insert("providerRecords", { category: "anime", provider: "kitsu", providerId: "42", itemId });
    const eventId = await ctx.db.insert("activity", { itemId, category: "anime", meaning: "viewing_run_started", payload: { trackingAction: "start_new_run", actionId: "run-action-1" }, occurredAt: "2021-01-03T00:00:00.000Z", recordedAt: Date.parse("2021-01-04T00:00:00.000Z") });
    await ctx.db.insert("animeTracking", { itemId, revision: 1, runSequence: 1, runId: "run-1", startedAt: "2021-01-01T00:00:00.000Z", endedAt: null, activeSeasonKey: "s:1", marks: [{ from: 1, to: 2 }], completionCount: 0 });
    await ctx.db.insert("animeRuns", { itemId, runId: "run-1", sequence: 1, startedAt: "2021-01-01T00:00:00.000Z", endedAt: null, marks: [{ from: 1, to: 2 }] });
    await ctx.db.insert("animeActions", { itemId, actionId: "run-action-1", fingerprint: "fixture-action", type: "start_new_run", revision: 1, payload: { runId: "run-1", sequence: 1, meaning: "viewing_run_started" }, occurredAt: "2021-01-03T00:00:00.000Z", recordedAt: Date.parse("2021-01-05T00:00:00.000Z"), reversesActionId: null, eventId });
  });
  await t.run(async ctx => {
    const itemId = await ctx.db.insert("items", { category: "series", title: "Fixture Series", originalCreationTime: Date.parse("2022-01-02T00:00:00.000Z"), year: null, status: "in_progress", rating: null, consumptionCount: null, revisit: null, note: "", source: null });
    await ctx.db.insert("seriesTracking", { itemId, revision: 1, runSequence: 0, runId: null, activeSeasonKey: "s:1", completionBaseline: null, explicitCompletionCount: 0, latestCompletionActionId: null, latestCountCorrectionActionId: null });
    await ctx.db.insert("seriesActions", { itemId, runId: null, actionId: "series-action-1", fingerprint: "series-fixture", type: "start_tracking", revision: 1, payload: {}, occurredAt: "2022-01-03T00:00:00.000Z", recordedAt: Date.parse("2022-01-05T00:00:00.000Z"), reversesActionId: null });
  });
  const captureGeneration = await t.mutation(capture, {});
  for (let i = 0; i < 100; i++) {
    const state = await t.query(status, {});
    if (state.status === "ready") break;
    await t.mutation(advanceCapture, { generation: captureGeneration });
  }
  expect(await t.query(status, {})).toMatchObject({ status: "ready", baselineReady: true });
  await t.mutation(api.movies.create, { intentId: "post-baseline-transient", title: "Transient", year: 2024, expectedGeneration: 0 });
  await t.run(async ctx => {
    for (const ref of await ctx.db.query("coverReferences").withIndex("by_item", q => q.eq("itemId", fixture.itemId as any)).collect()) await ctx.db.delete(ref._id);
    await ctx.db.delete("items", fixture.itemId as any);
  });
  await t.mutation(cleanupAssets, { ids: [assets.detailId, assets.galleryId] });
  expect(await t.run(async ctx => Boolean(await ctx.db.system.get(assets.detailId)) && Boolean(await ctx.db.system.get(assets.galleryId)))).toBe(true);
  await t.run(async ctx => {
    await ctx.db.insert("items", { category: "games", title: "Transient", year: 2024, status: "watchlist", rating: null, consumptionCount: null, revisit: null, note: "", source: null });
  });
  const restoreGeneration = await t.mutation(startRestore, {});
  expect(await t.query(lifecycle, {})).toEqual({ generation: restoreGeneration, status: "restoring", busy: true });
  await expect(t.mutation(startRestore, {})).rejects.toThrow(/already active/i);
  await expect(t.mutation(advanceRestore, { generation: restoreGeneration + 1 })).rejects.toThrow(/generation is not active/i);
  await expect(t.mutation(api.movies.create, { intentId: "blocked-during-restore", title: "Must not write" })).rejects.toThrow(/paused/i);
  const delayedAsset = await t.run(ctx => ctx.storage.store(new Blob(["late artwork result"], { type: "image/jpeg" })));
  await t.mutation(cleanupAssets, { ids: [delayedAsset] });
  expect(await t.run(async ctx => Boolean(await ctx.db.system.get(delayedAsset)))).toBe(false);
  await t.mutation(cleanupAssets, { ids: [assets.detailId] });
  expect(await t.run(async ctx => Boolean(await ctx.db.system.get(assets.detailId)))).toBe(true);
  for (let i = 0; i < 200; i++) {
    const state = await t.query(status, {});
    if (state.status === "ready") break;
    await t.mutation(advanceRestore, { generation: restoreGeneration });
  }
  const restored = await t.run(async ctx => ({
    items: await ctx.db.query("items").collect(),
    identities: await ctx.db.query("providerRecords").collect(),
    events: await ctx.db.query("activity").collect(),
    animeTracking: await ctx.db.query("animeTracking").collect(),
    animeRuns: await ctx.db.query("animeRuns").collect(),
    animeActions: await ctx.db.query("animeActions").collect(),
    intents: await ctx.db.query("itemIntents").collect(),
  }));
  expect(restored.items).toHaveLength(3);
  const movie = restored.items.find(item => item.category === "movies")!;
  const anime = restored.items.find(item => item.category === "anime")!;
  expect(movie).toMatchObject({ title: "Fixture Movie", note: "illustrative", source: { provider: "cinemeta", id: "movie-1" }, coverMode: "custom", customCover: assets });
  expect(movie._id).not.toBe(fixture.itemId);
  expect(restored.identities).toHaveLength(2);
  expect(restored.identities.map(row => row.itemId)).toContain(movie._id);
  expect(restored.identities.map(row => row.itemId)).toContain(anime._id);
  const movieEvent = restored.events.find(event => event.category === "movies" && event.meaning === "rating_changed")!;
  expect(movieEvent.itemId).toBe(movie._id);
  expect(movieEvent.occurredAt).toBe("2020-02-03T00:00:00.000Z");
  expect(movieEvent.recordedAt).toBe(fixture.recordedAt);
  expect(movie.originalCreationTime).toBe(fixture.itemCreatedAt);
  expect((await t.query(api.movies.get, { id: movie._id as any }))?._creationTime).toBe(fixture.itemCreatedAt);
  const history = await t.query(api.movies.activityFor, { id: movie._id as any, paginationOpts: { numItems: 20, cursor: null } });
  expect(history.page[0]._creationTime).toBe(fixture.recordedAt);
  expect(history.page.find(event => event.meaning === "item_added")?._creationTime).toBe(fixture.itemCreatedAt);
  expect(restored.animeTracking).toHaveLength(1);
  expect(restored.animeTracking[0]).toMatchObject({ itemId: anime._id, runId: "run-1", marks: [{ from: 1, to: 2 }] });
  expect(restored.animeRuns).toHaveLength(1);
  expect(restored.animeRuns[0].itemId).toBe(anime._id);
  expect(restored.animeActions).toHaveLength(1);
  expect(restored.animeActions[0].itemId).toBe(anime._id);
  expect(restored.events.some(event => event._id === restored.animeActions[0].eventId)).toBe(true);
  expect((await t.query(api.animeTracking.tracking, { id: anime._id as any }))?.actions[0].recordedAt).toBe("2021-01-05T00:00:00.000Z");
  const series = restored.items.find(item => item.category === "series")!;
  expect((await t.query(api.seriesTracking.tracking, { id: series._id as any }))?.actions[0].recordedAt).toBe("2022-01-05T00:00:00.000Z");
  expect(await t.run(async ctx => Boolean(await ctx.db.system.get(assets.detailId)) && Boolean(await ctx.db.system.get(assets.galleryId)))).toBe(true);
  expect(restored.intents).toContainEqual(expect.objectContaining({ intentId: "fixture-intent", itemId: movie._id, deleted: false }));
  expect(restored.intents.some(row => row.intentId === "post-baseline-transient")).toBe(false);
  await expect(t.mutation(api.movies.create, { intentId: "post-baseline-transient", title: "Transient", year: 2024 })).rejects.toThrow(/predates the last demo restore/i);
  await expect(t.mutation(api.movies.updatePersonal, { id: fixture.itemId, intentId: "stale-item-edit", change: { field: "note", value: "stale", expected: "illustrative" } })).rejects.toThrow(/no longer exists/i);
  expect(await t.query(status, {})).toMatchObject({ status: "ready", baselineReady: true });
  expect(await t.query(lifecycle, {})).toEqual({ generation: restoreGeneration, status: "ready", busy: false });
  await expect(t.mutation(api.movies.create, { intentId: "missing-post-restore-generation", title: "No token" })).rejects.toThrow(/expectedGeneration is required/i);
  await expect(t.mutation(api.movies.create, { intentId: "stale-generation-create", title: "Stale token", expectedGeneration: 0 })).rejects.toThrow(/changed/i);
  await expect(t.mutation(api.books.create, { retryKey: "stale-books-generation", title: "Books", author: "Author", source: { provider: "manual", id: "", summary: "" }, expectedGeneration: 0 })).rejects.toThrow(/changed/i);
  await expect(t.mutation(api.anime.create, { intentId: "stale-anime-generation", title: "Anime", year: null, totalEpisodes: null, expectedGeneration: 0 })).rejects.toThrow(/changed/i);
  await expect(t.mutation(api.series.create, { intentId: "stale-series-generation", title: "Series", expectedGeneration: 0 })).rejects.toThrow(/changed/i);
  await expect(t.mutation(api.games.create, { intentId: "stale-games-generation", title: "Games", expectedGeneration: 0 })).rejects.toThrow(/changed/i);
  await t.mutation(api.movies.create, { intentId: "current-generation-create", title: "Current token", expectedGeneration: restoreGeneration });
  await expect(t.mutation(api.books.resetDemo, { confirmation: "RESET_FICTIONAL_BOOKS_DEMO" })).rejects.toThrow(/legacy Books-only reset is disabled/i);
});

test("restore refuses unconfigured and personal deployments", async () => {
  const unconfigured = convexTest(schema, modules);
  await expect(unconfigured.mutation(startRestore, {})).rejects.toThrow(/policy is not configured/i);
  const personal = convexTest(schema, modules);
  await personal.mutation(internal.runtime.setLibraryMode, { mode: "personal" });
  await personal.mutation(api.movies.create, { intentId: "personal-create-without-generation", title: "Personal title" });
  await expect(personal.mutation(startRestore, {})).rejects.toThrow(/demo/i);
});

test("recapture removes abandoned snapshot generations in bounded steps without deleting live assets", async () => {
  const t = convexTest(schema, modules);
  await t.mutation(internal.runtime.setLibraryMode, { mode: "demo" });
  const asset = await t.run(ctx => ctx.storage.store(new Blob(["still in use"], { type: "image/jpeg" })));
  await t.run(async ctx => {
    const itemId = await ctx.db.insert("items", { category: "movies", title: "Still live", status: "watchlist", rating: null, consumptionCount: null, revisit: null, note: "", source: null, coverStorageId: asset, coverMode: "custom" });
    await ctx.db.insert("coverReferences", { itemId, storageId: asset });
  });
  const abandoned = await t.mutation(capture, {});
  for (let i = 0; i < 20; i++) {
    await t.mutation(advanceCapture, { generation: abandoned });
    if (await t.run(async ctx => Boolean(await ctx.db.query("demoRestoreSnapshots").withIndex("by_generation", q => q.eq("generation", abandoned)).first()))) break;
  }
  expect(await t.run(async ctx => await ctx.db.query("demoRestoreSnapshots").withIndex("by_generation", q => q.eq("generation", abandoned)).first())).toBeTruthy();
  await t.mutation(failOperation, { generation: abandoned, error: "intentional interrupted capture" });
  const replacement = await t.mutation(capture, {});
  expect(await t.query(status, {})).toMatchObject({ status: "capturing", phase: "cleanup_abandoned", generation: replacement });
  for (let i = 0; i < 50; i++) {
    const state = await t.query(status, {});
    if (state.baselineReady) break;
    await t.mutation(advanceCapture, { generation: replacement });
  }
  expect(await t.query(status, {})).toMatchObject({ status: "ready", baselineReady: true, baselineGeneration: replacement });
  expect(await t.run(async ctx => await ctx.db.query("demoRestoreSnapshots").withIndex("by_generation", q => q.eq("generation", abandoned)).first())).toBeNull();
  expect(await t.run(async ctx => await ctx.db.query("demoRestoreAssets").withIndex("by_generation_storage", q => q.eq("generation", abandoned)).first())).toBeNull();
  expect(await t.run(async ctx => Boolean(await ctx.db.system.get(asset)))).toBe(true);
});

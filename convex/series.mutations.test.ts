import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import schema from "./schema";
import { api, internal } from "./_generated/api";

declare global { interface ImportMeta { glob(pattern: string): Record<string, () => Promise<any>> } }
const modules = Object.fromEntries(Object.entries(import.meta.glob("./**/*.{ts,js}"))
  .filter(([path]) => !path.includes(".test.") && !path.endsWith("/vitest.config.ts"))) as Record<string, () => Promise<any>>;
const series = api.series; const internals = internal.series;
const page = { numItems: 50, cursor: null };
async function fixture() { const t = convexTest(schema, modules); await t.mutation(internal.runtime.setLibraryMode, { mode: "demo" }); return t; }
const selected = { id: "42", canonicalUrl: "https://www.tvmaze.com/shows/42/fixture-show", posterUrl: "https://static.tvmaze.com/uploads/images/medium_portrait/1.jpg", details: { totalSeasons: null, totalEpisodes: null, network: "Network", showStatus: "Ended", officialSite: "https://official.example/show", tvmazeRating: 8.2, description: "Provider synopsis", genres: ["Drama"] } };

test("TVmaze exact identity converges concurrent adds and retries without merging manual or distinct records", async () => {
  const t = await fixture(); const args = { intentId: "series-selected", title: "Fixture Show", year: 2020, provider: selected };
  const [first, concurrent] = await Promise.all([t.mutation(series.create, args), t.mutation(series.create, { ...args, intentId: "series-race" })]);
  expect(first.created).toBe(true); expect(concurrent.id).toBe(first.id); expect(await t.mutation(series.create, args)).toEqual({ id: first.id, created: false });
  expect(await t.query(series.providerMatches, { ids: ["42", "43"] })).toEqual([{ id: "42", itemId: first.id }]);
  const distinct = await t.mutation(series.create, { intentId: "different-show", title: "Fixture Show", provider: { ...selected, id: "43", canonicalUrl: "https://www.tvmaze.com/shows/43/another" } }); expect(distinct.id).not.toBe(first.id);
  const manual = await t.mutation(series.create, { intentId: "series-manual", title: "Fixture Show" }); expect(manual.id).not.toBe(first.id);
  expect(await t.query(series.get, { id: String(first.id) })).toMatchObject({ source: { provider: "tvmaze", id: "42", canonicalUrl: selected.canonicalUrl }, details: { network: "Network", description: "Provider synopsis" }, coverUrl: selected.posterUrl, note: "" });
  await expect(t.mutation(series.create, { ...args, title: "Changed" })).rejects.toThrow("different submission");
});

test("create rejects non-canonical TVmaze URLs and unbounded provider metadata before persistence", async () => {
  const t = await fixture();
  await expect(t.mutation(series.create, { intentId: "bad-url", title: "Bad URL", provider: { ...selected, canonicalUrl: `${selected.canonicalUrl}?redirect=elsewhere` } })).rejects.toThrow("identity");
  await expect(t.mutation(series.create, { intentId: "bad-details", title: "Bad Details", provider: { ...selected, details: { ...selected.details, description: "x".repeat(10_001) } } })).rejects.toThrow("description");
  expect((await t.query(series.list, { paginationOpts: page })).page).toEqual([]);
});

test("personal updates and detail edits are revision-checked; provider fields stay separate from notes", async () => {
  const t = await fixture(); const { id } = await t.mutation(series.create, { intentId: "series-edit", title: "A Show", provider: selected });
  await t.mutation(series.updatePersonal, { id, intentId: "series-note", change: { field: "note", value: "My private note", expected: "" } });
  await t.mutation(series.editDetails, { id, intentId: "series-details", expectedRevision: 0, title: "Renamed Show", year: null, details: { description: null, genres: [] } });
  const row = await t.query(series.get, { id: String(id) }); expect(row).toMatchObject({ title: "Renamed Show", year: null, yearCleared: true, note: "My private note", details: { description: null, genres: [], providerCleared: ["description", "genres"] }, detailsRevision: 1 });
  await expect(t.mutation(series.editDetails, { id, intentId: "stale-details", expectedRevision: 0, title: "Stale", details: {} })).rejects.toThrow("changed");
  await expect(t.mutation(series.updatePersonal, { id, intentId: "stale-note", change: { field: "note", value: "lost", expected: "" } })).rejects.toThrow("changed");
});

test("selected-ID enrichment applies only to unchanged revisions and never restores removed artwork", async () => {
  const t = await fixture(); const { id } = await t.mutation(series.create, { intentId: "series-enrich", title: "Sparse", provider: { id: "44", canonicalUrl: "https://www.tvmaze.com/shows/44/sparse", details: { totalSeasons: null, totalEpisodes: null, network: null, showStatus: null, officialSite: null, tvmazeRating: null, genres: [] } } });
  const target = await t.query(internals.enrichmentTarget, { id }); expect(target).toEqual({ providerId: "44", revision: 0, coverRevision: 0 });
  await t.mutation(series.setArtwork, { id, intentId: "remove-series-art", expectedRevision: 0, choice: { kind: "removed" } });
  expect(await t.mutation(internals.applyEnrichment, { id, providerId: "44", revision: 0, coverRevision: 0, details: { totalSeasons: 2, totalEpisodes: 22, network: "Network", showStatus: "Ended", officialSite: null, tvmazeRating: 7, description: "Synopsis", genres: ["Drama"], descriptionChecked: true, genresChecked: true }, year: 2022, posterUrl: "https://static.tvmaze.com/poster.jpg" })).toBe(true);
  expect(await t.query(series.get, { id: String(id) })).toMatchObject({ year: 2022, details: { totalSeasons: 2, totalEpisodes: 22, network: "Network", description: "Synopsis" }, coverMode: "removed", coverUrl: null });
  await t.mutation(series.editDetails, { id, intentId: "advance-revision", expectedRevision: 1, title: "Changed", details: {} });
  expect(await t.mutation(internals.applyEnrichment, { id, providerId: "44", revision: 0, coverRevision: 0, details: { totalSeasons: null, totalEpisodes: null, network: null, showStatus: null, officialSite: null, tvmazeRating: null, description: null, genres: [], descriptionChecked: true, genresChecked: true }, year: 2020, posterUrl: null })).toBe(false);
});

test("custom cover replacement and removal release only unreferenced Series assets", async () => {
  const t = await fixture();
  const { id } = await t.mutation(series.create, { intentId: "series-cover-item", title: "Cover fixture" });
  const job = await t.mutation(internals.beginCustomCover, { id, intentId: "series-cover-save", expectedRevision: 0, fingerprint: "cover-fingerprint" });
  const assets = await t.run(async ctx => ({
    detailId: await ctx.storage.store(new Blob(["detail"], { type: "image/jpeg" })),
    galleryId: await ctx.storage.store(new Blob(["gallery"], { type: "image/jpeg" })),
  }));
  expect(await t.mutation(internals.finishCustomCover, { id, intentId: "series-cover-save", revision: job.revision, ...assets })).toBe(true);
  expect(await t.query(series.get, { id: String(id) })).toMatchObject({ coverMode: "custom", coverRevision: 1 });
  await t.mutation(series.setArtwork, { id, intentId: "series-cover-remove", expectedRevision: 1, choice: { kind: "removed" } });
  expect(await t.query(series.get, { id: String(id) })).toMatchObject({ coverMode: "removed", coverUrl: null });
  expect(await t.run(async ctx => Boolean(await ctx.db.system.get(assets.detailId) || await ctx.db.system.get(assets.galleryId)))).toBe(false);
});

test("Books demo reset leaves Series items and their active tracking untouched", async () => {
  const t = await fixture();
  const { id } = await t.mutation(series.create, { intentId: "series-reset-isolation", title: "Keep Series" });
  await t.mutation(api.seriesTracking.command, { id, command: { type: "start_tracking", actionId: "start-before-reset", expectedRevision: 0 } });
  await t.mutation(api.books.resetDemo, { confirmation: "RESET_FICTIONAL_BOOKS_DEMO" });
  expect((await t.query(series.get, { id: String(id) }))?.title).toBe("Keep Series");
  expect(await t.query(api.seriesTracking.tracking, { id })).toMatchObject({ tracked: true, activeRun: { sequence: 1 } });
});

test("permanent removal cleans provider identity and activity and tombstones the add intent", async () => {
  const t = await fixture(); const args = { intentId: "series-add-remove", title: "Gone", provider: selected }; const { id } = await t.mutation(series.create, args);
  const job = await t.mutation(internals.beginCustomCover, { id, intentId: "cover-before-delete", expectedRevision: 0, fingerprint: "cover-before-delete-fp" });
  const cover = await t.run(async ctx => ({ detailId: await ctx.storage.store(new Blob(["d"], { type: "image/jpeg" })), galleryId: await ctx.storage.store(new Blob(["g"], { type: "image/jpeg" })) }));
  expect(await t.mutation(internals.finishCustomCover, { id, intentId: "cover-before-delete", revision: job.revision, ...cover })).toBe(true);
  await t.mutation(series.remove, { id, intentId: "series-remove" }); await expect(t.mutation(series.create, args)).rejects.toThrow("deleted");
  expect(await t.query(series.get, { id: String(id) })).toBeNull(); expect(await t.query(series.providerMatches, { ids: ["42"] })).toEqual([]);
  await t.finishInProgressScheduledFunctions(); expect((await t.query(series.activityFor, { id, paginationOpts: page })).page).toEqual([]);
  expect(await t.run(async ctx => Boolean(await ctx.db.system.get(cover.detailId) || await ctx.db.system.get(cover.galleryId)))).toBe(false);
});

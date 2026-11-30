import { convexTest } from "convex-test";
import { v } from "convex/values";
import { expect, test, vi } from "vitest";
import { mutation as trackedMutation } from "./activityOverviewWrites";
import schema from "./schema";
import { api, internal } from "./_generated/api";

declare global { interface ImportMeta { glob(pattern: string): Record<string, () => Promise<any>> } }
const modules = Object.fromEntries(Object.entries(import.meta.glob("./**/*.{ts,js}"))
  .filter(([path]) => !path.includes(".test.") && !path.endsWith("/vitest.config.ts"))) as Record<string, () => Promise<any>>;
const wrapperTestFunctions = {
  replaceItemNote: trackedMutation({
    args: { id: v.id("items"), note: v.string() },
    returns: v.null(),
    handler: async (ctx, { id, note }) => {
      const row = await ctx.db.get(id);
      if (!row) throw new Error("missing item");
      const { _id, _creationTime, ...document } = row;
      await ctx.db.replace(id, { ...document, note });
      return null;
    },
  }),
};
const modulesWithWrapperTest = { ...modules, "./activityOverviewWrapperTest.ts": async () => wrapperTestFunctions };

async function revision(t: ReturnType<typeof convexTest>) {
  return await t.run(async ctx => (await ctx.db.query("activityOverviewControl").first())?.revision ?? 0);
}

test("mutation wrapper pins all source-table changes and ignores replays/no-op writes", async () => {
  const t = convexTest(schema, modules);
  await t.mutation(internal.runtime.setLibraryMode, { mode: "personal" });
  expect(await revision(t)).toBe(0);
  const args = { title: "Control fixture", author: "Test", retryKey: "activity-control-create", source: { provider: "manual", id: "", summary: "" } };
  const { id } = await t.mutation(api.books.create, args);
  expect(await revision(t)).toBe(1);
  await t.mutation(api.books.create, args);
  expect(await revision(t)).toBe(1);
  await t.mutation(api.books.saveRating, { id, rating: 0 });
  expect(await revision(t)).toBe(2);
  await t.mutation(api.books.saveRating, { id, rating: 0 });
  expect(await revision(t)).toBe(2);
  await t.mutation(api.books.removeCover, { id });
  expect(await revision(t)).toBe(3);
});

test("wrapper includes detail patches, tracking action logs, deletes, and rolls back failed writes", async () => {
  const t = convexTest(schema, modules);
  await t.mutation(internal.runtime.setLibraryMode, { mode: "demo" });
  const { id: animeId } = await t.mutation(api.anime.create, { title: "Anime control", year: 2020, totalEpisodes: 2, intentId: "control-anime" });
  const afterCreate = await revision(t); expect(afterCreate).toBe(1);
  await t.mutation(api.animeTracking.command, { id: animeId, command: { type: "log_completion", actionId: "control-log", expectedRevision: 0 } });
  expect(await revision(t)).toBe(2);
  await t.mutation(api.animeTracking.command, { id: animeId, command: { type: "log_completion", actionId: "control-log", expectedRevision: 0 } });
  expect(await revision(t)).toBe(2);
  const { id: seriesId } = await t.mutation(api.series.create, { title: "Series control", intentId: "control-series" });
  await t.mutation(api.seriesTracking.command, { id: seriesId, command: { type: "mark_only", actionId: "control-mark", expectedRevision: 0, season: 1, episode: 1 } });
  expect(await revision(t)).toBe(4);
  const beforeFail = await revision(t);
  await expect(t.mutation(internal.books.createThenFailForTest, {})).rejects.toThrow("Injected test failure");
  expect(await revision(t)).toBe(beforeFail);
  await t.mutation(api.anime.remove, { id: animeId });
  expect(await revision(t)).toBe(beforeFail + 1);
});

test("wrapper recognizes watched-table replace and avoids no-op revision bumps", async () => {
  const t = convexTest(schema, modulesWithWrapperTest);
  await t.mutation(internal.runtime.setLibraryMode, { mode: "personal" });
  const { id } = await t.mutation(api.books.create, { title: "Replace fixture", author: "Test", retryKey: "replace-fixture", source: { provider: "manual", id: "", summary: "" } });
  const replace = (api as any).activityOverviewWrapperTest.replaceItemNote;
  await t.mutation(replace, { id, note: "changed by replace" });
  expect(await revision(t)).toBe(2);
  await t.mutation(replace, { id, note: "changed by replace" });
  expect(await revision(t)).toBe(2);
});

test("Activity visibility jobs aggregate only the bounded category subset and isolate follow-up pages", async () => {
  vi.useFakeTimers();
  try {
    const t = convexTest(schema, modules);
    await t.mutation(internal.runtime.setLibraryMode, { mode: "demo" });
    const { id: animeId } = await t.mutation(api.anime.create, { title: "Visible anime", year: 2024, totalEpisodes: 2, intentId: "scope-anime" });
    await t.run(ctx => ctx.db.patch(animeId, { details: { genres: ["Animation"] }, rating: 0 }));
    await t.mutation(api.animeTracking.command, { id: animeId, command: { type: "log_completion", actionId: "scope-anime-completion", expectedRevision: 0 } });
    const { id: bookId } = await t.mutation(api.books.create, { title: "Hidden book", author: "Test", retryKey: "scope-book", source: { provider: "manual", id: "", summary: "" } });
    await t.run(ctx => ctx.db.patch(bookId, { genres: ["Literature"], consumptionCount: 0 }));
    await t.mutation(api.books.logRead, { id: bookId, intentId: "scope-book-read" });

    const scoped = await t.mutation((api as any).activityOverview.start, { categories: ["anime"] });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const overview: any = await t.query((api as any).activityOverview.overview, { jobId: scoped.jobId, page: "journal" });
    expect(overview).toMatchObject({ status: "ready", totals: { completionLogs: 1, additions: 1 }, appreciation: { ratedCount: 1, unratedCount: 0, meanRating: 0 }, genreCoverage: { eligibleTitleCount: 1, missingGenreTitleCount: 0 } });
    expect(overview.page.total).toBe(1);
    expect(overview.page.items.map((item: any) => item.category)).toEqual(["anime"]);
    const additions: any = await t.query((api as any).activityOverview.overview, { jobId: scoped.jobId, page: "additions" });
    expect(additions.page).toMatchObject({ total: 1, items: [{ category: "anime" }] });
    const genres: any = await t.query((api as any).activityOverview.overview, { jobId: scoped.jobId, page: "genres" });
    expect(genres.page.items).toMatchObject([{ genre: "Animation", titleCount: 1, appreciation: { ratedCount: 1, unratedCount: 0, meanRating: 0 } }]);
    const hiddenRecords: any = await t.query((api as any).activityOverview.titleRecords, { jobId: scoped.jobId, itemId: bookId, scope: "all" });
    expect(hiddenRecords).toMatchObject({ total: 0, records: [], hasMore: false });
    const hiddenGenreTitles: any = await t.query((api as any).activityOverview.genreTitles, { jobId: scoped.jobId, genreKey: "literature" });
    expect(hiddenGenreTitles).toMatchObject({ titleCount: 0, titles: [] });

    const sameScope = await t.mutation((api as any).activityOverview.start, { categories: ["anime"] });
    expect(sameScope.jobId).toBe(scoped.jobId);
    const reordered = await t.mutation((api as any).activityOverview.start, { categories: ["books", "anime"] });
    const canonical = await t.mutation((api as any).activityOverview.start, { categories: ["anime", "books"] });
    expect(canonical.jobId).toBe(reordered.jobId);
    await expect(t.mutation((api as any).activityOverview.start, { category: "books", categories: ["anime"] })).rejects.toThrow("not visible");
    await expect(t.mutation((api as any).activityOverview.start, { categories: ["anime", "anime"] })).rejects.toThrow("unique subset");
  } finally {
    vi.useRealTimers();
  }
});

test("Activity build publishes reconciled retained marks, recorded-time totals, and cursor pages", async () => {
  vi.useFakeTimers();
  try {
    const t = convexTest(schema, modules);
    await t.mutation(internal.runtime.setLibraryMode, { mode: "demo" });
    const { id } = await t.mutation(api.anime.create, { title: "Snapshot anime", status: "in_progress", year: 2024, totalEpisodes: 3, intentId: "activity-build-item" });
    await t.mutation(api.animeTracking.command, { id, command: { type: "mark_only", actionId: "activity-mark", expectedRevision: 0, seasonKey: "anime:main", episode: 1 } });
    await t.mutation(api.animeTracking.command, { id, command: { type: "log_completion", actionId: "activity-completion", expectedRevision: 1 } });
    const built = await t.mutation((api as any).activityOverview.start, { category: "anime" });
    expect(built.status).toBe("preparing");
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const status = await t.query((api as any).activityOverview.status, { jobId: built.jobId });
    expect(status.status).toBe("ready");
    const overview = await t.query((api as any).activityOverview.overview, { jobId: built.jobId, page: "journal" });
    expect(overview.status).toBe("ready");
    expect(overview.totals).toMatchObject({ completionLogs: 1, episodeMarksAdded: 1 });
    expect(overview.page).toMatchObject({ kind: "journal", total: 1, hasMore: false });
    const history = await t.query((api as any).activityOverview.titleRecords, { jobId: built.jobId, itemId: id, scope: "activity" });
    expect(history.records.map((r: any) => r.kind)).toEqual(["progress", "completion"]);
  } finally {
    vi.useRealTimers();
  }
});

test("a logged movie watch counts as a completion in Activity", async () => {
  vi.useFakeTimers();
  try {
    const t = convexTest(schema, modules);
    await t.mutation(internal.runtime.setLibraryMode, { mode: "demo" });
    const { id } = await t.mutation(api.movies.create, { title: "Watched movie", year: 2020, intentId: "movie-watch-item" });
    await t.mutation(api.movies.updateCount, { id, intentId: "movie-watch-log", change: { kind: "increment" } });
    const built = await t.mutation((api as any).activityOverview.start, { category: "movies" });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const overview = await t.query((api as any).activityOverview.overview, { jobId: built.jobId, page: "journal" });
    expect(overview.totals).toMatchObject({ completionLogs: 1 });
  } finally {
    vi.useRealTimers();
  }
});

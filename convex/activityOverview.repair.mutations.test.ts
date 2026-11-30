import { convexTest } from "convex-test";
import { expect, test, vi } from "vitest";
import schema from "./schema";
import { api, internal } from "./_generated/api";

declare global { interface ImportMeta { glob(pattern: string): Record<string, () => Promise<any>> } }
const modules = Object.fromEntries(Object.entries(import.meta.glob("./**/*.{ts,js}"))
  .filter(([path]) => !path.includes(".test.") && !path.endsWith("/vitest.config.ts"))) as Record<string, () => Promise<any>>;

test("later removal and undo reconcile earlier periods without crossing item action IDs", async () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date("2025-01-01T00:00:00Z"));
    const t = convexTest(schema, modules);
    await t.mutation(internal.runtime.setLibraryMode, { mode: "demo" });
    const a = (await t.mutation(api.anime.create, { title: "First", year: 2024, totalEpisodes: 3, intentId: "period-first" })).id;
    const b = (await t.mutation(api.anime.create, { title: "Second", year: 2024, totalEpisodes: 3, intentId: "period-second" })).id;
    vi.setSystemTime(new Date("2025-01-02T00:00:00Z"));
    for (const id of [a, b]) await t.mutation(api.animeTracking.command, { id, command: { type: "mark_only", actionId: "shared-mark", expectedRevision: 0, episode: 1 } });
    await t.mutation(api.animeTracking.command, { id: a, command: { type: "log_completion", actionId: "completion", expectedRevision: 1, occurredAt: null } });
    vi.setSystemTime(new Date("2025-01-04T00:00:00Z"));
    await t.mutation(api.animeTracking.command, { id: a, command: { type: "undo", actionId: "undo", targetActionId: "completion", expectedRevision: 2 } });
    await t.mutation(api.animeTracking.command, { id: a, command: { type: "unmark", actionId: "unmark", expectedRevision: 3, episode: 1 } });
    const job = await t.mutation((api as any).activityOverview.start, { category: "anime", from: "2025-01-02T00:00:00Z", to: "2025-01-03T00:00:00Z" });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const overview = await t.query((api as any).activityOverview.overview, { jobId: job.jobId, page: "journal" });
    expect(overview.status).toBe("ready");
    expect(overview.totals).toMatchObject({ episodeMarksAdded: 1, completionLogs: 0 });
    expect(overview.genreCoverage).toMatchObject({ eligibleTitleCount: 1, missingGenreTitleCount: 1 });
    const history = await t.query((api as any).activityOverview.titleRecords, { jobId: job.jobId, itemId: a, scope: "activity" });
    expect(history.records.find((r: any) => r.kind === "correction")?.context).toEqual({ actionId: "completion", occurredAt: null });
  } finally { vi.useRealTimers(); }
});

test("episode action records preserve bounded anime and series context while reversed actions are corrections", async () => {
  vi.useFakeTimers();
  try {
    const t = convexTest(schema, modules);
    await t.mutation(internal.runtime.setLibraryMode, { mode: "demo" });
    const anime = (await t.mutation(api.anime.create, { title: "Anime actions", year: 2025, totalEpisodes: 5, intentId: "activity-anime-actions" })).id;
    const series = (await t.mutation(api.series.create, { title: "Series actions", intentId: "activity-series-actions" })).id;
    const reversed = (await t.mutation(api.series.create, { title: "Reversed series action", status: "in_progress", intentId: "activity-reversed-series" })).id;
    await t.mutation(api.animeTracking.command, { id: anime, command: { type: "mark_through", actionId: "anime-through", expectedRevision: 0, episode: 3 } });
    await t.mutation(api.animeTracking.command, { id: anime, command: { type: "unmark", actionId: "anime-unmark", expectedRevision: 1, episode: 2 } });
    await t.mutation(api.seriesTracking.command, { id: series, command: { type: "mark_through", actionId: "series-through", expectedRevision: 0, season: 2, episode: 3 } });
    await t.mutation(api.seriesTracking.command, { id: reversed, command: { type: "mark_only", actionId: "series-reversed-mark", expectedRevision: 0, season: 1, episode: 4 } });
    await t.mutation(api.seriesTracking.command, { id: reversed, command: { type: "undo", actionId: "series-reverse", targetActionId: "series-reversed-mark", expectedRevision: 1 } });

    const job = await t.mutation((api as any).activityOverview.start, {});
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const recordsFor = async (itemId: typeof anime) => (await t.query((api as any).activityOverview.titleRecords, { jobId: job.jobId, itemId, scope: "activity" })).records;
    const animeRecords: any[] = await recordsFor(anime);
    const seriesRecords: any[] = await recordsFor(series);
    const reversedRecords: any[] = await recordsFor(reversed);

    expect(animeRecords.find(r => r.context?.actionType === "mark_through")).toMatchObject({
      description: "Marked episodes through 3",
      context: { actionType: "mark_through", additions: [1, 2, 3], removals: [] },
    });
    expect(animeRecords.find(r => r.context?.actionType === "unmark")).toMatchObject({
      description: "Unmarked episode 2",
      context: { actionType: "unmark", additions: [], removals: [2] },
    });
    expect(seriesRecords.find(r => r.context?.actionType === "mark_through")).toMatchObject({
      description: "Marked episodes through 3 in season 2",
      context: { actionType: "mark_through", seasonKey: "s:2", additions: [1, 2, 3], removals: [] },
    });
    expect(reversedRecords.map((r: any) => r.kind)).toEqual(["correction", "correction"]);
    expect(reversedRecords.map((r: any) => r.description)).toEqual(expect.arrayContaining(["Later reversed: mark only", "Reversed an earlier action"]));
  } finally { vi.useRealTimers(); }
});

test("scheduled large mark ranges stay paged and invalidation prevents stale publication", async () => {
  vi.useFakeTimers();
  try {
    const t = convexTest(schema, modules);
    await t.mutation(internal.runtime.setLibraryMode, { mode: "demo" });
    const { id } = await t.mutation(api.anime.create, { title: "Long", status: "in_progress", year: 2024, totalEpisodes: 250, intentId: "long-history" });
    await t.mutation(api.animeTracking.command, { id, command: { type: "mark_through", actionId: "large", expectedRevision: 0, episode: 220 } });
    const stale = await t.mutation((api as any).activityOverview.start, {});
    await t.mutation((internal as any).activityOverview.work, { jobId: stale.jobId });
    await t.mutation(api.animeTracking.command, { id, command: { type: "log_completion", actionId: "unknown", expectedRevision: 1, occurredAt: null } });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await t.run(ctx => ctx.db.get(stale.jobId))).toBeNull();
    expect(await t.query((api as any).activityOverview.status, { jobId: stale.jobId })).toMatchObject({ status: "preparing", current: false, retryable: true });
    expect(await t.query((api as any).activityOverview.overview, { jobId: stale.jobId, page: "journal" })).toMatchObject({ status: "preparing" });
    expect(await t.query((api as any).activityOverview.titleRecords, { jobId: stale.jobId, itemId: id, scope: "activity" })).toMatchObject({ status: "preparing" });
    expect(await t.query((api as any).activityOverview.genreTitles, { jobId: stale.jobId, genreKey: "drama" })).toMatchObject({ status: "preparing" });
    const job = await t.mutation((api as any).activityOverview.start, {});
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const result = await t.query((api as any).activityOverview.overview, { jobId: job.jobId, page: "journal" });
    expect(result.status).toBe("ready");
    expect(result.totals).toMatchObject({ episodeMarksAdded: 220, completionLogs: 1 });
    const history = await t.query((api as any).activityOverview.titleRecords, { jobId: job.jobId, itemId: id, scope: "activity", numItems: 1 });
    expect(history.total).toBe(2);
    expect(history.hasMore).toBe(true);
    const next = await t.query((api as any).activityOverview.titleRecords, { jobId: job.jobId, itemId: id, scope: "activity", numItems: 1, cursor: history.cursor });
    expect([...history.records, ...next.records].find((r: any) => r.kind === "completion").context.occurredAt).toBeNull();
    await expect(t.query((api as any).activityOverview.titleRecords, { jobId: job.jobId, itemId: id, scope: "all", numItems: 1, cursor: history.cursor })).rejects.toThrow("cursor");
    const other = await t.mutation((api as any).activityOverview.start, { category: "anime" });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    await expect(t.query((api as any).activityOverview.titleRecords, { jobId: other.jobId, itemId: id, scope: "activity", numItems: 1, cursor: history.cursor })).rejects.toThrow("cursor");
  } finally { vi.useRealTimers(); }
});

test("zero rating, overlapping genres, current artwork and failed-job cleanup", async () => {
  vi.useFakeTimers();
  try {
    const t = convexTest(schema, modules);
    await t.mutation(internal.runtime.setLibraryMode, { mode: "demo" });
    const { id } = await t.mutation(api.anime.create, { title: "Metadata", year: 2024, totalEpisodes: 1, intentId: "metadata-item" });
    await t.mutation(api.anime.editDetails, { id, intentId: "metadata-genres", expectedRevision: 0, title: "Metadata", details: { genres: ["Sci-Fi", "science fiction", "Drama"] } });
    await t.mutation(api.anime.updatePersonal, { id, intentId: "metadata-rating", change: { field: "rating", expected: null, value: 0 } });
    const artwork = (api as any).animeArtwork;
    const begin = await t.mutation(artwork.beginCustomCover, { id, intentId: "metadata-cover", expectedRevision: 0, fingerprint: "metadata-cover" });
    const assets = await t.run(async ctx => ({ detailId: await ctx.storage.store(new Blob(["detail"], { type: "image/jpeg" })), galleryId: await ctx.storage.store(new Blob(["gallery"], { type: "image/jpeg" })) }));
    await t.mutation(artwork.finishCustomCover, { id, intentId: "metadata-cover", revision: begin.revision, fingerprint: "metadata-cover", ...assets });
    const url = await t.run(ctx => ctx.storage.getUrl(assets.galleryId));
    await t.mutation(api.animeTracking.command, { id, command: { type: "log_completion", actionId: "metadata-completion", expectedRevision: 0 } });
    const job = await t.mutation((api as any).activityOverview.start, {});
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const get = () => t.query((api as any).activityOverview.overview, { jobId: job.jobId, page: "genres" });
    const first = await get();
    expect(first.status).toBe("ready");
    expect(first.appreciation).toEqual({ ratedCount: 1, unratedCount: 0, meanRating: 0 });
    expect(first.page.total).toBe(2);
    expect(first.page.items.find((g: any) => g.key === "science fiction").titleCount).toBe(1);
    const titles = await t.query((api as any).activityOverview.genreTitles, { jobId: job.jobId, genreKey: "science fiction" });
    expect(titles.titles[0].coverImage).toBe(url);
    // Model a failed partially staged job; the retry must discard its old rows and counters.
    await t.run(async ctx => { await ctx.db.patch(job.jobId, { status: "retryable_error", error: "injected fixture" }); });
    expect(await t.mutation((api as any).activityOverview.start, {})).toMatchObject({ jobId: job.jobId, status: "preparing" });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const retried = await get();
    expect(retried.status).toBe("ready");
    expect(retried.totals).toEqual(first.totals);
    expect(retried.appreciation).toEqual(first.appreciation);
    expect(retried.page.total).toBe(2);
  } finally { vi.useRealTimers(); }
});

test("five category event and action payloads produce distinct recorded activity", async () => {
  vi.useFakeTimers();
  try {
    const t = convexTest(schema, modules);
    await t.mutation(internal.runtime.setLibraryMode, { mode: "demo" });
    const book = (await t.mutation(api.books.create, { title: "Book", author: "Author", retryKey: "five-book", source: { provider: "manual", id: "", summary: "" } })).id;
    const anime = (await t.mutation(api.anime.create, { title: "Anime", year: null, totalEpisodes: 2, intentId: "five-anime" })).id;
    const movie = (await t.mutation(api.movies.create, { title: "Movie", intentId: "five-movie" })).id;
    const series = (await t.mutation(api.series.create, { title: "Series", intentId: "five-series" })).id;
    const game = (await t.mutation(api.games.create, { title: "Game", intentId: "five-game" })).id;
    await t.mutation(api.books.saveCount, { id: book, consumptionCount: 0, expectedCount: null });
    await t.mutation(api.books.logRead, { id: book, intentId: "five-read" });
    await t.mutation(api.animeTracking.command, { id: anime, command: { type: "mark_only", actionId: "five-mark", expectedRevision: 0, episode: 1 } });
    await t.mutation(api.movies.updatePersonal, { id: movie, intentId: "five-status", change: { field: "status", expected: "watchlist", value: "completed" } });
    await t.mutation(api.seriesTracking.command, { id: series, command: { type: "log_completion", actionId: "five-complete", expectedRevision: 0, occurredAt: null } });
    await t.mutation(api.games.logPlay, { id: game, intentId: "five-play" });
    const job = await t.mutation((api as any).activityOverview.start, {});
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const result = await t.query((api as any).activityOverview.overview, { jobId: job.jobId, page: "journal" });
    expect(result.status).toBe("ready");
    expect(result.totals).toMatchObject({ progressRecords: 1, completionLogs: 2, completedStatusRecords: 1, episodeMarksAdded: 1, additions: 5 });
    expect(result.genreCoverage).toMatchObject({ eligibleTitleCount: 4, missingGenreTitleCount: 4 });
    expect(new Set(result.page.items.map((x: any) => x.category))).toEqual(new Set(["books", "anime", "movies", "series", "games"]));
    const bookHistory = await t.query((api as any).activityOverview.titleRecords, { jobId: job.jobId, itemId: book, scope: "activity" });
    expect(bookHistory.records.map((r: any) => r.kind)).toEqual(expect.arrayContaining(["completion", "correction"]));
  } finally { vi.useRealTimers(); }
});

test("arbitrary saved rating contributes its exact value without invented buckets", async () => {
  vi.useFakeTimers();
  try {
    const t = convexTest(schema, modules);
    await t.mutation(internal.runtime.setLibraryMode, { mode: "demo" });
    const { id } = await t.mutation(api.anime.create, { title: "Fractional", year: null, totalEpisodes: 1, intentId: "fractional-item" });
    await t.mutation(api.anime.editDetails, { id, intentId: "fractional-genres", expectedRevision: 0, title: "Fractional", details: { genres: ["Drama"] } });
    await t.mutation(api.animeTracking.command, { id, command: { type: "log_completion", actionId: "fractional-completion", expectedRevision: 0 } });
    await t.run(ctx => ctx.db.patch(id, { rating: 7.3 }));
    const job = await t.mutation((api as any).activityOverview.start, {});
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const result = await t.query((api as any).activityOverview.overview, { jobId: job.jobId, page: "journal" });
    expect(result.status).toBe("ready");
    expect(result.totals.completionLogs).toBe(1);
    expect(result.appreciation).toEqual({ ratedCount: 1, unratedCount: 0, meanRating: 7.3 });
    const genres = await t.query((api as any).activityOverview.overview, { jobId: job.jobId, page: "genres" });
    expect(genres.page.items[0].appreciation).toEqual({ ratedCount: 1, unratedCount: 0, meanRating: 7.3 });
  } finally { vi.useRealTimers(); }
});

test("one long title history is read in complete bounded cursor pages", async () => {
  vi.useFakeTimers();
  try {
    const t = convexTest(schema, modules);
    await t.mutation(internal.runtime.setLibraryMode, { mode: "demo" });
    const { id } = await t.mutation(api.anime.create, { title: "History", year: null, totalEpisodes: 1, intentId: "many-records-item" });
    for (let i = 0; i < 61; i++) {
      await t.mutation(api.anime.updatePersonal, { id, intentId: `many-records-${i}`, change: { field: "note", expected: i === 0 ? "" : `note ${i - 1}`, value: `note ${i}` } });
    }
    const job = await t.mutation((api as any).activityOverview.start, {});
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    let cursor: string | null = null;
    const records: any[] = [];
    do {
      const page: any = await t.query((api as any).activityOverview.titleRecords, { jobId: job.jobId, itemId: id, scope: "all", numItems: 7, cursor });
      expect(page.total).toBe(62);
      expect(page.records.length).toBeLessThanOrEqual(7);
      records.push(...page.records);
      cursor = page.cursor;
    } while (cursor !== null);
    expect(records).toHaveLength(62);
    expect(new Set(records.map(r => r.id)).size).toBe(62);
    expect(records.filter(r => r.kind === "addition")).toHaveLength(1);
    expect(records.filter(r => r.kind === "reflection")).toHaveLength(61);
  } finally { vi.useRealTimers(); }
});

test("watchdog surfaces abandoned work and retry uses a fresh generation", async () => {
  vi.useFakeTimers();
  try {
    const t = convexTest(schema, modules);
    await t.mutation(internal.runtime.setLibraryMode, { mode: "demo" });
    const job = await t.mutation((api as any).activityOverview.start, {});
    await t.run(async ctx => {
      const tasks = await ctx.db.system.query("_scheduled_functions").collect();
      const work = tasks.find(x => x.name === "activityOverview:work");
      if (!work) throw new Error("expected scheduled work");
      await ctx.scheduler.cancel(work._id);
    });
    vi.advanceTimersByTime(60_001);
    await t.finishInProgressScheduledFunctions();
    expect(await t.query((api as any).activityOverview.status, { jobId: job.jobId })).toMatchObject({ status: "retryable_error", retryable: true, current: true });
    await t.mutation((api as any).activityOverview.start, {});
    await t.mutation((internal as any).activityOverview.work, { jobId: job.jobId, generation: 0 });
    expect(await t.run(ctx => ctx.db.get(job.jobId))).toMatchObject({ generation: 1, phase: "cleanup" });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await t.query((api as any).activityOverview.status, { jobId: job.jobId })).toMatchObject({ status: "ready", current: true });
  } finally { vi.useRealTimers(); }
});

test("starting a newer revision schedules bounded obsolete result cleanup", async () => {
  vi.useFakeTimers();
  try {
    const t = convexTest(schema, modules);
    await t.mutation(internal.runtime.setLibraryMode, { mode: "demo" });
    const { id } = await t.mutation(api.anime.create, { title: "Old job", year: null, totalEpisodes: 1, intentId: "cleanup-item" });
    await t.mutation(api.animeTracking.command, { id, command: { type: "mark_only", actionId: "cleanup-mark", expectedRevision: 0, episode: 1 } });
    const old = await t.mutation((api as any).activityOverview.start, {});
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    await t.mutation(api.anime.updatePersonal, { id, intentId: "cleanup-note", change: { field: "note", expected: "", value: "new revision" } });
    const current = await t.mutation((api as any).activityOverview.start, {});
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await t.run(ctx => ctx.db.get(old.jobId))).toBeNull();
    expect(await t.run(ctx => ctx.db.query("activityOverviewActions").withIndex("by_job_recorded", q => q.eq("jobId", old.jobId)).collect())).toHaveLength(0);
    expect(await t.run(ctx => ctx.db.query("activityOverviewMarks").withIndex("by_job_recorded", q => q.eq("jobId", old.jobId)).collect())).toHaveLength(0);
    expect(await t.query((api as any).activityOverview.status, { jobId: current.jobId })).toMatchObject({ status: "ready", current: true });
  } finally { vi.useRealTimers(); }
});

test("unretried abandoned job is removed after failure retention", async () => {
  vi.useFakeTimers();
  try {
    const t = convexTest(schema, modules);
    await t.mutation(internal.runtime.setLibraryMode, { mode: "demo" });
    const job = await t.mutation((api as any).activityOverview.start, {});
    await t.run(async ctx => {
      const work = (await ctx.db.system.query("_scheduled_functions").collect()).find(x => x.name === "activityOverview:work");
      if (!work) throw new Error("expected scheduled work");
      await ctx.scheduler.cancel(work._id);
    });
    vi.advanceTimersByTime(60_001);
    await t.finishInProgressScheduledFunctions();
    expect(await t.query((api as any).activityOverview.status, { jobId: job.jobId })).toMatchObject({ status: "retryable_error" });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await t.run(ctx => ctx.db.get(job.jobId))).toBeNull();
    const fresh = await t.mutation((api as any).activityOverview.start, {});
    expect(fresh.jobId).not.toBe(job.jobId);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await t.query((api as any).activityOverview.status, { jobId: fresh.jobId })).toMatchObject({ status: "ready" });
  } finally { vi.useRealTimers(); }
});

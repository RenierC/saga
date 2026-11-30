import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import schema from "./schema";
import { api, internal } from "./_generated/api";
import { nextUnmarkedEpisode } from "./episodicRanges";

declare global { interface ImportMeta { glob(pattern: string): Record<string, () => Promise<any>> } }
const modules = Object.fromEntries(Object.entries(import.meta.glob("./**/*.{ts,js}"))
  .filter(([path]) => !path.includes(".test.") && !path.endsWith("/vitest.config.ts"))) as Record<string, () => Promise<any>>;

test("finds the next uncovered episode without crossing the configured cap", () => {
  expect(nextUnmarkedEpisode([{ from: 1, to: 3 }, { from: 5, to: 5 }], 5)).toBe(4);
  expect(nextUnmarkedEpisode([{ from: 1, to: 5 }], 5)).toBeNull();
});

const seriesApi = (api as any).seriesTracking;
async function fixture(count: number | null = 0) {
  const t = convexTest(schema, modules);
  await t.mutation(internal.runtime.setLibraryMode, { mode: "demo" });
  const id = await t.run(async ctx => await ctx.db.insert("items", { category: "series", title: "Fixture series", year: null, status: "watchlist", rating: null, consumptionCount: count, revisit: null, note: "", source: null }));
  return { t, id };
}
const cmd = (type: string, actionId: string, expectedRevision: number, extra = {}) => ({ type, actionId, expectedRevision, ...extra });

test("series reads are inert; sparse season marks, cross-season browsing and bound next work", async () => {
  const { t, id } = await fixture();
  expect(await t.query(seriesApi.tracking, { id })).toMatchObject({ tracked: false, revision: 0, activeRun: null, completionCount: null });
  await t.mutation(seriesApi.command, { id, command: cmd("mark_only", "sparse", 0, { season: 2, episode: 5 }) });
  expect(await t.query(seriesApi.tracking, { id, browseSeason: 2 })).toMatchObject({ revision: 1, activeRun: { activeSeasonKey: "s:1" }, marks: [], browsedMarks: [{ from: 5, to: 5 }], watchedCount: 0 });
  await t.mutation(seriesApi.command, { id, command: cmd("activate_season", "activate-2", 1, { season: 2 }) });
  await t.mutation(seriesApi.command, { id, command: cmd("mark_next", "next-2", 2, { season: 2 }) });
  expect(await t.query(seriesApi.tracking, { id })).toMatchObject({ revision: 3, activeRun: { activeSeasonKey: "s:2" }, marks: [{ from: 1, to: 1 }, { from: 5, to: 5 }], watchedCount: 2, frontier: 1 });
  expect(await t.query(seriesApi.tracking, { id, browseSeason: 1 })).toMatchObject({ browsedMarks: [] });
});

test("large through is compact and scoped Undo preserves an unrelated sparse mark", async () => {
  const { t, id } = await fixture();
  await t.mutation(seriesApi.command, { id, command: cmd("mark_only", "prior", 0, { season: 1, episode: 9876 }) });
  await t.mutation(seriesApi.command, { id, command: cmd("mark_through", "through", 1, { season: 1, episode: 10_000 }) });
  expect(await t.query(seriesApi.tracking, { id })).toMatchObject({ marks: [{ from: 1, to: 10_000 }], watchedCount: 10_000, frontier: 10_000 });
  await t.mutation(seriesApi.command, { id, command: cmd("undo", "undo-through", 2, { targetActionId: "through" }) });
  expect(await t.query(seriesApi.tracking, { id })).toMatchObject({ marks: [{ from: 9876, to: 9876 }], watchedCount: 1, frontier: 0 });
});

test("mark_next refuses to cross the maximum supported episode", async () => {
  const { t, id } = await fixture();
  await t.mutation(seriesApi.command, { id, command: cmd("mark_through", "max-episode", 0, { season: 1, episode: 10_000 }) });
  await expect(t.mutation(seriesApi.command, { id, command: cmd("mark_next", "past-max", 1) })).rejects.toThrow("No further episode");
  expect(await t.query(seriesApi.tracking, { id })).toMatchObject({ revision: 1, frontier: 10_000 });
});

test("retries replay before revision checks and stale writes fail", async () => {
  const { t, id } = await fixture(); const first = cmd("mark_next", "retry", 0, { season: 1 });
  expect(await t.mutation(seriesApi.command, { id, command: first })).toEqual({ revision: 1, replayed: false });
  expect(await t.mutation(seriesApi.command, { id, command: first })).toEqual({ revision: 1, replayed: true });
  await expect(t.mutation(seriesApi.command, { id, command: cmd("mark_next", "stale", 0) })).rejects.toThrow("changed");
  await expect(t.mutation(seriesApi.command, { id, command: { ...first, season: 2 } })).rejects.toThrow("different command");
});

test("fresh exact count correction does not create a viewing run and zero stays distinct from unknown", async () => {
  const { t, id } = await fixture(null);
  await t.mutation(seriesApi.command, { id, command: cmd("correct_count", "fresh-count", 0, { value: 0 }) });
  expect(await t.query(seriesApi.tracking, { id })).toMatchObject({ tracked: false, revision: 1, activeRun: null, completionCount: 0, explicitCompletionCount: 0 });
  await t.mutation(seriesApi.command, { id, command: cmd("correct_count", "unknown-count", 1, { value: null }) });
  expect(await t.query(seriesApi.tracking, { id })).toMatchObject({ tracked: false, revision: 2, activeRun: null, completionCount: null });
  const entries = await t.run(async ctx => await ctx.db.query("activity").withIndex("by_item_recorded", q => q.eq("itemId", id)).order("asc").take(2));
  expect(entries.map(entry => entry.meaning)).toEqual(["completion_count_corrected", "completion_count_corrected"]);
  expect(entries[0]?.payload.payload).toMatchObject({ value: 0, previousBaseline: null });
});

test("count correction preserves null, zero and explicit completion logs; latest log has guarded undo", async () => {
  const { t, id } = await fixture(null);
  expect(await t.query(seriesApi.tracking, { id })).toMatchObject({ tracked: false, completionCount: null });
  await t.mutation(seriesApi.command, { id, command: cmd("log_completion", "log-1", 0, { occurredAt: null }) });
  expect(await t.query(seriesApi.tracking, { id })).toMatchObject({ explicitCompletionCount: 1, completionCount: null, latestCompletionActionId: "log-1", activeRun: { endedAt: null } });
  await t.mutation(seriesApi.command, { id, command: cmd("correct_count", "set-one", 1, { value: 1 }) });
  expect(await t.query(seriesApi.tracking, { id })).toMatchObject({ completionCount: 1, explicitCompletionCount: 1 });
  await expect(t.mutation(seriesApi.command, { id, command: cmd("correct_count", "below-logs", 2, { value: 0 }) })).rejects.toThrow("less than logged");
  await t.mutation(seriesApi.command, { id, command: cmd("log_completion", "log-2", 2, { occurredAt: "2024-01-02T03:04:05.120Z" }) });
  await expect(t.mutation(seriesApi.command, { id, command: cmd("undo", "undo-old", 3, { targetActionId: "log-1" }) })).rejects.toThrow("latest completion");
  await t.mutation(seriesApi.command, { id, command: cmd("undo", "undo-latest", 3, { targetActionId: "log-2" }) });
  expect(await t.query(seriesApi.tracking, { id })).toMatchObject({ completionCount: 1, explicitCompletionCount: 1, latestCompletionActionId: "log-1" });
  await t.mutation(seriesApi.command, { id, command: cmd("undo", "undo-zero-correction", 4, { targetActionId: "set-one" }) });
  expect(await t.query(seriesApi.tracking, { id })).toMatchObject({ completionCount: null, explicitCompletionCount: 1, latestCompletionActionId: "log-1" });
});

test("completion journal preserves typed meaning, occurrence semantics and source precision", async () => {
  const { t, id } = await fixture(null);
  const response = await t.mutation(seriesApi.command, { id, command: cmd("log_completion", "log", 0, { occurredAt: "2024-01-02T03:04:05.120Z" }) });
  expect(response).toMatchObject({ revision: 1, replayed: false });
  expect(await t.query(seriesApi.tracking, { id })).toMatchObject({ actions: [{ actionId: "log", occurredAt: "2024-01-02T03:04:05.120Z", payload: { occurrence: "specified", completion: true } }] });
  const journal = await t.run(async ctx => await ctx.db.query("activity").withIndex("by_item_recorded", q => q.eq("itemId", id)).first());
  expect(journal).toMatchObject({ meaning: "completion_logged", occurredAt: "2024-01-02T03:04:05.120Z", payload: { trackingAction: "log_completion", actionId: "log", payload: { occurrence: "specified" } } });
});

test("latest completion Undo remains valid after an intervening count correction", async () => {
  const { t, id } = await fixture(2);
  await t.mutation(seriesApi.command, { id, command: cmd("log_completion", "completion", 0) });
  await t.mutation(seriesApi.command, { id, command: cmd("correct_count", "correction", 1, { value: 4 }) });
  expect(await t.query(seriesApi.tracking, { id })).toMatchObject({ completionCount: 4, activeRun: { sequence: 1 } });
  await t.mutation(seriesApi.command, { id, command: cmd("undo", "undo-completion", 2, { targetActionId: "completion" }) });
  expect(await t.query(seriesApi.tracking, { id })).toMatchObject({ completionCount: 3, explicitCompletionCount: 0 });
});

test("deletion cleanup drains bounded action and activity batches", async () => {
  const { t, id } = await fixture(0);
  for (let revision = 0; revision < 21; revision++) {
    await t.mutation(seriesApi.command, { id, command: cmd("correct_count", `count-${revision}`, revision, { value: 0 }) });
  }
  await t.run(async ctx => await ctx.db.delete(id));
  await t.mutation(internal.seriesTracking.cleanupDeleted, { id });
  for (let batch = 0; batch < 3; batch++) {
    await t.finishInProgressScheduledFunctions();
    const remaining = await t.run(async ctx => await ctx.db.query("seriesActions").withIndex("by_item_revision", q => q.eq("itemId", id)).take(1));
    if (remaining.length === 0) break;
    await t.mutation(internal.seriesTracking.cleanupDeleted, { id });
  }
  const remaining = await t.run(async ctx => ({
    actions: await ctx.db.query("seriesActions").withIndex("by_item_revision", q => q.eq("itemId", id)).take(1),
    events: await ctx.db.query("activity").withIndex("by_item_recorded", q => q.eq("itemId", id)).take(1),
    tracking: await ctx.db.query("seriesTracking").withIndex("by_item", q => q.eq("itemId", id)).take(1),
  }));
  expect(remaining).toEqual({ actions: [], events: [], tracking: [] });
});

test("early Undo restores prior run and declines after intervening edits", async () => {
  const { t, id } = await fixture();
  await t.mutation(seriesApi.command, { id, command: cmd("mark_next", "first", 0) });
  const first = (await t.query(seriesApi.tracking, { id })).activeRun;
  await t.mutation(seriesApi.command, { id, command: cmd("start_new_run", "new", 1) });
  expect(await t.query(seriesApi.tracking, { id })).toMatchObject({ activeRun: { sequence: 2 }, marks: [] });
  await t.mutation(seriesApi.command, { id, command: cmd("undo", "undo-new", 2, { targetActionId: "new" }) });
  expect(await t.query(seriesApi.tracking, { id })).toMatchObject({ activeRun: { id: first.id, sequence: 1 }, marks: [{ from: 1, to: 1 }] });
  await t.mutation(seriesApi.command, { id, command: cmd("start_new_run", "new-again", 3) });
  expect(await t.query(seriesApi.tracking, { id })).toMatchObject({ activeRun: { sequence: 3 } });
  await t.mutation(seriesApi.command, { id, command: cmd("mark_next", "edit-new", 4) });
  await expect(t.mutation(seriesApi.command, { id, command: cmd("undo", "unsafe", 5, { targetActionId: "new-again" }) })).rejects.toThrow("changed");
});

test("the first marked episode moves a queued series to Active, once", async () => {
  const { t, id } = await fixture();
  await t.mutation(seriesApi.command, { id, command: cmd("mark_next", "first", 0, { season: 1 }) });
  expect((await t.run(ctx => ctx.db.get("items", id)))?.status).toBe("in_progress");
  await t.run(ctx => ctx.db.patch("items", id, { status: "paused" }));
  await t.mutation(seriesApi.command, { id, command: cmd("mark_next", "second", 1, { season: 1 }) });
  expect((await t.run(ctx => ctx.db.get("items", id)))?.status).toBe("paused");
});

test("undoing the episode that activated a series puts it back on the watchlist", async () => {
  const { t, id } = await fixture();
  await t.mutation(seriesApi.command, { id, command: cmd("mark_next", "first", 0, { season: 1 }) });
  await t.mutation(seriesApi.command, { id, command: cmd("undo", "undo-first", 1, { targetActionId: "first" }) });
  expect((await t.run(ctx => ctx.db.get("items", id)))?.status).toBe("watchlist");
});

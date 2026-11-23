import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import schema from "./schema";
import { api, internal } from "./_generated/api";

declare global { interface ImportMeta { glob(pattern: string): Record<string, () => Promise<any>> } }
const modules = Object.fromEntries(Object.entries(import.meta.glob("./**/*.{ts,js}"))
  .filter(([path]) => !path.includes(".test.") && !path.endsWith("/vitest.config.ts"))) as Record<string, () => Promise<any>>;

async function fixture() {
  const t = convexTest(schema, modules);
  await t.mutation(internal.runtime.setLibraryMode, { mode: "demo" });
  const created = await t.mutation(api.anime.create, { title: "Fixture anime", year: 2024, totalEpisodes: 12, intentId: "fixture-create" });
  return { t, id: created.id };
}

test("anime create intent retries reject changed payload; reading does not initialize tracking", async () => {
  const { t, id } = await fixture();
  expect(await t.query(api.anime.tracking, { id })).toMatchObject({ tracked: false, revision: 0, activeRun: null, marks: [] });
  expect(await t.run(async ctx => await ctx.db.query("animeRuns").withIndex("by_item_sequence", q => q.eq("itemId", id)).take(10))).toHaveLength(0);
  const args = { title: "Manual anime", year: null, totalEpisodes: null, intentId: "manual-intent" };
  const first = await t.mutation(api.anime.create, args);
  const retry = await t.mutation(api.anime.create, args);
  expect(retry).toEqual({ id: first.id, created: false });
  await expect(t.mutation(api.anime.create, { ...args, title: "Changed title" })).rejects.toThrow("different submission");
  expect(await t.query(api.anime.list, { paginationOpts: { numItems: 20, cursor: null } })).toMatchObject({ page: expect.arrayContaining([expect.objectContaining({ title: "Manual anime" })]) });
});

test("anime retries deduplicate before revision checks and reject changed action intent", async () => {
  const { t, id } = await fixture();
  const first = { type: "mark_next" as const, actionId: "intent-1", expectedRevision: 0 };
  expect(await t.mutation(api.anime.command, { id, command: first })).toEqual({ replayed: false, revision: 1 });
  expect(await t.mutation(api.anime.command, { id, command: { ...first, expectedRevision: 0 } })).toEqual({ replayed: true, revision: 1 });
  await expect(t.mutation(api.anime.command, { id, command: { ...first, type: "mark_only", episode: 1 } })).rejects.toThrow("different command");
  const next = await t.mutation(api.anime.command, { id, command: { type: "mark_next", actionId: "intent-2", expectedRevision: 1 } });
  expect(next).toMatchObject({ replayed: false, revision: 2 });
  expect(await t.query(api.anime.tracking, { id })).toMatchObject({ revision: 2, frontier: 2, watchedCount: 2, activeRun: { sequence: 1 } });
  expect((await t.query(api.anime.activityFor, { id, paginationOpts: { numItems: 50, cursor: null } })).page).toHaveLength(3);
});

test("anime action fingerprint is key-order stable and keeps unknown completion dates distinct", async () => {
  const { t, id } = await fixture();
  await t.mutation(api.anime.command, { id, command: { type: "mark_only", actionId: "ordered", expectedRevision: 0, episode: 4 } });
  expect(await t.mutation(api.anime.command, { id, command: { episode: 4, expectedRevision: 0, actionId: "ordered", type: "mark_only" } })).toEqual({ replayed: true, revision: 1 });
  await t.mutation(api.anime.command, { id, command: { type: "log_completion", actionId: "undated", expectedRevision: 1, occurredAt: null } });
  expect((await t.query(api.anime.tracking, { id }))!.actions.find(row => row.actionId === "undated")?.occurredAt).toBeNull();
  expect((await t.query(api.anime.activityFor, { id, paginationOpts: { numItems: 50, cursor: null } })).page.find(row => row.payload.actionId === "undated")?.occurredAt).toBeNull();
  await expect(t.mutation(api.anime.command, { id, command: { type: "log_completion", actionId: "undated", expectedRevision: 2 } })).rejects.toThrow("different command");
  await expect(t.mutation(api.anime.command, { id, command: { type: "log_completion", actionId: "bad-date", expectedRevision: 2, occurredAt: "not-a-date" } })).rejects.toThrow("Invalid completion date");
});

test("real viewing runs persist stable IDs, repeat runs retain old marks, and completion Undo reopens the run", async () => {
  const { t, id } = await fixture();
  await t.mutation(api.anime.command, { id, command: { type: "mark_next", actionId: "first-mark", expectedRevision: 0 } });
  const firstRun = (await t.query(api.anime.tracking, { id }))!.activeRun!;
  await t.mutation(api.anime.command, { id, command: { type: "log_completion", actionId: "finish", expectedRevision: 1, occurredAt: null } });
  await t.mutation(api.anime.command, { id, command: { type: "undo", actionId: "undo-finish", expectedRevision: 2, targetActionId: "finish" } });
  expect((await t.query(api.anime.tracking, { id }))!.activeRun?.id).toBe(firstRun.id);
  await t.mutation(api.anime.command, { id, command: { type: "log_completion", actionId: "finish-again", expectedRevision: 3 } });
  await t.mutation(api.anime.command, { id, command: { type: "start_new_run", actionId: "repeat", expectedRevision: 4 } });
  const repeated = await t.query(api.anime.tracking, { id });
  expect(repeated?.activeRun).toMatchObject({ sequence: 2 });
  expect(repeated?.activeRun?.id).not.toBe(firstRun.id);
  expect(repeated?.activeRun?.activeSeasonKey).toBe("anime:main");
  expect(repeated?.marks).toEqual([]);
  expect(repeated?.completionCount).toBe(1);
  const persistedRuns = await t.run(async ctx => await ctx.db.query("animeRuns").withIndex("by_item_sequence", q => q.eq("itemId", id)).take(10));
  expect(persistedRuns).toMatchObject([
    { runId: firstRun.id, sequence: 1, endedAt: expect.any(String), marks: [{ from: 1, to: 1 }] },
    { runId: repeated!.activeRun!.id, sequence: 2, endedAt: null, marks: [] },
  ]);
});

test("first completion creates one run without fabricated episode marks, and Undo restores ready tracking", async () => {
  const { t, id } = await fixture();
  await t.mutation(api.anime.command, { id, command: { type: "log_completion", actionId: "first-completion", expectedRevision: 0, occurredAt: null } });
  expect(await t.query(api.anime.tracking, { id })).toMatchObject({ revision: 1, frontier: 0, marks: [], completionCount: 1, activeRun: { activeSeasonKey: "anime:main", endedAt: expect.any(String) } });
  await t.mutation(api.anime.command, { id, command: { type: "undo", actionId: "undo-first-completion", expectedRevision: 1, targetActionId: "first-completion" } });
  expect(await t.query(api.anime.tracking, { id })).toMatchObject({ revision: 2, frontier: 0, marks: [], completionCount: 0, activeRun: { endedAt: null } });
  await t.mutation(api.anime.command, { id, command: { type: "mark_next", actionId: "after-undo", expectedRevision: 2, seasonKey: "anime:main" } });
  expect(await t.query(api.anime.tracking, { id })).toMatchObject({ frontier: 1, watchedCount: 1 });
});

test("Undo reverses the last episode action and declines a repeated reversal", async () => {
  const { t, id } = await fixture();
  await t.mutation(api.anime.command, { id, command: { type: "mark_next", actionId: "mark", expectedRevision: 0 } });
  await t.mutation(api.anime.command, { id, command: { type: "undo", actionId: "undo-mark", expectedRevision: 1, targetActionId: "mark" } });
  expect(await t.query(api.anime.tracking, { id })).toMatchObject({ frontier: 0, marks: [] });
  await expect(t.mutation(api.anime.command, { id, command: { type: "undo", actionId: "undo-mark-again", expectedRevision: 2, targetActionId: "mark" } })).rejects.toThrow("declined");
});

test("large Through is compact and reverses only its additions, preserving sparse marks", async () => {
  const { t } = await fixture();
  const { id } = await t.mutation(api.anime.create, { title: "Long run fixture", year: null, totalEpisodes: 10_000, intentId: "long-run" });
  await t.mutation(api.anime.command, { id, command: { type: "mark_only", actionId: "prior", expectedRevision: 0, episode: 9876 } });
  await t.mutation(api.anime.command, { id, command: { type: "mark_through", actionId: "through-bound", expectedRevision: 1, episode: 10_000 } });
  expect(await t.query(api.anime.tracking, { id })).toMatchObject({ frontier: 10_000, watchedCount: 10_000, marks: [{ from: 1, to: 10_000 }] });
  const [through] = (await t.query(api.anime.activityFor, { id, paginationOpts: { numItems: 1, cursor: null } })).page;
  expect(through?.payload.payload?.additions).toEqual([{ from: 1, to: 9875 }, { from: 9877, to: 10_000 }]);
  await t.mutation(api.anime.command, { id, command: { type: "undo", actionId: "undo-bound", expectedRevision: 2, targetActionId: "through-bound" } });
  expect(await t.query(api.anime.tracking, { id })).toMatchObject({ frontier: 0, watchedCount: 1, marks: [{ from: 9876, to: 9876 }] });
});

test("stale episode writes and unsafe Undo fail without partial state changes", async () => {
  const { t, id } = await fixture();
  await t.mutation(api.anime.command, { id, command: { type: "mark_through", actionId: "through", expectedRevision: 0, episode: 4 } });
  await t.mutation(api.anime.command, { id, command: { type: "mark_next", actionId: "next", expectedRevision: 1 } });
  const before = await t.query(api.anime.tracking, { id });
  await expect(t.mutation(api.anime.command, { id, command: { type: "mark_next", actionId: "stale", expectedRevision: 0 } })).rejects.toThrow("changed");
  await expect(t.mutation(api.anime.command, { id, command: { type: "undo", actionId: "undo-through", expectedRevision: 2, targetActionId: "through" } })).rejects.toThrow("declined");
  expect(await t.query(api.anime.tracking, { id })).toMatchObject({ revision: before?.revision, frontier: 5, watchedCount: 5 });
});

test("public anime access fails closed when deployment-local policy is unset", async () => {
  const t = convexTest(schema, modules);
  await expect(t.query(api.anime.list, { paginationOpts: { numItems: 20, cursor: null } })).rejects.toThrow("policy is not configured");
});

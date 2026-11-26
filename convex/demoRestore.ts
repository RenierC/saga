import { v } from "convex/values";
import { internalMutation as baseInternalMutation, internalQuery as baseInternalQuery } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";


// A baseline is captured only from a populated demo deployment after its items
// were created through supported domain flows. This is not a general importer.
const SNAPSHOT_TABLES = [
  "items", "activity", "animeTracking", "animeActions", "animeRuns",
  "seriesTracking", "seriesActions", "seriesRuns", "seriesSeasonMarks",
  "providerRecords", "coverReferences", "itemIntents", "bookCoverIntents", "bookLogIntents",
] as const;
const CLEAR_TABLES = [
  "activityOverviewActions", "activityOverviewMarks", "activityOverviewGenreQueue",
  "activityOverviewGenreTitles", "activityOverviewGenres", "activityOverviewRecords",
  "activityOverviewTitles", "activityOverviewJobs", "activityOverviewControl", "demoRestoreIdMap",
  "bookCoverIntents", "bookLogIntents", "itemIntents", "coverReferences", "providerRecords",
  "seriesSeasonMarks", "seriesActions", "seriesRuns", "seriesTracking",
  "animeActions", "animeRuns", "animeTracking", "activity", "items",
] as const;
const RESTORE_TABLES = [
  "items", "activity", "animeTracking", "animeRuns", "animeActions",
  "seriesTracking", "seriesRuns", "seriesSeasonMarks", "seriesActions",
  "providerRecords", "coverReferences", "itemIntents", "bookCoverIntents", "bookLogIntents",
] as const;
const BATCH = 20;
type RestoreTable = typeof RESTORE_TABLES[number];
type StoredDoc = { oldId: string; creationTime: number; doc: Record<string, any> };


async function runtime(ctx: MutationCtx) {
  const row = await ctx.db.query("libraryRuntime").first();
  if (!row) throw new Error("Saga library policy is not configured; this deployment is unavailable.");
  if (row.mode !== "demo") throw new Error("Full demo restore is unavailable for this library.");
  return row;
}
async function control(ctx: MutationCtx) {
  return await ctx.db.query("demoRestoreControl").first();
}
function cleanDoc(doc: Record<string, any>) {
  const { _id: _ignoredId, _creationTime: _ignoredCreationTime, ...fields } = doc;
  return fields;
}
async function findMapped(ctx: MutationCtx, generation: number, table: "items" | "activity", oldId: unknown) {
  if (typeof oldId !== "string") return oldId;
  const row = await ctx.db.query("demoRestoreIdMap").withIndex("by_generation_table_old_id", q => q.eq("generation", generation).eq("table", table).eq("oldId", oldId)).unique();
  return row?.newId ?? oldId;
}
async function saveMap(ctx: MutationCtx, generation: number, table: "items" | "activity", oldId: string, newId: string) {
  await ctx.db.insert("demoRestoreIdMap", { generation, table, oldId, newId });
}
async function pinItemAssets(ctx: MutationCtx, generation: number, item: Record<string, any>) {
  const ids = new Set([item.coverStorageId, item.customCover?.detailId, item.customCover?.galleryId,
    item.providerCover?.detailId, item.providerCover?.galleryId].filter((id): id is string => typeof id === "string"));
  for (const raw of ids) {
    const storageId = ctx.db.system.normalizeId("_storage", raw);
    if (!storageId || !(await ctx.db.system.get(storageId))) continue;
    const prior = await ctx.db.query("demoRestoreAssets").withIndex("by_generation_storage", q => q.eq("generation", generation).eq("storageId", storageId)).unique();
    if (!prior) await ctx.db.insert("demoRestoreAssets", { generation, storageId });
  }
}

export const isBusy = baseInternalQuery({ args: {}, returns: v.boolean(), handler: async ctx => {
  const state = await ctx.db.query("demoRestoreControl").first();
  return Boolean(state && (state.status === "capturing" || state.status === "restoring" || (state.status === "failed" && state.baselineGeneration !== undefined)));
} });
export const status = baseInternalQuery({ args: {}, handler: async ctx => {
  const state = await ctx.db.query("demoRestoreControl").first();
  if (!state) return { status: "empty" as const, baselineReady: false, phase: "idle", generation: 0, baselineGeneration: null, updatedAt: 0 };
  return { status: state.status, baselineReady: state.baselineGeneration !== undefined, phase: state.phase,
    generation: state.nextGeneration, baselineGeneration: state.baselineGeneration ?? null,
    tableIndex: state.tableIndex, cursor: state.cursor, updatedAt: state.updatedAt, error: state.error ?? null };
} });

export const beginBaseline = baseInternalMutation({ args: {}, returns: v.number(), handler: async ctx => {
  const library = await runtime(ctx);
  const prior = await control(ctx);
  if (prior?.status === "capturing" || prior?.status === "restoring") throw new Error("A demo restore operation is already active.");
  if (prior?.baselineGeneration !== undefined) throw new Error("A baseline is already captured; refusing to replace it implicitly.");
  const generation = (prior?.nextGeneration ?? 0) + 1;
  const cleanupGeneration = prior?.status === "failed" && prior.baselineGeneration === undefined && prior.nextGeneration > 0 ? prior.nextGeneration : undefined;
  const fields = { nextGeneration: generation, baselineFixtureItemId: library.fixtureItemId ? String(library.fixtureItemId) : undefined, cleanupGeneration, cleanupPhase: cleanupGeneration === undefined ? undefined : "snapshots" as const, status: "capturing" as const, phase: cleanupGeneration === undefined ? "capture" : "cleanup_abandoned", tableIndex: 0, cursor: null, updatedAt: Date.now(), error: undefined };
  if (prior) await ctx.db.patch(prior._id, fields); else await ctx.db.insert("demoRestoreControl", fields);
  return generation;
} });

export const captureNext = baseInternalMutation({ args: { generation: v.number() }, returns: v.object({ done: v.boolean(), phase: v.string(), tableIndex: v.number(), processed: v.number() }), handler: async (ctx, { generation }) => {
  await runtime(ctx);
  const state = await control(ctx);
  if (!state || state.status !== "capturing" || state.nextGeneration !== generation) throw new Error("Baseline capture generation is not active.");
  if (state.cleanupGeneration !== undefined) {
    if (state.cleanupPhase === "snapshots") {
      const page = await ctx.db.query("demoRestoreSnapshots").withIndex("by_generation", q => q.eq("generation", state.cleanupGeneration!)).paginate({ numItems: BATCH, cursor: state.cursor });
      for (const row of page.page) await ctx.db.delete(row._id);
      await ctx.db.patch(state._id, { cleanupPhase: page.isDone ? "assets" : "snapshots", cursor: page.isDone ? null : page.continueCursor, updatedAt: Date.now() });
      return { done: false, phase: "cleanup_abandoned_snapshots", tableIndex: state.tableIndex, processed: page.page.length };
    }
    const page = await ctx.db.query("demoRestoreAssets").withIndex("by_generation_storage", q => q.eq("generation", state.cleanupGeneration!)).paginate({ numItems: BATCH, cursor: state.cursor });
    for (const row of page.page) {
      await ctx.db.delete(row._id);
      const referenced = await ctx.db.query("coverReferences").withIndex("by_storage", q => q.eq("storageId", row.storageId)).first();
      const legacy = await ctx.db.query("items").withIndex("by_cover_storage", q => q.eq("coverStorageId", row.storageId)).first();
      if (!referenced && !legacy && await ctx.db.system.get(row.storageId)) await ctx.storage.delete(row.storageId);
    }
    await ctx.db.patch(state._id, { cleanupGeneration: page.isDone ? undefined : state.cleanupGeneration, cleanupPhase: page.isDone ? undefined : "assets", phase: page.isDone ? "capture" : "cleanup_abandoned", tableIndex: page.isDone ? 0 : state.tableIndex, cursor: page.isDone ? null : page.continueCursor, updatedAt: Date.now() });
    return { done: false, phase: page.isDone ? "capture" : "cleanup_abandoned_assets", tableIndex: state.tableIndex, processed: page.page.length };
  }
  const table = SNAPSHOT_TABLES[state.tableIndex];
  if (!table) {
    await ctx.db.patch(state._id, { baselineGeneration: generation, status: "ready", phase: "ready", cursor: null, updatedAt: Date.now(), error: undefined });
    return { done: true, phase: "ready", tableIndex: state.tableIndex, processed: 0 };
  }
  const page = await (ctx.db.query(table as any) as any).paginate({ numItems: BATCH, cursor: state.cursor });
  const previous = await ctx.db.query("demoRestoreSnapshots").withIndex("by_generation_table_ordinal", q => q.eq("generation", generation).eq("table", table)).order("desc").first();
  let ordinal = (previous?.ordinal ?? -1) + 1;
  for (const doc of page.page as Record<string, any>[]) {
    if (table === "items" && (doc.coverJob || doc.customCoverJob)) throw new Error("Wait for pending artwork jobs to settle before capturing the demo baseline.");
    await ctx.db.insert("demoRestoreSnapshots", { generation, table, ordinal: ordinal++, value: { oldId: String(doc._id), creationTime: doc._creationTime, doc } satisfies StoredDoc });
    if (table === "items") await pinItemAssets(ctx, generation, doc);
  }
  const tableIndex = page.isDone ? state.tableIndex + 1 : state.tableIndex;
  const cursor = page.isDone ? null : page.continueCursor;
  const done = tableIndex >= SNAPSHOT_TABLES.length;
  await ctx.db.patch(state._id, { tableIndex, cursor, phase: done ? "ready" : "capture", status: done ? "ready" : "capturing",
    ...(done ? { baselineGeneration: generation, error: undefined } : {}), updatedAt: Date.now() });
  return { done, phase: done ? "ready" : "capture", tableIndex, processed: page.page.length };
} });

export const start = baseInternalMutation({ args: {}, returns: v.number(), handler: async ctx => {
  const library = await runtime(ctx);
  const state = await control(ctx);
  if (!state?.baselineGeneration) throw new Error("No captured demo baseline is available.");
  if (state.status === "capturing" || state.status === "restoring") throw new Error("A demo restore operation is already active.");
  const generation = state.nextGeneration + 1;
  await ctx.db.patch(state._id, { nextGeneration: generation, status: "restoring", phase: "clear", tableIndex: 0, cursor: null, updatedAt: Date.now(), error: undefined });
  await ctx.db.patch(library._id, { restoreGeneration: generation, fixtureItemId: undefined });
  return generation;
} });

async function clearBatch(ctx: MutationCtx, table: typeof CLEAR_TABLES[number]) {
  const rows = await (ctx.db.query(table as any) as any).take(BATCH) as Array<Record<string, any>>;
  if (table === "itemIntents") {
    for (const row of rows) {
      const tombstone = await ctx.db.query("demoRestoreTombstones").withIndex("by_intent", q => q.eq("intentId", row.intentId)).unique();
      if (!tombstone) await ctx.db.insert("demoRestoreTombstones", { intentId: row.intentId });
    }
  }
  for (const row of rows) await (ctx.db as any).delete(table, row._id);
  return rows.length;
}
async function insertSnapshot(ctx: MutationCtx, generation: number, table: RestoreTable, entry: StoredDoc) {
  const doc = cleanDoc(entry.doc);
  if (table !== "items") {
    if (typeof doc.itemId === "string") doc.itemId = await findMapped(ctx, generation, "items", doc.itemId);
    if (table === "activity" && typeof doc.reversesEventId === "string") doc.reversesEventId = await findMapped(ctx, generation, "activity", doc.reversesEventId);
    if ((table === "animeActions" || table === "seriesActions") && typeof doc.eventId === "string") doc.eventId = await findMapped(ctx, generation, "activity", doc.eventId);
  }
  if (table === "items") doc.originalCreationTime = entry.doc.originalCreationTime ?? entry.creationTime;
  if (table === "activity" || table === "animeActions" || table === "seriesActions") doc.recordedAt = entry.doc.recordedAt ?? entry.creationTime;
  if (table === "itemIntents") {
    const old = await ctx.db.query("demoRestoreTombstones").withIndex("by_intent", q => q.eq("intentId", doc.intentId)).unique();
    if (old) await ctx.db.delete(old._id);
  }
  const id = await (ctx.db as any).insert(table, doc);
  if (table === "items" || table === "activity") await saveMap(ctx, generation, table, entry.oldId, String(id));
}

export const advance = baseInternalMutation({ args: { generation: v.number() }, returns: v.object({ done: v.boolean(), phase: v.string(), table: v.string(), processed: v.number() }), handler: async (ctx, { generation }) => {
  const library = await runtime(ctx);
  const state = await control(ctx);
  if (!state || state.status !== "restoring" || state.nextGeneration !== generation || library.restoreGeneration !== generation) throw new Error("Restore generation is not active.");
  if (state.phase === "clear") {
    const table = CLEAR_TABLES[state.tableIndex];
    if (!table) { await ctx.db.patch(state._id, { phase: "restore", tableIndex: 0, cursor: null, updatedAt: Date.now() }); return { done: false, phase: "restore", table: "", processed: 0 }; }
    const processed = await clearBatch(ctx, table);
    if (!processed) await ctx.db.patch(state._id, { tableIndex: state.tableIndex + 1, cursor: null, updatedAt: Date.now() });
    else await ctx.db.patch(state._id, { updatedAt: Date.now() });
    return { done: false, phase: "clear", table, processed };
  }
  if (state.phase === "restore") {
    const table = RESTORE_TABLES[state.tableIndex];
    if (!table) { await ctx.db.patch(state._id, { phase: "cleanup", cursor: null, updatedAt: Date.now() }); return { done: false, phase: "cleanup", table: "", processed: 0 }; }
    const baselineGeneration = state.baselineGeneration!;
    const page = await ctx.db.query("demoRestoreSnapshots").withIndex("by_generation_table_ordinal", q => q.eq("generation", baselineGeneration).eq("table", table)).paginate({ numItems: BATCH, cursor: state.cursor });
    for (const row of page.page) await insertSnapshot(ctx, generation, table, row.value as StoredDoc);
    const tableIndex = page.isDone ? state.tableIndex + 1 : state.tableIndex;
    if (page.isDone && table === "items" && state.baselineFixtureItemId) {
      const fixtureId = await findMapped(ctx, generation, "items", state.baselineFixtureItemId);
      const runtimeRow = await ctx.db.query("libraryRuntime").first();
      if (runtimeRow && fixtureId !== state.baselineFixtureItemId) await ctx.db.patch(runtimeRow._id, { fixtureItemId: fixtureId as any });
    }
    await ctx.db.patch(state._id, { tableIndex, cursor: page.isDone ? null : page.continueCursor, updatedAt: Date.now() });
    return { done: false, phase: "restore", table, processed: page.page.length };
  }
  if (state.phase === "cleanup") {
    const page = await ctx.db.system.query("_storage").paginate({ numItems: BATCH, cursor: state.cursor });
    let deleted = 0;
    for (const file of page.page) {
      const storageId = file._id as any;
      const pinned = await ctx.db.query("demoRestoreAssets").withIndex("by_storage", q => q.eq("storageId", storageId)).first();
      const referenced = await ctx.db.query("coverReferences").withIndex("by_storage", q => q.eq("storageId", storageId)).first();
      if (!pinned && !referenced) { await ctx.storage.delete(storageId); deleted++; }
    }
    const done = page.isDone;
    await ctx.db.patch(state._id, { phase: done ? "ready" : "cleanup", status: done ? "ready" : "restoring", cursor: done ? null : page.continueCursor, updatedAt: Date.now(), error: undefined });
    return { done, phase: done ? "ready" : "cleanup", table: "_storage", processed: deleted };
  }
  throw new Error("Restore is in an invalid phase; operator recovery is required.");
} });

export const fail = baseInternalMutation({ args: { generation: v.number(), error: v.string() }, returns: v.null(), handler: async (ctx, { generation, error }) => {
  const state = await control(ctx);
  if (!state || state.nextGeneration !== generation || (state.status !== "capturing" && state.status !== "restoring")) throw new Error("No matching active restore operation.");
  await ctx.db.patch(state._id, { status: "failed", phase: "failed", error: error.slice(0, 500), updatedAt: Date.now() });
  return null;
} });

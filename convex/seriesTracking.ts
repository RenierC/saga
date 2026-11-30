import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { internalMutation, mutation } from "./activityOverviewWrites";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { activateIfQueued, revertActivation } from "./startedProgress";
import { requireLocalLibrary } from "./policy";
import { compactEpisodes, countRanges, episodesIn, frontier, nextUnmarkedEpisode } from "./episodicRanges";

const MAX_EPISODES = 10_000;
const MAX_SEASON = 1_000;
const commandValidator = v.union(
  v.object({ type: v.literal("start_tracking"), actionId: v.string(), expectedRevision: v.number() }),
  v.object({ type: v.literal("mark_next"), actionId: v.string(), expectedRevision: v.number(), season: v.optional(v.number()), runId: v.optional(v.string()) }),
  v.object({ type: v.literal("mark_only"), actionId: v.string(), expectedRevision: v.number(), season: v.number(), episode: v.number(), runId: v.optional(v.string()) }),
  v.object({ type: v.literal("mark_through"), actionId: v.string(), expectedRevision: v.number(), season: v.number(), episode: v.number(), runId: v.optional(v.string()) }),
  v.object({ type: v.literal("unmark"), actionId: v.string(), expectedRevision: v.number(), season: v.number(), episode: v.number(), runId: v.optional(v.string()) }),
  v.object({ type: v.literal("activate_season"), actionId: v.string(), expectedRevision: v.number(), season: v.number() }),
  v.object({ type: v.literal("start_new_run"), actionId: v.string(), expectedRevision: v.number() }),
  v.object({ type: v.literal("log_completion"), actionId: v.string(), expectedRevision: v.number(), occurredAt: v.optional(v.union(v.string(), v.null())) }),
  v.object({ type: v.literal("correct_count"), actionId: v.string(), expectedRevision: v.number(), value: v.union(v.number(), v.null()) }),
  v.object({ type: v.literal("undo"), actionId: v.string(), expectedRevision: v.number(), targetActionId: v.string() }),
);
const key = (season: number) => `s:${season}`;
const seasonCheck = (season: number) => { if (!Number.isSafeInteger(season) || season < 1 || season > MAX_SEASON) throw new Error("Season is outside the valid range"); };
const actionCheck = (id: string, revision: number) => { if (!id.trim() || id.length > 160 || !Number.isSafeInteger(revision) || revision < 0) throw new Error("Invalid tracking command"); };
type ReadCtx = QueryCtx | MutationCtx;
async function readMarks(ctx: ReadCtx, runId: string, seasonKey: string) { return await ctx.db.query("seriesSeasonMarks").withIndex("by_run_season", q => q.eq("runId", runId).eq("seasonKey", seasonKey)).unique(); }

export const tracking = query({ args: { id: v.id("items"), browseSeason: v.optional(v.number()) }, handler: async (ctx, { id, browseSeason }) => {
  await requireLocalLibrary(ctx); const item = await ctx.db.get(id); if (item?.category !== "series") return null;
  if (browseSeason !== undefined) seasonCheck(browseSeason);
  const state = await ctx.db.query("seriesTracking").withIndex("by_item", q => q.eq("itemId", id)).unique();
  const run = state?.runId ? await ctx.db.query("seriesRuns").withIndex("by_run", q => q.eq("runId", state.runId!)).unique() : null;
  const activeSeasonKey = state?.activeSeasonKey ?? "s:1"; const browsedSeasonKey = key(browseSeason ?? Number(activeSeasonKey.slice(2)));
  const active = state?.runId ? await readMarks(ctx, state.runId, activeSeasonKey) : null;
  const browsed = state?.runId ? await readMarks(ctx, state.runId, browsedSeasonKey) : null;
  const actions = state ? await ctx.db.query("seriesActions").withIndex("by_item_revision", q => q.eq("itemId", id)).order("desc").take(50) : [];
  const completionCount = !state || state.completionBaseline === null ? null : state.completionBaseline + state.explicitCompletionCount;
  return { category: "series" as const, tracked: Boolean(run), revision: state?.revision ?? 0,
    activeRun: run ? { id: run.runId, sequence: run.sequence, activeSeasonKey, startedAt: run.startedAt, endedAt: run.endedAt } : null,
    marks: active?.marks ?? [], browsedMarks: browsed?.marks ?? [], browsedSeasonKey,
    watchedCount: countRanges(active?.marks ?? []), frontier: frontier(active?.marks ?? []), legacyPosition: null,
    completionCount, explicitCompletionCount: state?.explicitCompletionCount ?? 0, latestCompletionActionId: state?.latestCompletionActionId ?? null,
    actions: actions.reverse().map(a => ({ id: String(a._id), actionId: a.actionId, type: a.type, revision: a.revision, recordedAt: new Date(a.recordedAt ?? a._creationTime).toISOString(), occurredAt: a.occurredAt, payload: a.payload, reversesActionId: a.reversesActionId })) };
} });

export const runsFor = query({ args: { id: v.id("items"), paginationOpts: paginationOptsValidator }, handler: async (ctx, { id, paginationOpts }) => {
  await requireLocalLibrary(ctx); const item = await ctx.db.get(id); if (item?.category !== "series") return { page: [], isDone: true, continueCursor: "" };
  if (!Number.isSafeInteger(paginationOpts.numItems) || paginationOpts.numItems < 1 || paginationOpts.numItems > 10) throw new Error("Viewing-run page size must be 1–10");
  const page = await ctx.db.query("seriesRuns").withIndex("by_item_sequence", q => q.eq("itemId", id)).order("desc").paginate({ ...paginationOpts, maximumBytesRead: 2_000_000 });
  const state = await ctx.db.query("seriesTracking").withIndex("by_item", q => q.eq("itemId", id)).unique(); const runs = [];
  for (const run of page.page) { const marks = await ctx.db.query("seriesSeasonMarks").withIndex("by_run_season", q => q.eq("runId", run.runId)).take(1_000); runs.push({ id: run.runId, sequence: run.sequence, startedAt: run.startedAt, endedAt: run.endedAt, activeSeasonKey: run.activeSeasonKey, active: run.runId === state?.runId, marks: marks.map(m => ({ seasonKey: m.seasonKey, marks: m.marks })) }); }
  return { ...page, page: runs };
} });

export const command = mutation({ args: { id: v.id("items"), command: commandValidator }, returns: v.object({ revision: v.number(), replayed: v.boolean() }), handler: async (ctx, { id, command }) => {
  await requireLocalLibrary(ctx); const item = await ctx.db.get(id); if (item?.category !== "series") throw new Error("Series item not found");
  actionCheck(command.actionId, command.expectedRevision); if ("season" in command && command.season !== undefined) seasonCheck(command.season);
  if ("episode" in command && (!Number.isSafeInteger(command.episode) || command.episode < 1 || command.episode > MAX_EPISODES)) throw new Error("Episode is outside the valid range");
  if (command.type === "correct_count" && command.value !== null && (!Number.isSafeInteger(command.value) || command.value < 0 || command.value > 10_000_000)) throw new Error("Completion count is out of range");
  if (command.type === "log_completion" && command.occurredAt != null && (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(command.occurredAt) || !Number.isFinite(Date.parse(command.occurredAt)))) throw new Error("Invalid completion date");
  const fingerprint = JSON.stringify({ ...command, actionId: undefined, expectedRevision: undefined });
  const prior = await ctx.db.query("seriesActions").withIndex("by_item_action", q => q.eq("itemId", id).eq("actionId", command.actionId)).unique();
  if (prior) { if (prior.fingerprint !== fingerprint) throw new Error("Action ID was already used for a different command"); return { revision: prior.revision, replayed: true }; }
  const state = await ctx.db.query("seriesTracking").withIndex("by_item", q => q.eq("itemId", id)).unique(); const rev = state?.revision ?? 0;
  if (rev !== command.expectedRevision) throw new Error("Tracking changed; reload and retry this action");
  if (state && command.type === "start_tracking" && state.runId) throw new Error("Tracking has already started");
  if (command.type === "correct_count" && command.value !== null && command.value < (state?.explicitCompletionCount ?? 0)) throw new Error("Completion count cannot be less than logged completions");
  if (!state && !["start_tracking", "mark_next", "mark_only", "mark_through", "activate_season", "log_completion", "correct_count"].includes(command.type)) throw new Error("Tracking has not started");
  const now = new Date().toISOString(); let runId = state?.runId ?? ""; let runSequence = state?.runSequence ?? 0; let activeSeasonKey = state?.activeSeasonKey ?? "s:1";
  let baseline = state ? state.completionBaseline : item.consumptionCount; const baselineBefore = baseline; let explicit = state?.explicitCompletionCount ?? 0; let latest = state?.latestCompletionActionId ?? null; let latestCorrection = state?.latestCountCorrectionActionId ?? null;
  let occurredAt = command.type === "log_completion" ? (command.occurredAt === undefined ? now : command.occurredAt) : null; let payload: Doc<"seriesActions">["payload"] = {}; let reverses: string | null = null; let reverseEvent: Id<"activity"> | undefined;
  const nextRev = rev + 1;
  const createRun = async (season = 1) => { runId = crypto.randomUUID(); runSequence = Math.max(runSequence, 0) + 1; activeSeasonKey = key(season); await ctx.db.insert("seriesRuns", { itemId: id, runId, sequence: runSequence, startedAt: now, endedAt: null, activeSeasonKey }); };
  if (command.type === "start_tracking") { if (runId) throw new Error("Tracking has already started"); await createRun(); payload = { runId, sequence: runSequence, meaning: "viewing_run_started", completionBaseline: baseline }; }
  else if (command.type === "start_new_run") {
    const oldRun = await ctx.db.query("seriesRuns").withIndex("by_run", q => q.eq("runId", runId)).unique();
    if (!oldRun) throw new Error("Active viewing is missing");
    await ctx.db.patch(oldRun._id, { endedAt: now });
    await createRun(); payload = { runId, sequence: runSequence, previousRunId: oldRun.runId, previousSeasonKey: oldRun.activeSeasonKey };
  } else if (command.type === "activate_season") {
    activeSeasonKey = key(command.season); if (!runId) await createRun(command.season); else { const run = await ctx.db.query("seriesRuns").withIndex("by_run", q => q.eq("runId", runId)).unique(); if (run) await ctx.db.patch(run._id, { activeSeasonKey }); }
    payload = { runId, seasonKey: activeSeasonKey, previousSeasonKey: state?.activeSeasonKey ?? "s:1" };
  } else if (command.type === "correct_count") { baseline = command.value === null ? null : command.value - explicit; payload = { value: command.value, previousBaseline: baselineBefore, previousCountCorrectionActionId: latestCorrection }; latestCorrection = command.actionId; }
  else if (command.type === "log_completion") { if (!runId) await createRun(); explicit++; payload = { runId, occurrence: occurredAt === null ? "unknown" : command.occurredAt === undefined ? "just_finished" : "specified", completion: true, previousLatestCompletionActionId: latest }; latest = command.actionId; }
  else if (command.type === "undo") {
    const target = await ctx.db.query("seriesActions").withIndex("by_item_action", q => q.eq("itemId", id).eq("actionId", command.targetActionId)).unique();
    if (!target || target.type === "undo" || target.reversesActionId !== null) throw new Error("Undo target is unavailable");
    const reversedRows = await ctx.db.query("seriesActions").withIndex("by_item_reversal", q => q.eq("itemId", id).eq("reversesActionId", target.actionId)).take(1); if (reversedRows.length) throw new Error("Undo target is unavailable");
    reverseEvent = target.eventId;
    if (["mark_next", "mark_only", "mark_through", "unmark"].includes(target.type)) {
      const targetSeasonKey = target.payload.seasonKey;
      if (target.runId !== runId || !targetSeasonKey) throw new Error("Viewing run changed after this action");
      const laterEdit = await ctx.db.query("seriesActions").withIndex("by_item_run_season_revision", q => q.eq("itemId", id).eq("runId", runId).eq("seasonKey", targetSeasonKey).gt("revision", target.revision)).take(1);
      if (laterEdit.length) throw new Error("This season changed after the action; Undo was declined");
      const row = await readMarks(ctx, runId, targetSeasonKey); const present = new Set(episodesIn(row?.marks ?? []));
      for (const n of episodesIn(target.payload.additions ?? [])) if (!present.delete(n)) throw new Error("Episode marks changed after this action");
      for (const n of episodesIn(target.payload.removals ?? [])) { if (present.has(n)) throw new Error("Episode marks changed after this action"); present.add(n); }
      const marks = compactEpisodes(present); if (row) await ctx.db.patch(row._id, { marks }); else if (marks.length) await ctx.db.insert("seriesSeasonMarks", { itemId: id, runId, seasonKey: targetSeasonKey, marks });
      if (target.payload.activated) await revertActivation(ctx, item, "series");
    } else if (target.type === "log_completion") {
      if (state?.latestCompletionActionId !== target.actionId) throw new Error("Only the latest completion can be undone");
      explicit = Math.max(0, explicit - 1);
      latest = target.payload.previousLatestCompletionActionId ?? null;
    } else if (target.type === "correct_count") {
      if (state?.latestCountCorrectionActionId !== target.actionId) throw new Error("A later count correction prevents Undo");
      baseline = target.payload.previousBaseline ?? null; latestCorrection = target.payload.previousCountCorrectionActionId ?? null;
    } else if (target.type === "start_new_run") {
      const later = await ctx.db.query("seriesActions").withIndex("by_item_revision", q => q.eq("itemId", id).gt("revision", target.revision)).take(1);
      if (target.runId !== runId || later.length) throw new Error("This viewing has changed and cannot be undone safely");
      const oldId = target.payload.previousRunId; if (!oldId) throw new Error("Previous viewing is unavailable"); const oldRun = await ctx.db.query("seriesRuns").withIndex("by_run", q => q.eq("runId", oldId)).unique(); if (!oldRun) throw new Error("Previous viewing is unavailable");
      await ctx.db.patch(oldRun._id, { endedAt: null }); const newRun = await ctx.db.query("seriesRuns").withIndex("by_run", q => q.eq("runId", runId)).unique(); if (newRun) await ctx.db.patch(newRun._id, { endedAt: now }); runId = oldRun.runId; activeSeasonKey = oldRun.activeSeasonKey;
    } else throw new Error("This action cannot be undone safely");
    reverses = target.actionId; payload = { targetActionId: target.actionId, targetType: target.type };
  } else {
    if (!runId) await createRun(); const season = command.type === "mark_next" ? (command.season ?? Number(activeSeasonKey.slice(2))) : command.season; const seasonKey = key(season);
    if (command.runId && command.runId !== runId) throw new Error("Viewing run changed; reload and retry");
    const run = await ctx.db.query("seriesRuns").withIndex("by_run", q => q.eq("runId", runId)).unique(); if (run?.endedAt) throw new Error("Start a new viewing run before marking episodes");
    if (command.type === "mark_next" && seasonKey !== activeSeasonKey) throw new Error("Selected season is no longer active");
    const row = await readMarks(ctx, runId, seasonKey); const present = new Set(episodesIn(row?.marks ?? [])); const episode = command.type === "mark_next" ? nextUnmarkedEpisode(row?.marks ?? [], MAX_EPISODES) : command.episode;
    if (episode === null) throw new Error("No further episode can be marked");
    const additions: number[] = []; const removals: number[] = [];
    if (command.type === "unmark") { if (present.delete(episode)) removals.push(episode); } else { const from = command.type === "mark_through" ? 1 : episode; for (let n=from;n<=episode;n++) if (!present.has(n)) { present.add(n); additions.push(n); } }
    const marks = compactEpisodes(present); if (row) await ctx.db.patch(row._id, { marks }); else if (marks.length) await ctx.db.insert("seriesSeasonMarks", { itemId: id, runId, seasonKey, marks });
    payload = { runId, seasonKey, episode, additions: compactEpisodes(additions), removals: compactEpisodes(removals), watchedCount: countRanges(marks) };
  }
  const stateValue = { revision: nextRev, runSequence, runId: runId || null, activeSeasonKey, completionBaseline: baseline, explicitCompletionCount: explicit, latestCompletionActionId: latest, latestCountCorrectionActionId: latestCorrection };
  if (state) await ctx.db.patch(state._id, stateValue); else await ctx.db.insert("seriesTracking", { itemId: id, ...stateValue });
  if (payload.additions?.length && await activateIfQueued(ctx, item, "series")) payload.activated = true;
  if (command.type === "log_completion" || command.type === "correct_count" || command.type === "undo" && (payload.targetType === "log_completion" || payload.targetType === "correct_count")) await ctx.db.patch("items", id, { consumptionCount: baseline === null ? null : baseline + explicit });
  const meaning = command.type === "log_completion" ? "completion_logged" : command.type === "correct_count" ? "completion_count_corrected" : command.type === "undo" ? "action_reversed" : command.type === "start_new_run" || command.type === "start_tracking" ? "viewing_run_started" : command.type === "activate_season" ? "series_season_activated" : command.type === "unmark" ? "episode_unmarked" : command.type === "mark_through" ? "episodes_marked_through" : "episode_marked";
  const eventId = await ctx.db.insert("activity", { itemId: id, category: "series", meaning, payload: { trackingAction: command.type, actionId: command.actionId, payload, occurredAt, reversesActionId: reverses }, occurredAt, ...(reverseEvent ? { reversesEventId: reverseEvent } : {}) });
  await ctx.db.insert("seriesActions", { itemId: id, runId: runId || null, ...(typeof payload.seasonKey === "string" ? { seasonKey: payload.seasonKey } : {}), actionId: command.actionId, fingerprint, type: command.type, revision: nextRev, payload, occurredAt, reversesActionId: reverses, eventId });
  return { revision: nextRev, replayed: false };
} });

export const cleanupDeleted = internalMutation({ args: { id: v.id("items") }, returns: v.null(), handler: async (ctx, { id }) => {
  await requireLocalLibrary(ctx); if (await ctx.db.get(id)) return null; const batch = 20;
  const actions = await ctx.db.query("seriesActions").withIndex("by_item_revision", q => q.eq("itemId", id)).take(batch);
  const tracking = await ctx.db.query("seriesTracking").withIndex("by_item", q => q.eq("itemId", id)).unique();
  const runs = await ctx.db.query("seriesRuns").withIndex("by_item_sequence", q => q.eq("itemId", id)).take(batch);
  const marks = await ctx.db.query("seriesSeasonMarks").withIndex("by_item_run", q => q.eq("itemId", id)).take(batch);
  const events = await ctx.db.query("activity").withIndex("by_item_recorded", q => q.eq("itemId", id)).take(batch);
  for (const row of [...actions, ...runs, ...marks, ...events]) await ctx.db.delete(row._id);
  if (tracking) await ctx.db.delete(tracking._id);
  if (actions.length === batch || runs.length === batch || marks.length === batch || events.length === batch) await ctx.scheduler.runAfter(0, internal.seriesTracking.cleanupDeleted, { id }); return null;
} });

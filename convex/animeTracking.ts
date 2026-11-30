import { v } from "convex/values";
import { query } from "./_generated/server";
import { mutation } from "./activityOverviewWrites";
import type { Doc, Id } from "./_generated/dataModel";
import { requireLocalLibrary } from "./policy";
import { activateIfQueued, revertActivation } from "./startedProgress";
import { compactEpisodes, countRanges, episodesIn, frontier } from "./episodicRanges";

const sequence = "anime:main";
const commandValidator = v.union(
  v.object({ type: v.literal("mark_next"), actionId: v.string(), expectedRevision: v.number(), seasonKey: v.optional(v.string()) }),
  v.object({ type: v.literal("mark_only"), actionId: v.string(), expectedRevision: v.number(), seasonKey: v.optional(v.string()), episode: v.number() }),
  v.object({ type: v.literal("mark_through"), actionId: v.string(), expectedRevision: v.number(), seasonKey: v.optional(v.string()), episode: v.number() }),
  v.object({ type: v.literal("unmark"), actionId: v.string(), expectedRevision: v.number(), seasonKey: v.optional(v.string()), episode: v.number() }),
  v.object({ type: v.literal("log_completion"), actionId: v.string(), expectedRevision: v.number(), occurredAt: v.optional(v.union(v.string(), v.null())) }),
  v.object({ type: v.literal("correct_count"), actionId: v.string(), expectedRevision: v.number(), value: v.union(v.number(), v.null()) }),
  v.object({ type: v.literal("start_new_run"), actionId: v.string(), expectedRevision: v.number() }),
  v.object({ type: v.literal("undo"), actionId: v.string(), expectedRevision: v.number(), targetActionId: v.string() }),
);

export const tracking = query({ args: { id: v.id("items") }, handler: async (ctx, { id }) => {
  await requireLocalLibrary(ctx);
  const item = await ctx.db.get(id); if (item?.category !== "anime") return null;
  const state = await ctx.db.query("animeTracking").withIndex("by_item", q => q.eq("itemId", id)).unique();
  const run = state?.runId ? await ctx.db.query("animeRuns").withIndex("by_run", q => q.eq("runId", state.runId)).unique() : null;
  const actions = state ? await ctx.db.query("animeActions").withIndex("by_item_revision", q => q.eq("itemId", id)).order("desc").take(50) : [];
  const explicit = state?.explicitCompletionCount ?? state?.completionCount ?? 0;
  const baseline = state?.completionBaseline !== undefined ? state.completionBaseline : item.consumptionCount;
  const marks = state?.marks ?? [];
  return { tracked: Boolean(run), category: "anime" as const, revision: state?.revision ?? 0,
    activeRun: run ? { id: run.runId, sequence: run.sequence, startedAt: run.startedAt, endedAt: run.endedAt, activeSeasonKey: sequence } : null,
    marks, watchedCount: countRanges(marks), frontier: frontier(marks), legacyPosition: null,
    completionCount: baseline === null ? null : baseline + explicit, explicitCompletionCount: explicit,
    latestCompletionActionId: state?.latestCompletionActionId ?? null,
    actions: actions.reverse().map(a => ({ id: String(a._id), actionId: a.actionId, type: a.type, revision: a.revision, recordedAt: new Date(a.recordedAt ?? a._creationTime).toISOString(), occurredAt: a.occurredAt, payload: a.payload, reversesActionId: a.reversesActionId })) };
} });

export const command = mutation({ args: { id: v.id("items"), command: commandValidator }, returns: v.object({ revision: v.number(), replayed: v.boolean() }), handler: async (ctx, { id, command }) => {
  await requireLocalLibrary(ctx); const item = await ctx.db.get(id); if (item?.category !== "anime") throw new Error("Anime item not found");
  if (!command.actionId.trim() || command.actionId.length > 160 || !Number.isSafeInteger(command.expectedRevision) || command.expectedRevision < 0) throw new Error("Invalid tracking command");
  if ("seasonKey" in command && command.seasonKey !== undefined && command.seasonKey !== sequence) throw new Error("Invalid anime sequence");
  if ("episode" in command && (!Number.isSafeInteger(command.episode) || command.episode < 1 || command.episode > 10_000)) throw new Error("Episode is outside the valid range");
  if (command.type === "correct_count" && command.value !== null && (!Number.isSafeInteger(command.value) || command.value < 0 || command.value > 10_000_000)) throw new Error("Completion count is out of range");
  if (command.type === "log_completion" && command.occurredAt != null && (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(command.occurredAt) || !Number.isFinite(Date.parse(command.occurredAt)))) throw new Error("Invalid completion date");
  const fingerprint = command.type === "log_completion" ? JSON.stringify({ type: command.type, occurredAt: command.occurredAt === undefined ? "omitted" : command.occurredAt }) : command.type === "undo" ? JSON.stringify({ type: command.type, targetActionId: command.targetActionId }) : command.type === "correct_count" ? JSON.stringify({ type: command.type, value: command.value }) : command.type === "start_new_run" ? JSON.stringify({ type: command.type }) : JSON.stringify({ type: command.type, ...("episode" in command ? { episode: command.episode } : {}), ...(command.seasonKey ? { seasonKey: command.seasonKey } : {}) });
  const prior = await ctx.db.query("animeActions").withIndex("by_item_action", q => q.eq("itemId", id).eq("actionId", command.actionId)).unique();
  if (prior) { if (prior.fingerprint !== fingerprint) throw new Error("Action ID was already used for a different command"); return { replayed: true, revision: prior.revision }; }
  const state = await ctx.db.query("animeTracking").withIndex("by_item", q => q.eq("itemId", id)).unique(); const rev = state?.revision ?? 0;
  if (rev !== command.expectedRevision) throw new Error("Tracking changed; reload and retry this action");
  if ("episode" in command && item.totalEpisodes != null && command.episode > item.totalEpisodes) throw new Error("Episode is outside the valid range");
  const now = new Date().toISOString(); let runId = state?.runId ?? ""; let runSequence = state?.runSequence ?? 0; let startedAt = state?.startedAt ?? ""; let endedAt = state?.endedAt ?? null;
  let marks = new Set(episodesIn(state?.marks ?? [])); let explicit = state?.explicitCompletionCount ?? state?.completionCount ?? 0;
  let baseline = state?.completionBaseline !== undefined ? state.completionBaseline : item.consumptionCount;
  let latest = state?.latestCompletionActionId ?? null; let latestCorrection = state?.latestCountCorrectionActionId ?? null;
  if (command.type === "correct_count" && command.value !== null && command.value < explicit) throw new Error("Completion count cannot be less than logged completions");
  let occurredAt: string | null = command.type === "log_completion" ? command.occurredAt === undefined ? now : command.occurredAt : null;
  let payload: Doc<"animeActions">["payload"] = {}; let reverses: string | null = null; let reverseEvent: Id<"activity"> | undefined;
  const createRun = async () => { runId = crypto.randomUUID(); runSequence++; startedAt = now; endedAt = null; marks = new Set(); await ctx.db.insert("animeRuns", { itemId: id, runId, sequence: runSequence, startedAt, endedAt, marks: [] }); };
  if (command.type === "start_new_run") {
    if (!runId) throw new Error("Active viewing is missing");
    const old = await ctx.db.query("animeRuns").withIndex("by_run", q => q.eq("runId", runId)).unique(); if (!old) throw new Error("Active viewing is missing");
    await ctx.db.patch(old._id, { endedAt: now, marks: compactEpisodes(marks) }); await createRun();
    payload = { runId, sequence: runSequence, previousRunId: old.runId, previousEndedAt: old.endedAt };
  } else if (command.type === "correct_count") {
    payload = { value: command.value, previousBaseline: baseline, previousCountCorrectionActionId: latestCorrection }; baseline = command.value === null ? null : command.value - explicit; latestCorrection = command.actionId;
  } else if (command.type === "log_completion") {
    if (!runId) await createRun(); explicit++; payload = { runId, occurrence: occurredAt === null ? "unknown" : command.occurredAt === undefined ? "just_finished" : "specified", completion: true, previousLatestCompletionActionId: latest }; latest = command.actionId;
  } else if (command.type === "undo") {
    const target = await ctx.db.query("animeActions").withIndex("by_item_action", q => q.eq("itemId", id).eq("actionId", command.targetActionId)).unique();
    if (!target || target.type === "undo" || (await ctx.db.query("animeActions").withIndex("by_item_reversal", q => q.eq("itemId", id).eq("reversesActionId", command.targetActionId)).take(1)).length) throw new Error("Undo target is unavailable");
    reverseEvent = target.eventId;
    if (["mark_next", "mark_only", "mark_through", "unmark"].includes(target.type)) {
      if (target.revision !== rev || target.payload.runId !== runId) throw new Error("Tracking changed after this action; Undo was declined");
      for (const n of episodesIn(target.payload.additions ?? [])) if (!marks.delete(n)) throw new Error("Episode marks changed after this action");
      for (const n of episodesIn(target.payload.removals ?? [])) { if (marks.has(n)) throw new Error("Episode marks changed after this action"); marks.add(n); }
      if (target.payload.activated) await revertActivation(ctx, item, "anime");
    } else if (target.type === "log_completion") {
      if (latest !== target.actionId) throw new Error("Only the latest completion can be undone"); explicit--; latest = target.payload.previousLatestCompletionActionId ?? null;
    } else if (target.type === "correct_count") {
      if (latestCorrection !== target.actionId) throw new Error("A later count correction prevents Undo"); baseline = target.payload.previousBaseline ?? null; latestCorrection = target.payload.previousCountCorrectionActionId ?? null;
    } else if (target.type === "start_new_run") {
      if (target.revision !== rev || target.payload.runId !== runId || !target.payload.previousRunId) throw new Error("This viewing has changed and cannot be undone safely");
      const old = await ctx.db.query("animeRuns").withIndex("by_run", q => q.eq("runId", target.payload.previousRunId!)).unique(); const current = await ctx.db.query("animeRuns").withIndex("by_run", q => q.eq("runId", runId)).unique(); if (!old || !current) throw new Error("Previous viewing is unavailable");
      await ctx.db.patch(current._id, { endedAt: now }); await ctx.db.patch(old._id, { endedAt: target.payload.previousEndedAt ?? null });
      runId = old.runId; startedAt = old.startedAt; endedAt = target.payload.previousEndedAt ?? null; marks = new Set(episodesIn(old.marks));
    } else throw new Error("This action cannot be undone safely");
    reverses = target.actionId; payload = { targetActionId: target.actionId, targetType: target.type };
  } else {
    if (!runId) await createRun(); if (endedAt) throw new Error("Start a new viewing run before marking episodes");
    const episode = command.type === "mark_next" ? frontier(compactEpisodes(marks)) + 1 : command.episode;
    if (episode > 10_000 || (item.totalEpisodes != null && episode > item.totalEpisodes)) throw new Error("Episode total has been reached");
    const additions: number[] = []; const removals: number[] = [];
    if (command.type === "unmark") { if (marks.delete(episode)) removals.push(episode); } else { for (let n = command.type === "mark_through" ? 1 : episode; n <= episode; n++) if (!marks.has(n)) { marks.add(n); additions.push(n); } }
    payload = { runId, seasonKey: sequence, episode, additions: compactEpisodes(additions), removals: compactEpisodes(removals), watchedCount: marks.size };
  }
  const next = rev + 1; const value = { revision: next, runSequence, runId, startedAt, endedAt, activeSeasonKey: sequence, marks: compactEpisodes(marks), completionCount: explicit, completionBaseline: baseline, explicitCompletionCount: explicit, latestCompletionActionId: latest, latestCountCorrectionActionId: latestCorrection };
  if (state) await ctx.db.patch(state._id, value); else await ctx.db.insert("animeTracking", { itemId: id, ...value });
  if (payload.additions?.length && await activateIfQueued(ctx, item, "anime")) payload.activated = true;
  if (command.type === "log_completion" || command.type === "correct_count" || command.type === "undo" && (payload.targetType === "log_completion" || payload.targetType === "correct_count")) await ctx.db.patch("items", id, { consumptionCount: baseline === null ? null : baseline + explicit });
  const meaning = command.type === "log_completion" ? "completion_logged" : command.type === "correct_count" ? "completion_count_corrected" : command.type === "undo" ? "action_reversed" : command.type === "start_new_run" ? "viewing_run_started" : command.type === "unmark" ? "episode_unmarked" : command.type === "mark_through" ? "episodes_marked_through" : "episode_marked";
  const eventId = await ctx.db.insert("activity", { itemId: id, category: "anime", meaning, payload: { trackingAction: command.type, actionId: command.actionId, payload, occurredAt, reversesActionId: reverses }, occurredAt, ...(reverseEvent ? { reversesEventId: reverseEvent } : {}) });
  await ctx.db.insert("animeActions", { itemId: id, actionId: command.actionId, fingerprint, type: command.type, revision: next, payload, occurredAt, reversesActionId: reverses, eventId });
  return { revision: next, replayed: false };
} });

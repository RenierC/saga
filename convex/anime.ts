import { v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { internalMutation, mutation, query } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { requireLocalLibrary } from "./policy";

const MAX_EPISODES = 10_000;
const commandValidator = v.union(
  v.object({ type: v.literal("mark_next"), actionId: v.string(), expectedRevision: v.number(), seasonKey: v.optional(v.string()) }),
  v.object({ type: v.literal("mark_only"), actionId: v.string(), expectedRevision: v.number(), episode: v.number(), seasonKey: v.optional(v.string()) }),
  v.object({ type: v.literal("mark_through"), actionId: v.string(), expectedRevision: v.number(), episode: v.number(), seasonKey: v.optional(v.string()) }),
  v.object({ type: v.literal("unmark"), actionId: v.string(), expectedRevision: v.number(), episode: v.number(), seasonKey: v.optional(v.string()) }),
  v.object({ type: v.literal("log_completion"), actionId: v.string(), expectedRevision: v.number(), occurredAt: v.optional(v.union(v.string(), v.null())) }),
  v.object({ type: v.literal("start_new_run"), actionId: v.string(), expectedRevision: v.number() }),
  v.object({ type: v.literal("undo"), actionId: v.string(), expectedRevision: v.number(), targetActionId: v.string() }),
);
const MAIN_SEQUENCE = "anime:main";
type EpisodeRange = { from: number; to: number };

// Marks describe the selected anime sequence. Canonical inclusive ranges keep
// even a sparse 10,000-episode run below Convex's per-array element limit.
function compactEpisodes(numbers: Iterable<number>): EpisodeRange[] {
  const ranges: EpisodeRange[] = [];
  for (const episode of [...numbers].sort((a, b) => a - b)) {
    const last = ranges[ranges.length - 1];
    if (last && episode === last.to + 1) last.to = episode;
    else ranges.push({ from: episode, to: episode });
  }
  return ranges;
}

function* episodesIn(ranges: EpisodeRange[]) {
  for (const { from, to } of ranges) for (let episode = from; episode <= to; episode++) yield episode;
}

export const list = query({ args: { paginationOpts: paginationOptsValidator }, handler: async (ctx, { paginationOpts }) => {
  await requireLocalLibrary(ctx);
  if (!Number.isSafeInteger(paginationOpts.numItems) || paginationOpts.numItems < 1 || paginationOpts.numItems > 100) throw new Error("Gallery page size must be 1–100");
  const page = await ctx.db.query("items").withIndex("by_category", q => q.eq("category", "anime")).order("desc").paginate(paginationOpts);
  return { ...page, page: page.page.map(row => {
    if (row.category !== "anime") throw new Error("Category index returned a different item");
    return { _id: row._id, _creationTime: row._creationTime, category: row.category, title: row.title, year: row.year, totalEpisodes: row.totalEpisodes, status: row.status, rating: row.rating };
  }) };
} });

export const get = query({ args: { id: v.id("items") }, handler: async (ctx, { id }) => {
  await requireLocalLibrary(ctx);
  const item = await ctx.db.get(id);
  return item?.category === "anime" ? { _id: item._id, category: "anime" as const, title: item.title, year: item.year ?? null, totalEpisodes: item.totalEpisodes ?? null, status: item.status, rating: item.rating } : null;
} });

export const create = mutation({
  args: { title: v.string(), year: v.union(v.number(), v.null()), totalEpisodes: v.union(v.number(), v.null()), intentId: v.string(), source: v.optional(v.object({ provider: v.string(), id: v.string(), summary: v.string() })) },
  returns: v.object({ id: v.id("items"), created: v.boolean() }),
  handler: async (ctx, args) => {
    await requireLocalLibrary(ctx);
    const title = args.title.trim();
    if (!title || title.length > 500 || (args.year !== null && (!Number.isInteger(args.year) || args.year < 1 || args.year > 9999)) ||
      (args.totalEpisodes !== null && (!Number.isInteger(args.totalEpisodes) || args.totalEpisodes < 1 || args.totalEpisodes > MAX_EPISODES)) || !args.intentId.trim() || args.intentId.length > 200) throw new Error("Invalid anime details");
    const source = args.source ?? { provider: "manual", id: "", summary: "" };
    if (!source.provider.trim() || source.provider.length > 80 || source.id.length > 500 || source.summary.length > 10_000 ||
      (source.provider === "manual" && source.id) || (source.provider !== "manual" && !source.id)) throw new Error("Invalid anime source identity");
    const fingerprint = JSON.stringify({ category: "anime", title, year: args.year, totalEpisodes: args.totalEpisodes, source });
    const receipt = await ctx.db.query("itemIntents").withIndex("by_intent", q => q.eq("intentId", args.intentId)).unique();
    if (receipt) {
      if (receipt.category !== "anime" || receipt.fingerprint !== fingerprint) throw new Error("Intent ID was already used for a different submission");
      if (receipt.deleted || !receipt.itemId) throw new Error("This submission was deleted and cannot be replayed");
      if (!(await ctx.db.get(receipt.itemId))) throw new Error("This submission was deleted and cannot be replayed");
      return { id: receipt.itemId, created: false };
    }
    if (source.id) {
      const provider = await ctx.db.query("providerRecords").withIndex("by_exact_record", q => q.eq("category", "anime").eq("provider", source.provider).eq("providerId", source.id)).unique();
      if (provider) {
        await ctx.db.insert("itemIntents", { intentId: args.intentId, fingerprint, category: "anime", itemId: provider.itemId, deleted: false });
        return { id: provider.itemId, created: false };
      }
    }
    const sourceKey = source.id ? `${source.provider}:${source.id}` : undefined;
    const id = await ctx.db.insert("items", { category: "anime", title, year: args.year, totalEpisodes: args.totalEpisodes, status: "watchlist", rating: null, consumptionCount: null, revisit: null, note: "", source, sourceKey });
    await ctx.db.insert("activity", { itemId: id, category: "anime", meaning: "item_added", payload: {}, occurredAt: null });
    if (source.id) await ctx.db.insert("providerRecords", { category: "anime", provider: source.provider, providerId: source.id, itemId: id });
    await ctx.db.insert("itemIntents", { intentId: args.intentId, fingerprint, category: "anime", itemId: id, deleted: false });
    return { id, created: true };
  },
});

export const tracking = query({ args: { id: v.id("items") }, handler: async (ctx, { id }) => {
  await requireLocalLibrary(ctx);
  const item = await ctx.db.get(id);
  if (item?.category !== "anime") return null;
  const state = await ctx.db.query("animeTracking").withIndex("by_item", q => q.eq("itemId", id)).unique();
  const currentRun = state ? await ctx.db.query("animeRuns").withIndex("by_run", q => q.eq("runId", state.runId)).unique() : null;
  const marks = state?.marks ?? [];
  const currentSeason = state?.activeSeasonKey ?? MAIN_SEQUENCE;
  const frontier = marks[0]?.from === 1 ? marks[0].to : 0;
  const watchedCount = marks.reduce((count, mark) => count + mark.to - mark.from + 1, 0);
  const actions = state ? await ctx.db.query("animeActions").withIndex("by_item_revision", q => q.eq("itemId", id)).order("desc").take(1) : [];
  const currentCompletionCount = state?.completionCount ?? 0;
  return { tracked: Boolean(state), category: "anime" as const, revision: state?.revision ?? 0,
    activeRun: currentRun ? { id: currentRun.runId, sequence: currentRun.sequence, startedAt: currentRun.startedAt, endedAt: currentRun.endedAt, activeSeasonKey: currentSeason } : null,
    runs: currentRun ? [{ id: currentRun.runId, sequence: currentRun.sequence, startedAt: currentRun.startedAt, endedAt: currentRun.endedAt, active: !currentRun.endedAt }] : [],
    marks, watchedCount, frontier, legacyPosition: null, completionCount: currentCompletionCount,
    explicitCompletionCount: currentCompletionCount,
    actions: actions.map(a => ({ id: String(a._id), actionId: a.actionId, type: a.type, revision: a.revision,
      recordedAt: new Date(a._creationTime).toISOString(), occurredAt: a.occurredAt, payload: a.payload, reversesActionId: a.reversesActionId })),
  };
} });

export const runsFor = query({ args: { id: v.id("items"), paginationOpts: paginationOptsValidator }, handler: async (ctx, { id, paginationOpts }) => {
  await requireLocalLibrary(ctx);
  const item = await ctx.db.get(id);
  if (item?.category !== "anime") return { page: [], isDone: true, continueCursor: "" };
  if (!Number.isSafeInteger(paginationOpts.numItems) || paginationOpts.numItems < 1 || paginationOpts.numItems > 10) throw new Error("Viewing-run page size must be 1–10");
  const page = await ctx.db.query("animeRuns").withIndex("by_item_sequence", q => q.eq("itemId", id)).order("desc").paginate({ ...paginationOpts, maximumBytesRead: 2_000_000 });
  const current = await ctx.db.query("animeTracking").withIndex("by_item", q => q.eq("itemId", id)).unique();
  return { ...page, page: page.page.map(run => ({ id: run.runId, sequence: run.sequence, startedAt: run.startedAt, endedAt: run.endedAt,
    marks: run.runId === current?.runId ? current.marks : run.marks })) };
} });

export const activityFor = query({ args: { id: v.id("items"), paginationOpts: paginationOptsValidator }, handler: async (ctx, { id, paginationOpts }) => {
  await requireLocalLibrary(ctx);
  const item = await ctx.db.get(id);
  if (item?.category !== "anime") return { page: [], isDone: true, continueCursor: "" };
  if (!Number.isSafeInteger(paginationOpts.numItems) || paginationOpts.numItems < 1 || paginationOpts.numItems > 100) throw new Error("History page size must be 1–100");
  return await ctx.db.query("activity").withIndex("by_item_recorded", q => q.eq("itemId", id)).order("desc").paginate({ ...paginationOpts, maximumBytesRead: 2_000_000 });
} });

export const command = mutation({ args: { id: v.id("items"), command: commandValidator }, returns: v.object({ replayed: v.boolean(), revision: v.number() }),
  handler: async (ctx, { id, command }) => {
    await requireLocalLibrary(ctx);
    const item = await ctx.db.get(id);
    if (item?.category !== "anime") throw new Error("Anime item not found");
    if (!command.actionId.trim() || command.actionId.length > 160 || !Number.isSafeInteger(command.expectedRevision) || command.expectedRevision < 0) throw new Error("Invalid tracking command");
    const prior = await ctx.db.query("animeActions").withIndex("by_item_action", q => q.eq("itemId", id).eq("actionId", command.actionId)).unique();
    const fingerprint = command.type === "log_completion"
      ? JSON.stringify({ type: command.type, occurredAt: "occurredAt" in command ? command.occurredAt : "omitted" })
      : command.type === "undo"
        ? JSON.stringify({ type: command.type, targetActionId: command.targetActionId })
        : command.type === "mark_next" || command.type === "start_new_run"
          ? JSON.stringify({ type: command.type, ...(command.type === "mark_next" && command.seasonKey ? { seasonKey: command.seasonKey } : {}) })
          : JSON.stringify({ type: command.type, episode: command.episode, ...(command.seasonKey ? { seasonKey: command.seasonKey } : {}) });
    if (prior) {
      if (prior.fingerprint !== fingerprint) throw new Error("Action ID was already used for a different command");
      return { replayed: true, revision: prior.revision };
    }
    const state = await ctx.db.query("animeTracking").withIndex("by_item", q => q.eq("itemId", id)).unique();
    const revision = state?.revision ?? 0;
    if (revision !== command.expectedRevision) throw new Error("Tracking changed; reload and retry this action");
    const seasonKey = "seasonKey" in command ? command.seasonKey ?? state?.activeSeasonKey : undefined;
    if (seasonKey !== undefined && (!seasonKey.trim() || seasonKey.length > 160)) throw new Error("Invalid season key");
    if ("episode" in command && (!Number.isSafeInteger(command.episode) || command.episode < 1 || command.episode > MAX_EPISODES || (item.totalEpisodes != null && command.episode > item.totalEpisodes))) throw new Error("Episode is outside the valid range");
    const marks = new Set(episodesIn(state?.marks ?? []));
    let runId = state?.runId ?? ""; let runSequence = state?.runSequence ?? 0; let startedAt = state?.startedAt ?? ""; let endedAt = state?.endedAt ?? null;
    let activeSeasonKey = state?.activeSeasonKey ?? "";
    let completionCount = state?.completionCount ?? 0;
    let newRun = false;
    let type = command.type; let payload: Record<string, unknown> = {}; let occurredAt = "occurredAt" in command ? command.occurredAt ?? null : null;
    let reversesActionId: string | null = null;
    let reversesEventId: Id<"activity"> | undefined;
    if (command.type === "start_new_run") {
      if (state && !state.endedAt) throw new Error("Finish the current viewing run before starting another");
      if (state) {
        const oldRun = await ctx.db.query("animeRuns").withIndex("by_run", q => q.eq("runId", state.runId)).unique();
        if (oldRun) await ctx.db.patch(oldRun._id, { marks: state.marks });
      }
      marks.clear();
      runSequence += 1; runId = crypto.randomUUID(); startedAt = new Date().toISOString(); endedAt = null; activeSeasonKey = MAIN_SEQUENCE;
      newRun = true;
      payload = { runId, sequence: runSequence, meaning: "viewing_run_started" };
    } else if (command.type === "undo") {
      const target = await ctx.db.query("animeActions").withIndex("by_item_action", q => q.eq("itemId", id).eq("actionId", command.targetActionId)).unique();
      if (!target || target.type === "undo" || target.reversesActionId !== null) throw new Error("Undo target is unavailable");
      if (target.revision !== revision) throw new Error("Tracking changed after this action; Undo was declined");
      reversesEventId = target.eventId;
      if (target.type.startsWith("mark_") || target.type === "unmark") {
        if (target.payload.seasonKey !== activeSeasonKey || target.payload.runId !== runId) throw new Error("Viewing run changed after this action");
        for (const episode of episodesIn(target.payload.additions ?? [])) {
          if (!marks.delete(episode)) throw new Error("Episode marks changed after this action");
        }
        for (const episode of episodesIn(target.payload.removals ?? [])) {
          if (marks.has(episode)) throw new Error("Episode marks changed after this action");
          marks.add(episode);
        }
      } else if (target.type === "log_completion") {
        completionCount = Math.max(0, completionCount - 1);
        if (typeof target.payload.previousEndedAt === "string" || target.payload.previousEndedAt === null) endedAt = target.payload.previousEndedAt;
        const run = await ctx.db.query("animeRuns").withIndex("by_run", q => q.eq("runId", runId)).unique();
        if (run) await ctx.db.patch(run._id, { endedAt });
      }
      else throw new Error("This action cannot be undone safely");
      reversesActionId = target.actionId; payload = { targetActionId: target.actionId, targetType: target.type };
    } else if (command.type === "log_completion") {
      if (occurredAt === null && !("occurredAt" in command)) occurredAt = new Date().toISOString();
      if (occurredAt !== null && (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(occurredAt) || !Number.isFinite(Date.parse(occurredAt)))) throw new Error("Invalid completion date");
      if (state?.endedAt) throw new Error("Start a new viewing run before logging completion");
      if (!runId) { runSequence = 1; runId = crypto.randomUUID(); startedAt = new Date().toISOString(); activeSeasonKey = MAIN_SEQUENCE; newRun = true; }
      completionCount += 1; payload = { occurrence: occurredAt === null ? "unknown" : "specified", completion: true, runId, previousEndedAt: endedAt };
      endedAt = new Date().toISOString();
      if (!newRun) {
        const run = await ctx.db.query("animeRuns").withIndex("by_run", q => q.eq("runId", runId)).unique();
        if (!run) throw new Error("Active viewing run is missing");
        await ctx.db.patch(run._id, { endedAt });
      }
    } else {
      if (state?.endedAt) throw new Error("Start a viewing run before marking episodes");
      if (!runId) { runSequence = 1; runId = crypto.randomUUID(); startedAt = new Date().toISOString(); activeSeasonKey = MAIN_SEQUENCE; newRun = true; }
      if ((seasonKey ?? activeSeasonKey) !== activeSeasonKey) throw new Error("Selected season is no longer active");
      const effectiveSeasonKey = seasonKey ?? activeSeasonKey;
      const episode = command.type === "mark_next" ? (() => { let n = 1; while (marks.has(n)) n++; return n; })() : command.episode;
      if (episode > MAX_EPISODES || (item.totalEpisodes != null && episode > item.totalEpisodes)) throw new Error("Episode total has been reached");
      const added: number[] = [];
      const removed: number[] = [];
      if (command.type === "unmark") {
        if (marks.delete(episode)) removed.push(episode);
      } else {
        for (let n = command.type === "mark_through" ? 1 : episode; n <= episode; n++) {
          if (!marks.has(n)) { marks.add(n); added.push(n); }
        }
      }
      payload = { runId, seasonKey: effectiveSeasonKey, episode, additions: compactEpisodes(added), removals: compactEpisodes(removed), watchedCount: marks.size };
    }
    const nextRevision = revision + 1;
    if (newRun) await ctx.db.insert("animeRuns", { itemId: id, runId, sequence: runSequence, startedAt, endedAt, marks: [] });
    const trackingState = { revision: nextRevision, runSequence, runId, startedAt, endedAt, activeSeasonKey, marks: compactEpisodes(marks), completionCount };
    if (state) await ctx.db.patch(state._id, trackingState);
    else await ctx.db.insert("animeTracking", { itemId: id, ...trackingState });
    const meaning = type === "log_completion" ? "completion_logged" : type === "undo" ? "action_reversed" : type === "start_new_run" ? "viewing_run_started" : type === "unmark" ? "episode_unmarked" : "episode_marked";
    const eventId = await ctx.db.insert("activity", { itemId: id, category: "anime", meaning, payload: { trackingAction: type, actionId: command.actionId, payload, occurredAt, reversesActionId }, occurredAt, ...(reversesEventId ? { reversesEventId } : {}) });
    await ctx.db.insert("animeActions", { itemId: id, actionId: command.actionId, fingerprint, type, revision: nextRevision, payload, occurredAt, reversesActionId, eventId });
    return { replayed: false, revision: nextRevision };
  },
});

export const remove = mutation({ args: { id: v.id("items") }, handler: async (ctx, { id }) => {
  await requireLocalLibrary(ctx);
  const item = await ctx.db.get(id);
  if (item?.category !== "anime") return null;
  const providerRows = await ctx.db.query("providerRecords").withIndex("by_item", q => q.eq("itemId", id)).take(2);
  if (providerRows.length > 1) throw new Error("Anime has unexpected provider identities");
  for (const row of providerRows) await ctx.db.delete(row._id);
  const state = await ctx.db.query("animeTracking").withIndex("by_item", q => q.eq("itemId", id)).unique();
  if (state) await ctx.db.delete(state._id);
  await ctx.db.delete(id);
  await ctx.scheduler.runAfter(0, internal.anime.cleanupDeletedAnime, { id });
  return null;
} });

export const cleanupDeletedAnime = internalMutation({ args: { id: v.id("items") }, returns: v.null(), handler: async (ctx, { id }) => {
  await requireLocalLibrary(ctx);
  if (await ctx.db.get(id)) return null;
  const batchSize = 10;
  const events = await ctx.db.query("activity").withIndex("by_item_recorded", q => q.eq("itemId", id)).take(batchSize);
  const actions = await ctx.db.query("animeActions").withIndex("by_item_revision", q => q.eq("itemId", id)).take(batchSize);
  const runs = await ctx.db.query("animeRuns").withIndex("by_item_sequence", q => q.eq("itemId", id)).take(batchSize);
  for (const row of [...events, ...actions, ...runs]) await ctx.db.delete(row._id);
  if (events.length === batchSize || actions.length === batchSize || runs.length === batchSize) await ctx.scheduler.runAfter(0, internal.anime.cleanupDeletedAnime, { id });
  return null;
} });

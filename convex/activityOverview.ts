import { v, type Infer } from "convex/values";
import { isItem } from "./model/items";
import { coverUrl } from "./model/covers";
import { internal as generated } from "./_generated/api";
import { internalMutation, mutation } from "./activityOverviewWrites";
import { query } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";

const category = v.union(
  v.literal("anime"),
  v.literal("movies"),
  v.literal("series"),
  v.literal("books"),
  v.literal("games"),
);
const jobId = v.id("activityOverviewJobs");
const nullableString = v.union(v.string(), v.null());
const nullableNumber = v.union(v.number(), v.null());
const recordValidator = v.object({ id: v.string(), recordedAt: nullableString, kind: v.string(), description: v.string(), context: v.optional(v.record(v.string(), v.any())) });
const titleValidator = v.object({ itemId: v.id("items"), title: v.string(), category, coverImage: nullableString, rating: nullableNumber, records: v.array(recordValidator), recordCount: v.number(), firstRecordedAt: nullableString, latestRecordedAt: nullableString, summary: v.string(), counts: v.record(v.string(), v.number()) });
const appreciationValidator = v.object({ ratedCount: v.number(), unratedCount: v.number(), meanRating: nullableNumber });
const genreValidator = v.object({ key: v.string(), genre: v.string(), titleCount: v.number(), appreciation: appreciationValidator });
const pageFields = { total: v.number(), hasMore: v.boolean(), cursor: nullableString };
const preparingValidator = v.object({ status: v.literal("preparing"), revision: v.number() });
const overviewValidator = v.union(preparingValidator, v.object({
  status: v.literal("ready"), revision: v.number(),
  period: v.object({ from: nullableString, to: nullableString, basis: v.literal("recordedAt"), category: v.union(category, v.null()) }),
  totals: v.object({ progressRecords: v.number(), completionLogs: v.number(), completedStatusRecords: v.number(), episodeMarksAdded: v.number(), additions: v.number() }),
  appreciation: appreciationValidator,
  genreCoverage: v.object({ basis: v.string(), eligibleTitleCount: v.number(), missingGenreTitleCount: v.number() }),
  page: v.union(v.object({ kind: v.union(v.literal("journal"), v.literal("additions")), ...pageFields, items: v.array(titleValidator) }), v.object({ kind: v.literal("genres"), ...pageFields, items: v.array(genreValidator) })),
}));
const titleRecordsValidator = v.union(preparingValidator, v.object({ status: v.literal("ready"), itemId: v.id("items"), total: v.number(), hasMore: v.boolean(), cursor: nullableString, records: v.array(recordValidator) }));
const genreTitlesValidator = v.union(preparingValidator, v.object({ status: v.literal("ready"), genre: nullableString, titleCount: v.number(), hasMore: v.boolean(), cursor: nullableString, titles: v.array(v.object({ itemId: v.id("items"), title: v.string(), category, coverImage: nullableString, rating: nullableNumber })) }));
const internalApi = generated as any;
const BATCH = 10;
const MARK_BATCH = 100;
const MAX_EPISODE = 10_000;
const LEASE_MS = 60_000;
const FAILURE_RETENTION_MS = 300_000;
type Job = Doc<"activityOverviewJobs">;
type ARecord = {
  id: string;
  recordedAt: string;
  kind: string;
  description: string;
  context?: Record<string, unknown>;
};
const aliases = new Map([
  ["sci-fi", "Science Fiction"],
  ["sci fi", "Science Fiction"],
  ["science-fiction", "Science Fiction"],
  ["science fiction", "Science Fiction"],
]);
function bounds(from?: string, to?: string) {
  if ((from === undefined) !== (to === undefined))
    throw new Error("Both Activity period bounds are required");
  if (from === undefined || to === undefined) return { from: null, to: null };
  if (
    from.length > 40 ||
    to.length > 40 ||
    !Number.isFinite(Date.parse(from)) ||
    !Number.isFinite(Date.parse(to)) ||
    Date.parse(from) >= Date.parse(to)
  )
    throw new Error("Invalid Activity period");
  return { from: new Date(from).toISOString(), to: new Date(to).toISOString() };
}
function key(category: string | undefined, from?: string, to?: string, categories?: string[]) {
  const period = bounds(from, to);
  return categories === undefined
    ? JSON.stringify({ category: category ?? null, ...period })
    : JSON.stringify({ category: category ?? null, categories, ...period });
}
const CATEGORY_ORDER = ["anime", "movies", "series", "books", "games"] as const;
function canonicalCategories(input: readonly (typeof CATEGORY_ORDER)[number][] | undefined, selected?: (typeof CATEGORY_ORDER)[number]) {
  if (input === undefined) return undefined;
  if (input.length < 1 || input.length > CATEGORY_ORDER.length || new Set(input).size !== input.length)
    throw new Error("Activity categories must be a nonempty unique subset");
  if (selected && !input.includes(selected)) throw new Error("Selected Activity category is not visible");
  return CATEGORY_ORDER.filter((candidate) => input.includes(candidate));
}
function inCategoryScope(j: Job, category: Doc<"items">["category"]) {
  return j.category ? j.category === category : j.categories === undefined || j.categories.includes(category);
}
function inPeriod(at: string, j: Job) {
  return j.from === null || (at >= j.from && at < j.to!);
}
function readCursor(cursor: string | null | undefined, job: Id<"activityOverviewJobs">, scope: string): string | null {
  if (cursor == null) return null;
  if (cursor.length > 65_536) throw new Error("Invalid Activity cursor");
  try {
    const value = JSON.parse(cursor);
    if (value.job === job && value.scope === scope && typeof value.cursor === "string") return value.cursor;
  } catch { /* Invalid cursors are rejected below. */ }
  throw new Error("Activity cursor does not match this result page");
}
function writeCursor(cursor: string | null, job: Id<"activityOverviewJobs">, scope: string): string | null {
  return cursor === null ? null : JSON.stringify({ job, scope, cursor });
}
function obj(x: unknown): Record<string, any> {
  return x && typeof x === "object" && !Array.isArray(x)
    ? (x as Record<string, any>)
    : {};
}
async function coverImage(ctx: QueryCtx | MutationCtx, item: Doc<"items">) {
  if (isItem(item)) return await coverUrl(ctx, item.cover);
  if (item.coverMode === "removed") return null;
  if (item.coverMode === "custom" && item.customCover) return await ctx.storage.getUrl(item.customCover.galleryId);
  if (item.category === "books") {
    if (item.coverMode === "provider" && item.providerCover) return await ctx.storage.getUrl(item.providerCover.galleryId);
    return item.coverStorageId ? await ctx.storage.getUrl(item.coverStorageId) : null;
  }
  return item.coverMode === "provider" ? item.remoteCoverUrl ?? item.providerPosterUrl ?? null : null;
}
function genreSource(item: Doc<"items">): unknown[] {
  const src = isItem(item) || item.category === "books" ? item.genres : item.details?.genres;
  return Array.isArray(src) ? src : [];
}
function normalizeGenre(value: unknown): { key: string; label: string } | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const trimmed = value.trim();
  const label = aliases.get(trimmed.toLowerCase()) ?? trimmed;
  return { key: label.toLowerCase(), label };
}
async function currentRevision(ctx: QueryCtx | MutationCtx) {
  return (await ctx.db.query("activityOverviewControl").first())?.revision ?? 0;
}
async function addCounter(
  ctx: MutationCtx,
  id: Id<"activityOverviewJobs">,
  field:
    | "additions"
    | "progressRecords"
    | "completedStatusRecords"
    | "completionLogs",
  amount: number,
) {
  const live = (await ctx.db.get(id)) as Job;
  await ctx.db.patch(id, { [field]: live[field] + amount });
}
async function schedule(ctx: MutationCtx, id: Id<"activityOverviewJobs">) {
  const job = await ctx.db.get(id);
  if (!job) return;
  await ctx.db.patch(id, { updatedAt: Date.now() });
  await ctx.scheduler.runAfter(0, internalApi.activityOverview.work, {
    jobId: id, generation: job.generation ?? 0,
  });
}
async function watch(ctx: MutationCtx, id: Id<"activityOverviewJobs">, generation: number) {
  await ctx.scheduler.runAfter(LEASE_MS, internalApi.activityOverview.watchdog, { jobId: id, generation });
}
async function titleRow(
  ctx: MutationCtx,
  j: Job,
  item: Doc<"items">,
  scope: "activity" | "additions",
) {
  let row = await ctx.db
    .query("activityOverviewTitles")
    .withIndex("by_job_item_scope", (q) =>
      q.eq("jobId", j._id).eq("itemId", item._id).eq("scope", scope),
    )
    .unique();
  if (!row) {
    const latestJob = (await ctx.db.get(j._id)) as Job;
    const id = await ctx.db.insert("activityOverviewTitles", {
      jobId: j._id,
      itemId: item._id,
      scope,
      category: item.category,
      title: item.title,
      titleSort: (isItem(item) ? item.titleSort : item.titleSortV1 ?? item.title.toLowerCase()),
      coverImage: await coverImage(ctx, item),
      rating: item.rating,
      genreState: genreSource(item).some((x) => normalizeGenre(x) !== null) ? "known" : "missing",
      recordCount: 0,
      latestRecordedAt: null,
      firstRecordedAt: null,
      counts: {},
      preview: [],
      summary: "Recorded activity",
      eligible: false,
    });
    await ctx.db.patch(
      j._id,
      scope === "activity"
        ? { titleCount: latestJob.titleCount + 1 }
        : { additionTitleCount: latestJob.additionTitleCount + 1 },
    );
    row = (await ctx.db.get(id)) as typeof row;
  }
  return row!;
}
async function addEligible(ctx: MutationCtx, j: Job, item: Doc<"items">) {
  if (!inCategoryScope(j, item.category)) return;
  const row = await ctx.db
    .query("activityOverviewTitles")
    .withIndex("by_job_item_scope", (q) =>
      q.eq("jobId", j._id).eq("itemId", item._id).eq("scope", "activity"),
    )
    .unique();
  if (row?.eligible) return;
  const live = (await ctx.db.get(j._id)) as Job;
  const genres = genreSource(item),
    hasGenre = genres.some((x) => normalizeGenre(x) !== null),
    rating =
      item.rating !== null &&
      Number.isFinite(item.rating) &&
      item.rating >= 0 &&
      item.rating <= 10
        ? item.rating
        : null;
  await ctx.db.patch(j._id, {
    eligibleTitleCount: live.eligibleTitleCount + 1,
    missingGenreTitleCount: live.missingGenreTitleCount + (hasGenre ? 0 : 1),
    ratedCount: live.ratedCount + (rating === null ? 0 : 1),
    unratedCount: live.unratedCount + (rating === null ? 1 : 0),
    ratingSum: live.ratingSum + (rating ?? 0),
  });
  if (row) await ctx.db.patch(row._id, { eligible: true });
  const queued = await ctx.db.query("activityOverviewGenreQueue")
    .withIndex("by_job_item", (q) => q.eq("jobId", j._id).eq("itemId", item._id)).unique();
  if (!queued) await ctx.db.insert("activityOverviewGenreQueue", { jobId: j._id, itemId: item._id, cursor: 0 });
}
async function addRecord(
  ctx: MutationCtx,
  j: Job,
  item: Doc<"items">,
  r: ARecord,
  scope: "activity" | "additions",
  qualify = false,
) {
  if (!inCategoryScope(j, item.category) || !inPeriod(r.recordedAt, j)) return;
  const addition = scope === "additions",
    sortKey = `${r.recordedAt}|${r.id}`;
  const prior = await ctx.db
    .query("activityOverviewRecords")
    .withIndex("by_job_item_sort", (q) =>
      q
        .eq("jobId", j._id)
        .eq("itemId", item._id)
        .eq("addition", addition)
        .eq("sortKey", sortKey),
    )
    .first();
  if (prior) return;
  await ctx.db.insert("activityOverviewRecords", {
    jobId: j._id,
    itemId: item._id,
    recordId: r.id,
    recordedAt: r.recordedAt,
    kind: r.kind,
    description: r.description,
    ...(r.context ? { context: r.context } : {}),
    addition,
    sortKey,
  });
  const t = await titleRow(ctx, j, item, scope),
    counts = {
      ...(t.counts as Record<string, number>),
      [r.kind]: ((t.counts as Record<string, number>)[r.kind] ?? 0) + 1,
    },
    // Expanded action context belongs only to the full record row; title previews
    // need the short display fields, not another three copies of episode lists.
    preview = [...t.preview, { id: r.id, recordedAt: r.recordedAt, kind: r.kind, description: r.description }]
      .sort(
        (a, b) =>
          b.recordedAt.localeCompare(a.recordedAt) || a.id.localeCompare(b.id),
      )
      .slice(0, 3);
  await ctx.db.patch(t._id, {
    recordCount: t.recordCount + 1,
    counts,
    preview,
    latestRecordedAt:
      r.recordedAt > (t.latestRecordedAt ?? "")
        ? r.recordedAt
        : t.latestRecordedAt,
    firstRecordedAt:
      r.recordedAt < (t.firstRecordedAt ?? r.recordedAt)
        ? r.recordedAt
        : t.firstRecordedAt,
    summary: r.description,
  });
  if (qualify && scope === "activity") await addEligible(ctx, j, item);
}
async function processEvent(ctx: MutationCtx, j: Job, e: Doc<"activity">) {
  if (!inCategoryScope(j, e.category)) return;
  const item = await ctx.db.get(e.itemId);
  if (!item || item.category !== e.category) return;
  const p = obj(e.payload);
  const linked = await ctx.db.query("activityOverviewActions")
    .withIndex("by_job_item_event", q => q.eq("jobId", j._id).eq("itemId", item._id).eq("eventId", e._id)).first();
  if (linked) return;
  if (typeof p.actionId === "string") {
    const action = await ctx.db.query("activityOverviewActions")
      .withIndex("by_job_item_action", q => q.eq("jobId", j._id).eq("itemId", item._id).eq("actionId", p.actionId)).first();
    if (action && !action.eventId) return;
  }
  const at = new Date(e.recordedAt ?? e._creationTime).toISOString();
  let kind = "",
    description = "",
    scope: "activity" | "additions" = "activity",
    qualifies = false;
  if (e.meaning === "item_added") {
    kind = "addition";
    description = "Added to library";
    scope = "additions";
  } else if (e.meaning === "reading_position_changed") {
    kind = "progress";
    description =
      typeof p.currentPage === "number" && p.currentPage > 0
        ? `Reached page ${p.currentPage}`
        : "Reading progress saved";
    qualifies = typeof p.currentPage === "number" && p.currentPage > 0;
  } else if (e.meaning === "game_play_logged") {
    kind = "progress";
    description =
      typeof p.total === "number"
        ? `Play logged · ${p.total} total`
        : "Play logged";
  } else if (e.meaning === "read_logged" || e.meaning === "completion_logged") {
    kind = "completion";
    description = e.meaning === "read_logged" ? "Read logged" : "Watch logged";
    qualifies = true;
  } else if (e.meaning === "read_count_corrected" || e.meaning === "completion_count_corrected") {
    kind = "correction";
    description = "Count corrected";
  } else if (e.meaning === "status_changed") {
    const to = typeof p.to === "string" ? p.to : "unknown";
    kind = "status";
    description = `Status changed to ${to === "active" ? "active" : to.replace(/_/g, " ")}`;
    qualifies = to === "completed";
  } else if (["rating_changed", "rating_cleared"].includes(e.meaning)) {
    kind = "rating";
    description = "Rating changed";
  } else if (
    ["note_added", "note_edited", "note_removed", "revisit_changed"].includes(
      e.meaning,
    )
  ) {
    kind = "reflection";
    description = "Notes or revisit changed";
  } else return;
  if (!inPeriod(at, j)) return;
  await addRecord(
    ctx,
    j,
    item,
    {
      id: String(e._id),
      recordedAt: at,
      kind,
      description,
      context: { ...p, occurredAt: e.occurredAt },
    },
    scope,
    qualifies,
  );
  if (scope === "additions") await addCounter(ctx, j._id, "additions", 1);
  else if (kind === "progress")
    await addCounter(ctx, j._id, "progressRecords", 1);
  else if (kind === "completion")
    await addCounter(ctx, j._id, "completionLogs", 1);
  if (e.meaning === "status_changed" && p.to === "completed")
    await addCounter(ctx, j._id, "completedStatusRecords", 1);
}
function ranges(
  a: Doc<"activityOverviewActions">,
  key: "additions" | "removals",
) {
  const x = obj(a.payload)[key];
  if (x === undefined) return [];
  if (!Array.isArray(x)) throw new Error("Invalid episode ranges in Activity source");
  return x;
}
// Range endpoints are inclusive; merge overlaps, then expand to the episode-number
// arrays rendered by Activity. The mutation contract caps any endpoint at 10,000.
function episodeNumbers(value: unknown): number[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new Error("Invalid episode ranges in Activity source");
  const intervals: Array<{ from: number; to: number }> = [];
  for (const entry of value) {
    const range = obj(entry);
    if (!Number.isSafeInteger(range.from) || !Number.isSafeInteger(range.to) || range.from < 1 || range.to < range.from || range.to > MAX_EPISODE)
      throw new Error("Invalid episode range in Activity source");
    intervals.push({ from: range.from, to: range.to });
  }
  intervals.sort((a, b) => a.from - b.from || a.to - b.to);
  const merged: Array<{ from: number; to: number }> = [];
  for (const range of intervals) {
    const last = merged[merged.length - 1];
    if (last && range.from <= last.to + 1) last.to = Math.max(last.to, range.to);
    else merged.push({ ...range });
  }
  const result: number[] = [];
  for (const { from, to } of merged) for (let episode = from; episode <= to; episode++) result.push(episode);
  return result;
}
function episodeActionDescription(type: string, episode: unknown, seasonValue: unknown) {
  if (typeof episode !== "number") return "Episode marks changed";
  const prefix = type === "mark_through" ? `Marked episodes through ${episode}` : `${type === "unmark" ? "Unmarked" : "Marked"} episode ${episode}`;
  const season = typeof seasonValue === "string" && seasonValue.startsWith("s:") ? seasonValue.slice(2) : null;
  return season === null ? prefix : `${prefix} in season ${season}`;
}
async function applyRanges(
  ctx: MutationCtx,
  j: Job,
  a: Doc<"activityOverviewActions">,
) {
  const p = obj(a.payload),
    run = a.runId ?? p.runId,
    season = p.seasonKey ?? a.seasonKey;
  if (!run || !season) return true;
  let op = j.actionOperation ?? "additions",
    idx = j.actionRangeIndex ?? 0,
    ep = j.actionEpisode,
    budget = MARK_BATCH;
  while (budget > 0) {
    const list = ranges(a, op as "additions" | "removals");
    if (idx >= list.length) {
      if (op === "additions") {
        op = "removals";
        idx = 0;
        ep = undefined;
        continue;
      }
      return true;
    }
    const rg = list[idx];
    if (!rg || !Number.isSafeInteger(rg.from) || !Number.isSafeInteger(rg.to) || rg.from < 1 || rg.to < rg.from || rg.to > MAX_EPISODE)
      throw new Error("Invalid episode range in Activity source");
    if (ep === undefined || ep < rg.from) ep = rg.from;
    if (ep! > rg.to) {
      idx++;
      ep = undefined;
      continue;
    }
    const episode = ep!;
    const old = await ctx.db
      .query("activityOverviewMarks")
      .withIndex("by_job_episode", (q) =>
        q
          .eq("jobId", j._id)
          .eq("itemId", a.itemId)
          .eq("runId", run)
          .eq("seasonKey", season)
          .eq("episode", episode),
      )
      .unique();
    if (op === "additions") {
      if (!old)
        await ctx.db.insert("activityOverviewMarks", {
          jobId: j._id,
          itemId: a.itemId,
          runId: run,
          seasonKey: season,
          episode,
          actionId: a.actionId,
          recordedAt: a.recordedAt,
        });
    } else if (old) await ctx.db.delete(old._id);
    ep = episode + 1;
    budget--;
  }
  await ctx.db.patch(j._id, {
    actionOperation: op,
    actionRangeIndex: idx,
    actionEpisode: ep,
  });
  return false;
}

export const start = mutation({
  args: {
    category: v.optional(category),
    categories: v.optional(v.array(category)),
    from: v.optional(v.string()),
    to: v.optional(v.string()),
  },
  returns: v.object({
    jobId,
    revision: v.number(),
    status: v.union(v.literal("preparing"), v.literal("ready")),
  }),
  handler: async (ctx, a) => {
    
    const scopedCategories = canonicalCategories(a.categories, a.category),
      b = bounds(a.from, a.to),
      k = key(a.category, a.from, a.to, scopedCategories),
      rev = await currentRevision(ctx),
      old = await ctx.db
        .query("activityOverviewJobs")
        .withIndex("by_key_revision", (q) => q.eq("key", k).eq("revision", rev))
        .first();
    const obsolete = await ctx.db.query("activityOverviewJobs").withIndex("by_revision", q => q.lt("revision", rev)).first();
    if (obsolete) await ctx.scheduler.runAfter(0, internalApi.activityOverview.cleanupObsolete, { jobId: obsolete._id });
    if (old) {
      if (old.status === "retryable_error") {
        const generation = (old.generation ?? 0) + 1;
        await ctx.db.patch(old._id, { status: "preparing", phase: "cleanup", phaseIndex: 0, error: undefined, updatedAt: Date.now(), generation });
        await schedule(ctx, old._id);
        await watch(ctx, old._id, generation);
      }
      return {
        jobId: old._id,
        revision: rev,
        status:
          old.status === "ready" ? ("ready" as const) : ("preparing" as const),
      };
    }
    const id = await ctx.db.insert("activityOverviewJobs", {
      key: k,
      revision: rev,
      category: a.category ?? null,
      ...(scopedCategories === undefined ? {} : { categories: scopedCategories }),
      from: b.from,
      to: b.to,
      status: "preparing",
      phase: "actions_anime",
      itemCursor: null,
      phaseIndex: 0,
      titleCount: 0,
      additionTitleCount: 0,
      genreCount: 0,
      progressRecords: 0,
      completionLogs: 0,
      completedStatusRecords: 0,
      episodeMarksAdded: 0,
      additions: 0,
      eligibleTitleCount: 0,
      missingGenreTitleCount: 0,
      ratedCount: 0,
      unratedCount: 0,
      ratingSum: 0,
      generation: 0,
      updatedAt: Date.now(),
    });
    await schedule(ctx, id);
    await watch(ctx, id, 0);
    return { jobId: id, revision: rev, status: "preparing" as const };
  },
});
export const status = query({
  args: { jobId },
  returns: v.object({
    status: v.union(
      v.literal("preparing"),
      v.literal("ready"),
      v.literal("retryable_error"),
    ),
    revision: v.number(),
    current: v.boolean(),
    retryable: v.boolean(),
  }),
  handler: async (ctx, { jobId }) => {
    
    const j = await ctx.db.get(jobId);
    if (!j) return { status: "preparing" as const, revision: await currentRevision(ctx), current: false, retryable: true };
    const current = j.revision === (await currentRevision(ctx));
    return {
      status: current ? j.status : ("preparing" as const),
      revision: j.revision,
      current,
      retryable: !current || j.status === "retryable_error",
    };
  },
});
async function pageTitles(
  ctx: QueryCtx,
  id: Id<"activityOverviewJobs">,
  scope: "activity" | "additions",
  cursor: string | null,
) {
  const p = await ctx.db
    .query("activityOverviewTitles")
    .withIndex("by_job_scope_latest", (q) =>
      q.eq("jobId", id).eq("scope", scope),
    )
    .order("desc")
    .paginate({ numItems: 10, cursor });
  return {
    titles: p.page.map((x) => ({
      itemId: x.itemId,
      title: x.title,
      category: x.category,
      coverImage: x.coverImage,
      rating: x.rating,
      records: x.preview,
      recordCount: x.recordCount,
      firstRecordedAt: x.firstRecordedAt,
      latestRecordedAt: x.latestRecordedAt,
      summary: x.summary,
      counts: x.counts,
    })),
    hasMore: !p.isDone,
    cursor: p.isDone ? null : p.continueCursor,
  };
}
export const overview = query({
  args: {
    jobId,
    page: v.union(v.literal("journal"), v.literal("additions"), v.literal("genres")),
    cursor: v.optional(v.union(v.string(), v.null())),
  },
  returns: overviewValidator,
  handler: async (ctx, a) => {
    
    const j = await ctx.db.get(a.jobId);
    if (!j) return { status: "preparing" as const, revision: await currentRevision(ctx) };
    if (j.status !== "ready" || j.revision !== (await currentRevision(ctx)))
      return { status: "preparing" as const, revision: j.revision };
    const cursorScope = `overview:${a.page}`;
    const cursor = readCursor(a.cursor, j._id, cursorScope);
    let page: Extract<Infer<typeof overviewValidator>, { status: "ready" }>["page"];
    if (a.page === "genres") {
      const p = await ctx.db.query("activityOverviewGenres")
        .withIndex("by_job_genre", (q) => q.eq("jobId", j._id)).order("asc")
        .paginate({ numItems: 20, cursor });
      page = { kind: "genres", total: j.genreCount, items: p.page.map(g => ({ key: g.key, genre: g.genre, titleCount: g.titleCount, appreciation: { ratedCount: g.ratedCount, unratedCount: g.unratedCount, meanRating: g.ratedCount ? g.ratingSum / g.ratedCount : null } })), hasMore: !p.isDone, cursor: p.isDone ? null : p.continueCursor };
    } else {
      const scope = a.page === "additions" ? "additions" : "activity";
      const p = await pageTitles(ctx, j._id, scope, cursor);
      page = { kind: a.page, total: scope === "activity" ? j.titleCount : j.additionTitleCount, items: p.titles, hasMore: p.hasMore, cursor: p.cursor };
    }
    return {
      status: "ready" as const, revision: j.revision,
      period: { from: j.from, to: j.to, basis: "recordedAt" as const, category: j.category },
      totals: { progressRecords: j.progressRecords, completionLogs: j.completionLogs, completedStatusRecords: j.completedStatusRecords, episodeMarksAdded: j.episodeMarksAdded, additions: j.additions },
      appreciation: { ratedCount: j.ratedCount, unratedCount: j.unratedCount, meanRating: j.ratedCount ? j.ratingSum / j.ratedCount : null },
      genreCoverage: { basis: "retained episode marks, completion evidence, and positive recorded positions", eligibleTitleCount: j.eligibleTitleCount, missingGenreTitleCount: j.missingGenreTitleCount },
      page: { ...page, cursor: writeCursor(page.cursor, j._id, cursorScope) },
    };
  },
});
export const titleRecords = query({
  args: {
    jobId,
    itemId: v.id("items"),
    scope: v.union(
      v.literal("all"),
      v.literal("activity"),
      v.literal("additions"),
    ),
    cursor: v.optional(v.union(v.string(), v.null())),
    numItems: v.optional(v.number()),
  },
  returns: titleRecordsValidator,
  handler: async (ctx, a) => {
    
    const j = await ctx.db.get(a.jobId);
    if (!j) return { status: "preparing" as const, revision: await currentRevision(ctx) };
    if (j.status !== "ready" || j.revision !== (await currentRevision(ctx)))
      return { status: "preparing" as const, revision: j.revision };
    const n = a.numItems ?? 25;
    if (!Number.isSafeInteger(n) || n < 1 || n > 50)
      throw new Error("History page size must be 1–50");
    const cursorScope = `records:${a.itemId}:${a.scope}`;
    const scopedRows = await ctx.db
      .query("activityOverviewTitles")
      .withIndex("by_job_item_scope", (x) => x.eq("jobId", j._id).eq("itemId", a.itemId))
      .take(2);
    if (!scopedRows.some((row) => a.scope === "all" || row.scope === a.scope))
      return { status: "ready" as const, itemId: a.itemId, total: 0, hasMore: false, cursor: null, records: [] };
    const addition = a.scope === "additions";
    const q = (a.scope === "all"
      ? ctx.db.query("activityOverviewRecords").withIndex("by_job_item_all_sort", x => x.eq("jobId", j._id).eq("itemId", a.itemId))
      : ctx.db.query("activityOverviewRecords").withIndex("by_job_item_sort", x => x.eq("jobId", j._id).eq("itemId", a.itemId).eq("addition", addition)))
      .order("desc");
    const p = await q.paginate({ numItems: n, cursor: readCursor(a.cursor, j._id, cursorScope) });
    const total =
      a.scope === "all"
        ? scopedRows.reduce((s, x) => s + x.recordCount, 0)
        : (scopedRows.find((x) => x.scope === a.scope)?.recordCount ?? 0);
    return {
      status: "ready" as const,
      itemId: a.itemId,
      total,
      hasMore: !p.isDone,
      cursor: writeCursor(p.isDone ? null : p.continueCursor, j._id, cursorScope),
      records: p.page.map((x) => ({
        id: x.recordId,
        recordedAt: x.recordedAt,
        kind: x.kind,
        description: x.description,
        ...(x.context ? { context: x.context } : {}),
      })),
    };
  },
});
export const genreTitles = query({
  args: {
    jobId,
    genreKey: v.string(),
    cursor: v.optional(v.union(v.string(), v.null())),
    numItems: v.optional(v.number()),
  },
  returns: genreTitlesValidator,
  handler: async (ctx, a) => {
    
    const j = await ctx.db.get(a.jobId);
    if (!j) return { status: "preparing" as const, revision: await currentRevision(ctx) };
    if (j.status !== "ready" || j.revision !== (await currentRevision(ctx)))
      return { status: "preparing" as const, revision: j.revision };
    const n = a.numItems ?? 25;
    if (
      !a.genreKey ||
      a.genreKey.length > 200 ||
      !Number.isSafeInteger(n) ||
      n < 1 ||
      n > 50
    )
      throw new Error("Invalid genre page");
    const cursorScope = `genre:${a.genreKey}`;
    const cursor = readCursor(a.cursor, j._id, cursorScope);
    const g = await ctx.db
      .query("activityOverviewGenres")
      .withIndex("by_job_key", (q) =>
        q.eq("jobId", j._id).eq("key", a.genreKey),
      )
      .unique();
    if (!g)
      return {
        status: "ready" as const,
        genre: null,
        titleCount: 0,
        hasMore: false,
        cursor: null,
        titles: [],
      };
    const p = await ctx.db
      .query("activityOverviewGenreTitles")
      .withIndex("by_job_genre_title", (q) =>
        q.eq("jobId", j._id).eq("genreKey", a.genreKey),
      )
      .order("asc")
      .paginate({ numItems: n, cursor });
    return {
      status: "ready" as const,
      genre: g.genre,
      titleCount: g.titleCount,
      hasMore: !p.isDone,
      cursor: writeCursor(p.isDone ? null : p.continueCursor, j._id, cursorScope),
      titles: p.page.map((x) => ({
        itemId: x.itemId,
        title: x.title,
        category: x.category,
        coverImage: x.coverImage,
        rating: x.rating,
      })),
    };
  },
});
export const watchdog = internalMutation({
  args: { jobId, generation: v.number() }, returns: v.null(),
  handler: async (ctx, { jobId, generation }) => {
    const job = await ctx.db.get(jobId);
    if (!job || job.status !== "preparing" || (job.generation ?? 0) !== generation) return null;
    if (job.revision !== await currentRevision(ctx)) {
      await ctx.db.patch(jobId, { status: "retryable_error", error: "Source changed during computation" });
      await ctx.scheduler.runAfter(0, internalApi.activityOverview.cleanupObsolete, { jobId });
    } else if (Date.now() - job.updatedAt >= LEASE_MS) {
      await ctx.db.patch(jobId, { status: "retryable_error", error: "Activity computation stalled; retry" });
      await ctx.scheduler.runAfter(FAILURE_RETENTION_MS, internalApi.activityOverview.cleanupObsolete, { jobId, abandonedGeneration: generation });
    } else await watch(ctx, jobId, generation);
    return null;
  },
});

export const cleanupObsolete = internalMutation({
  args: { jobId, phase: v.optional(v.number()), abandonedGeneration: v.optional(v.number()) }, returns: v.null(),
  handler: async (ctx, { jobId, phase = 0, abandonedGeneration }) => {
    const job = await ctx.db.get(jobId);
    const revision = await currentRevision(ctx);
    if (!job || (job.revision >= revision && !(abandonedGeneration !== undefined && job.status === "retryable_error" && (job.generation ?? 0) === abandonedGeneration))) return null;
    const rows = phase === 0 ? await ctx.db.query("activityOverviewActions").withIndex("by_job_recorded", q => q.eq("jobId", jobId)).take(1)
      : phase === 1 ? await ctx.db.query("activityOverviewMarks").withIndex("by_job_recorded", q => q.eq("jobId", jobId)).take(1)
      : phase === 2 ? await ctx.db.query("activityOverviewRecords").withIndex("by_job_scope_sort", q => q.eq("jobId", jobId)).take(1)
      : phase === 3 ? await ctx.db.query("activityOverviewTitles").withIndex("by_job_item_scope", q => q.eq("jobId", jobId)).take(1)
      : phase === 4 ? await ctx.db.query("activityOverviewGenreTitles").withIndex("by_job_genre_title", q => q.eq("jobId", jobId)).take(1)
      : phase === 5 ? await ctx.db.query("activityOverviewGenres").withIndex("by_job_key", q => q.eq("jobId", jobId)).take(1)
      : await ctx.db.query("activityOverviewGenreQueue").withIndex("by_job_item", q => q.eq("jobId", jobId)).take(1);
    if (rows[0]) await ctx.db.delete(rows[0]._id);
    if (!rows.length && phase === 6) {
      await ctx.db.delete(jobId);
      const next = await ctx.db.query("activityOverviewJobs").withIndex("by_revision", q => q.lt("revision", revision)).first();
      if (next) await ctx.scheduler.runAfter(0, internalApi.activityOverview.cleanupObsolete, { jobId: next._id });
    } else await ctx.scheduler.runAfter(0, internalApi.activityOverview.cleanupObsolete, { jobId, phase: rows.length ? phase : phase + 1, ...(abandonedGeneration === undefined ? {} : { abandonedGeneration }) });
    return null;
  },
});

export const work = internalMutation({
  args: { jobId, generation: v.optional(v.number()) },
  returns: v.null(),
  handler: async (ctx, { jobId, generation }) => {
    const j = await ctx.db.get(jobId);
    if (!j || j.status !== "preparing") return null;
    if (generation !== undefined && generation !== (j.generation ?? 0)) return null;
    if ((await currentRevision(ctx)) !== j.revision) {
      await ctx.db.patch(jobId, {
        status: "retryable_error",
        error: "Source changed during computation",
      });
      await ctx.scheduler.runAfter(0, internalApi.activityOverview.cleanupObsolete, { jobId });
      return null;
    }
    try {
      if (j.phase === "cleanup") {
        // A single staged source action can approach Convex's document limit.
        // Delete one row per transaction so cleanup is bounded by bytes as well as count.
        const batch = 1;
        const rows = j.phaseIndex === 0 ? await ctx.db.query("activityOverviewActions").withIndex("by_job_recorded", q => q.eq("jobId", jobId)).take(batch)
          : j.phaseIndex === 1 ? await ctx.db.query("activityOverviewMarks").withIndex("by_job_recorded", q => q.eq("jobId", jobId)).take(batch)
          : j.phaseIndex === 2 ? await ctx.db.query("activityOverviewRecords").withIndex("by_job_scope_sort", q => q.eq("jobId", jobId)).take(batch)
          : j.phaseIndex === 3 ? await ctx.db.query("activityOverviewTitles").withIndex("by_job_item_scope", q => q.eq("jobId", jobId)).take(batch)
              : j.phaseIndex === 4 ? await ctx.db.query("activityOverviewGenreTitles").withIndex("by_job_genre_title", q => q.eq("jobId", jobId)).take(batch)
          : j.phaseIndex === 5 ? await ctx.db.query("activityOverviewGenres").withIndex("by_job_key", q => q.eq("jobId", jobId)).take(batch)
          : await ctx.db.query("activityOverviewGenreQueue").withIndex("by_job_item", q => q.eq("jobId", jobId)).take(batch);
        for (const row of rows) await ctx.db.delete(row._id);
        if (rows.length < batch) {
          if (j.phaseIndex < 6) await ctx.db.patch(jobId, { phaseIndex: j.phaseIndex + 1 });
          else await ctx.db.patch(jobId, {
            phase: "actions_anime", phaseIndex: 0, phaseCursor: null, actionReplayCursor: null,
            currentItemId: undefined, pendingActionId: undefined, actionOperation: undefined, actionRangeIndex: undefined, actionEpisode: undefined,
            titleCount: 0, additionTitleCount: 0, genreCount: 0, progressRecords: 0, completionLogs: 0,
            completedStatusRecords: 0, episodeMarksAdded: 0, additions: 0, eligibleTitleCount: 0,
            missingGenreTitleCount: 0, ratedCount: 0, unratedCount: 0, ratingSum: 0,
          });
        }
        await schedule(ctx, jobId);
        return null;
      }
      if (j.phase === "actions_anime" || j.phase === "actions_series") {
        const table =
            j.phase === "actions_anime" ? "animeActions" : "seriesActions",
          p = await ctx.db
            .query(table)
            .order("asc")
            .paginate({
              numItems: BATCH,
              cursor: j.phaseCursor ?? null,
              maximumBytesRead: 1_000_000,
            });
        for (const a of p.page as any[]) {
        const item = (await ctx.db.get(a.itemId as Id<"items">)) as Doc<"items"> | null;
          if (
            !item ||
            !inCategoryScope(j, item.category) ||
            !["anime", "series"].includes(item.category)
          )
            continue;
          await ctx.db.insert("activityOverviewActions", {
            jobId,
            itemId: a.itemId,
            category: item.category,
            actionId: a.actionId,
            revision: a.revision,
            type: a.type,
            runId: a.runId ?? a.payload?.runId ?? null,
            ...(a.seasonKey ? { seasonKey: a.seasonKey } : {}),
            occurredAt: a.occurredAt,
            reversesActionId: a.reversesActionId,
            ...(a.eventId ? { eventId: a.eventId } : {}),
            payload: a.payload,
            recordedAt: new Date(a.recordedAt ?? a._creationTime).toISOString(),
          });
        }
        await ctx.db.patch(
          jobId,
          p.isDone
            ? j.phase === "actions_anime"
              ? { phase: "actions_series", phaseCursor: null }
              : { phase: "replay", phaseCursor: null, actionReplayCursor: null }
            : { phaseCursor: p.continueCursor },
        );
        await schedule(ctx, jobId);
        return null;
      }
      if (j.phase === "replay") {
        if (j.pendingActionId && j.currentItemId) {
          const a = await ctx.db
            .query("activityOverviewActions")
            .withIndex("by_job_item_action", (q) =>
              q
                .eq("jobId", jobId)
                .eq("itemId", j.currentItemId!)
                .eq("actionId", j.pendingActionId!),
            )
            .unique();
          if (a && (await applyRanges(ctx, j, a)))
            await ctx.db.patch(jobId, {
              pendingActionId: undefined,
              actionOperation: undefined,
              actionRangeIndex: undefined,
              actionEpisode: undefined,
            });
          await schedule(ctx, jobId);
          return null;
        }
        const p = await ctx.db
            .query("activityOverviewActions")
            .withIndex("by_job_recorded", (q) => q.eq("jobId", jobId))
            .order("asc")
            .paginate({
              numItems: 1,
              cursor: j.actionReplayCursor ?? null,
              maximumBytesRead: 500_000,
            }),
          a = p.page[0];
        if (!a) {
          await ctx.db.patch(jobId, { phase: "marks", phaseCursor: null });
          await schedule(ctx, jobId);
          return null;
        }
        const reversed =
            (
              await ctx.db
                .query("activityOverviewActions")
                .withIndex("by_job_item_reversal", (q) =>
                  q
                    .eq("jobId", jobId)
                    .eq("itemId", a.itemId)
                    .eq("reversesActionId", a.actionId),
                )
                .take(1)
            ).length > 0,
          item = await ctx.db.get(a.itemId),
          ap = obj(a.payload);
        if (item && (a.type === "undo" || reversed))
          await addRecord(
            ctx,
            j,
            item,
            {
              id: a.actionId,
              recordedAt: a.recordedAt,
              kind: "correction",
              description:
                a.type === "undo"
                  ? "Reversed an earlier action"
                : `Later reversed: ${a.type.replace(/_/g, " ")}`,
              context: a.type === "undo" ? { targetActionId: a.reversesActionId } : { actionId: a.actionId, occurredAt: a.occurredAt },
            },
            "activity",
          );
        else if (item && a.type === "log_completion") {
          await addRecord(
            ctx,
            j,
            item,
            {
              id: a.actionId,
              recordedAt: a.recordedAt,
              kind: "completion",
              description: "Completion logged",
              context: { occurredAt: a.occurredAt },
            },
            "activity",
            true,
          );
          if (inPeriod(a.recordedAt, j))
            await addCounter(ctx, jobId, "completionLogs", 1);
        } else if (
          item &&
          ["mark_next", "mark_only", "mark_through", "unmark"].includes(
            a.type,
          ) &&
          !reversed
        ) {
          await addRecord(
            ctx,
            j,
            item,
            {
              id: a.actionId,
              recordedAt: a.recordedAt,
              kind: "progress",
              description: episodeActionDescription(a.type, ap.episode, ap.seasonKey ?? a.seasonKey),
              context: {
                actionType: a.type,
                additions: episodeNumbers(ranges(a, "additions")),
                removals: episodeNumbers(ranges(a, "removals")),
                episode: ap.episode,
                seasonKey: ap.seasonKey ?? a.seasonKey,
                occurredAt: a.occurredAt,
              },
            },
            "activity",
          );
          await ctx.db.patch(jobId, {
            currentItemId: a.itemId,
            pendingActionId: a.actionId,
            actionOperation: "additions",
            actionRangeIndex: 0,
            actionEpisode: undefined,
            actionReplayCursor: p.continueCursor,
          });
          await schedule(ctx, jobId);
          return null;
        } else if (
          item &&
          ["start_new_run", "start_tracking"].includes(a.type) &&
          !reversed
        )
          await addRecord(
            ctx,
            j,
            item,
            {
              id: a.actionId,
              recordedAt: a.recordedAt,
              kind: "progress",
              description: "Started a new viewing",
            },
            "activity",
          );
        else if (item && a.type === "correct_count" && !reversed)
          await addRecord(
            ctx,
            j,
            item,
            {
              id: a.actionId,
              recordedAt: a.recordedAt,
              kind: "correction",
              description: "Count corrected",
              context: { value: ap.value },
            },
            "activity",
          );
        await ctx.db.patch(jobId, { actionReplayCursor: p.continueCursor });
        await schedule(ctx, jobId);
        return null;
      }
      if (j.phase === "marks") {
        const p = await ctx.db
          .query("activityOverviewMarks")
          .withIndex("by_job_recorded", (q) => q.eq("jobId", jobId))
          .order("asc")
          .paginate({
            numItems: 50,
            cursor: j.phaseCursor ?? null,
            maximumBytesRead: 500_000,
          });
        let count = j.episodeMarksAdded;
        for (const m of p.page)
          if (inPeriod(m.recordedAt, j)) {
            count++;
            const item = await ctx.db.get(m.itemId);
            if (item) await addEligible(ctx, j, item);
          }
        await ctx.db.patch(
          jobId,
          p.isDone
            ? {
                episodeMarksAdded: count,
                phase: "events",
                phaseCursor: null,
                phaseIndex: 0,
              }
            : { episodeMarksAdded: count, phaseCursor: p.continueCursor },
        );
        await schedule(ctx, jobId);
        return null;
      }
      if (j.phase === "events") {
        const cats: Doc<"items">["category"][] = j.category
            ? [j.category]
            : j.categories ?? [...CATEGORY_ORDER],
          cat = cats[j.phaseIndex];
        if (!cat) {
          await ctx.db.patch(jobId, { phase: "genres", phaseCursor: null, phaseIndex: 0 });
          await schedule(ctx, jobId);
          return null;
        }
        const p = await ctx.db
          .query("activity")
          .withIndex("by_category_recorded", (q) => q.eq("category", cat))
          .order("asc")
          .paginate({
            numItems: BATCH,
            cursor: j.phaseCursor ?? null,
            maximumBytesRead: 1_000_000,
          });
        for (const e of p.page) await processEvent(ctx, j, e);
        await ctx.db.patch(
          jobId,
          p.isDone
            ? { phaseIndex: j.phaseIndex + 1, phaseCursor: null }
            : { phaseCursor: p.continueCursor },
        );
        await schedule(ctx, jobId);
        return null;
      }
      if (j.phase === "genres") {
        const queued = await ctx.db.query("activityOverviewGenreQueue")
          .withIndex("by_job_item", q => q.eq("jobId", jobId)).order("asc").first();
        if (!queued) {
          if ((await currentRevision(ctx)) !== j.revision)
            await ctx.db.patch(jobId, { status: "retryable_error", error: "Source changed before publication" });
          else await ctx.db.patch(jobId, { phase: "ready", status: "ready", updatedAt: Date.now() });
          return null;
        }
        const item = await ctx.db.get(queued.itemId);
        if (!item) {
          await ctx.db.delete(queued._id);
          await schedule(ctx, jobId);
          return null;
        }
        const genres = genreSource(item);
        let cursor = queued.cursor;
        const stop = Math.min(cursor + 10, genres.length);
        for (; cursor < stop; cursor++) {
          const genre = normalizeGenre(genres[cursor]);
          if (!genre) continue;
          const titleSort = (isItem(item) ? item.titleSort : item.titleSortV1 ?? item.title.toLowerCase());
          const old = await ctx.db.query("activityOverviewGenreTitles")
            .withIndex("by_job_genre_title", q => q.eq("jobId", jobId).eq("genreKey", genre.key).eq("titleSort", titleSort).eq("itemId", item._id))
            .unique();
          if (old) continue;
          const rating = item.rating !== null && Number.isFinite(item.rating) && item.rating >= 0 && item.rating <= 10 ? item.rating : null;
          await ctx.db.insert("activityOverviewGenreTitles", {
            jobId, genreKey: genre.key, itemId: item._id, title: item.title, titleSort,
            category: item.category, coverImage: await coverImage(ctx, item), rating,
          });
          const group = await ctx.db.query("activityOverviewGenres")
            .withIndex("by_job_key", q => q.eq("jobId", jobId).eq("key", genre.key)).unique();
          if (group) await ctx.db.patch(group._id, {
            titleCount: group.titleCount + 1,
            ratedCount: group.ratedCount + (rating === null ? 0 : 1),
            unratedCount: group.unratedCount + (rating === null ? 1 : 0),
            ratingSum: group.ratingSum + (rating ?? 0),
          });
          else {
            await ctx.db.insert("activityOverviewGenres", {
              jobId, key: genre.key, genre: genre.label, titleCount: 1,
              ratedCount: rating === null ? 0 : 1,
              unratedCount: rating === null ? 1 : 0,
              ratingSum: rating ?? 0,
            });
            const live = await ctx.db.get(jobId) as Job;
            await ctx.db.patch(jobId, { genreCount: live.genreCount + 1 });
          }
        }
        if (cursor >= genres.length) await ctx.db.delete(queued._id);
        else await ctx.db.patch(queued._id, { cursor });
        await schedule(ctx, jobId);
        return null;
      }
    } catch (e) {
      const now = await ctx.db.get(jobId);
      if (now?.status === "preparing")
        await ctx.db.patch(jobId, {
          status: "retryable_error",
          error:
            e instanceof Error ? e.message.slice(0, 300) : "Aggregation failed",
        });
      if (now?.status === "preparing")
        await ctx.scheduler.runAfter(FAILURE_RETENTION_MS, internalApi.activityOverview.cleanupObsolete, { jobId, abandonedGeneration: now.generation ?? 0 });
    }
    return null;
  },
});

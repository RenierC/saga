import { titleSortKeyV1, withoutGallerySortFields } from "./titleSort";
import { frontier } from "./episodicRanges";
import { galleryPage, gallerySort, galleryStatus } from "./galleryQuery";
import { v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { query } from "./_generated/server";
import { internalMutation, mutation } from "./activityOverviewWrites";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { requireLocalLibrary } from "./policy";
import { isDemoBaselineAssetPinned } from "./demoRestoreAssets";

const MAX_EPISODES = 10_000;

export { tracking, command } from "./animeTracking";

async function coverUrls(ctx: QueryCtx, item: Extract<Doc<"items">, { category: "anime" }>) {
  const detail = item.coverMode === "removed" ? null : item.customCover ? await ctx.storage.getUrl(item.customCover.detailId) : item.coverMode === "provider" ? item.remoteCoverUrl ?? item.providerPosterUrl ?? null : null;
  const gallery = item.coverMode !== "removed" && item.customCover ? await ctx.storage.getUrl(item.customCover.galleryId) : detail;
  const { customCover: _custom, customCoverJob: _job, ...rest } = withoutGallerySortFields(item);
  return { ...rest, _creationTime: item.originalCreationTime ?? item._creationTime, details: item.details ?? {}, detailsRevision: item.detailsRevision ?? 0, coverRevision: item.coverRevision ?? 0, coverUrl: detail, galleryCoverUrl: gallery };
}
export const list = query({ args: { paginationOpts: paginationOptsValidator, status: galleryStatus, sort: gallerySort }, handler: async (ctx, { paginationOpts, status, sort }) => {
  await requireLocalLibrary(ctx);
  if (!Number.isSafeInteger(paginationOpts.numItems) || paginationOpts.numItems < 1 || paginationOpts.numItems > 100) throw new Error("Gallery page size must be 1–100");
  const page = await galleryPage(ctx, "anime", paginationOpts, status, sort);
  return { ...page, page: await Promise.all(page.page.map(async row => {
    if (row.category !== "anime") throw new Error("Category index returned a different item");
    const cover = await coverUrls(ctx, row);
    const tracking = await ctx.db.query("animeTracking").withIndex("by_item", q => q.eq("itemId", row._id)).unique();
    const episode = frontier(tracking?.marks ?? []);
    return { ...(tracking ? { galleryProgress: { category: "anime" as const, currentEpisode: episode, totalEpisodes: row.totalEpisodes } } : {}), _id: row._id, _creationTime: row.originalCreationTime ?? row._creationTime, category: row.category, title: row.title, year: row.year, totalEpisodes: row.totalEpisodes, status: row.status, rating: row.rating, galleryCoverUrl: cover.galleryCoverUrl };
  })) };
} });

export const get = query({ args: { id: v.id("items") }, handler: async (ctx, { id }) => {
  await requireLocalLibrary(ctx);
  const item = await ctx.db.get(id);
  return item?.category === "anime" ? await coverUrls(ctx, item) : null;
} });

export const search = query({ args: { text: v.string() }, handler: async (ctx, { text }) => {
  await requireLocalLibrary(ctx);
  const term = text.trim();
  if (term.length > 120) throw new Error("Search text must be 120 characters or fewer");
  const rows = term ? await ctx.db.query("items").withSearchIndex("search_title", q => q.search("title", term).eq("category", "anime")).take(50) : [];
  return rows.filter((row): row is Extract<Doc<"items">, { category: "anime" }> => row.category === "anime").map(withoutGallerySortFields);
} });

export const providerMatches = query({ args: { ids: v.array(v.string()) }, handler: async (ctx, { ids }) => {
  await requireLocalLibrary(ctx);
  if (ids.length > 50 || ids.some(id => !/^[0-9]{1,20}$/.test(id))) throw new Error("Invalid Kitsu anime IDs");
  const matches = await Promise.all(ids.map(async id => {
    const record = await ctx.db.query("providerRecords").withIndex("by_exact_record", q => q.eq("category", "anime").eq("provider", "kitsu").eq("providerId", id)).unique();
    const item = record && await ctx.db.get(record.itemId);
    return item?.category === "anime" && item.source?.provider === "kitsu" && item.source.id === id ? { id, itemId: item._id } : null;
  }));
  return matches.filter((row): row is NonNullable<typeof row> => row !== null);
} });

const statusValidator = v.union(v.literal("watchlist"), v.literal("in_progress"), v.literal("completed"), v.literal("paused"), v.literal("dropped"));
const personalChange = v.union(
  v.object({ field: v.literal("status"), value: statusValidator, expected: statusValidator }),
  v.object({ field: v.literal("rating"), value: v.union(v.number(), v.null()), expected: v.union(v.number(), v.null()) }),
  v.object({ field: v.literal("note"), value: v.string(), expected: v.string() }),
  v.object({ field: v.literal("revisit"), value: v.union(v.boolean(), v.null()), expected: v.union(v.boolean(), v.null()) }),
);
const animeDetailsValidator = v.object({
  description: v.optional(v.union(v.string(), v.null())), studio: v.optional(v.union(v.string(), v.null())),
  animeType: v.optional(v.union(v.string(), v.null())), sourceMaterial: v.optional(v.union(v.string(), v.null())),
  airingStatus: v.optional(v.union(v.string(), v.null())), genres: v.optional(v.union(v.array(v.string()), v.null())),
});

async function priorEdit(ctx: MutationCtx, id: Id<"items">, intentId: string, fingerprint: string) {
  if (!intentId.trim() || intentId.length > 200) throw new Error("Invalid intent ID");
  const prior = await ctx.db.query("itemIntents").withIndex("by_intent", q => q.eq("intentId", intentId)).unique();
  if (!prior) return false;
  if (prior.category !== "anime" || prior.itemId !== id || prior.fingerprint !== fingerprint) throw new Error("Intent ID was already used for a different submission");
  if (prior.deleted || !(await ctx.db.get(id))) throw new Error("This submission was deleted and cannot be replayed");
  return true;
}

export const updatePersonal = mutation({ args: { id: v.id("items"), intentId: v.string(), change: personalChange }, returns: v.null(), handler: async (ctx, { id, intentId, change }) => {
  await requireLocalLibrary(ctx);
  const item = await ctx.db.get(id);
  if (item?.category !== "anime") throw new Error("Anime no longer exists");
  const fingerprint = JSON.stringify({ action: "updatePersonal", id, change });
  if (await priorEdit(ctx, id, intentId, fingerprint)) return null;
  const current = item[change.field];
  if (current !== change.expected) throw new Error(`Anime ${change.field} changed; reload before saving`);
  if (change.field === "rating" && change.value !== null && (!Number.isInteger(change.value) || change.value < 0 || change.value > 10)) throw new Error("Rating must be from 0 to 10");
  if (change.field === "note" && change.value.length > 20_000) throw new Error("Personal note is too long");
  if (current !== change.value) {
    await ctx.db.patch(id, { [change.field]: change.value, galleryUpdatedAtV1: Date.now(), ...(change.field === "rating" ? { ratingSortV1: change.value ?? 0 } : {}) });
    const meaning = change.field === "status" ? "status_changed" : change.field === "rating" ? change.value === null ? "rating_cleared" : "rating_changed" : change.field === "revisit" ? "revisit_changed" : !current && change.value ? "note_added" : current && !change.value ? "note_removed" : "note_edited";
    const payload = change.field === "status" ? { from: String(current), to: change.value } : change.field === "rating" ? { rating: change.value } : change.field === "revisit" ? { prevRevisit: change.expected, revisit: change.value } : { contentLength: change.value.length };
    await ctx.db.insert("activity", { itemId: id, category: "anime", meaning, payload, occurredAt: null });
  }
  await ctx.db.insert("itemIntents", { intentId, fingerprint, category: "anime", itemId: id, deleted: false });
  return null;
} });

export const editDetails = mutation({ args: { id: v.id("items"), intentId: v.string(), expectedRevision: v.number(), title: v.string(), year: v.optional(v.union(v.number(), v.null())), totalEpisodes: v.optional(v.union(v.number(), v.null())), details: animeDetailsValidator }, returns: v.null(), handler: async (ctx, args) => {
  await requireLocalLibrary(ctx);
  const item = await ctx.db.get(args.id);
  if (item?.category !== "anime") throw new Error("Anime no longer exists");
  const title = args.title.trim();
  if (!title || title.length > 500) throw new Error("Title must contain 1–500 characters");
  if (args.year != null && (!Number.isSafeInteger(args.year) || args.year < 1 || args.year > 9999)) throw new Error("Year is out of range");
  if (args.totalEpisodes != null && (!Number.isSafeInteger(args.totalEpisodes) || args.totalEpisodes < 0 || args.totalEpisodes > MAX_EPISODES)) throw new Error("Episode total is out of range");
  const fingerprint = JSON.stringify({ action: "editDetails", id: args.id, expectedRevision: args.expectedRevision, title, year: args.year, totalEpisodes: args.totalEpisodes, details: args.details });
  if (await priorEdit(ctx, args.id, args.intentId, fingerprint)) return null;
  if ((item.detailsRevision ?? 0) !== args.expectedRevision) throw new Error("Anime details changed; reopen Edit details before saving");
  const cleared = new Set(item.details?.providerCleared ?? []);
  for (const [key, value] of Object.entries(args.details)) {
    if (key === "genres") { if (value != null && (!Array.isArray(value) || value.length > 50 || value.some(g => typeof g !== "string" || g.length > 100))) throw new Error("Invalid anime genres"); }
    else if (value != null && (typeof value !== "string" || value.length > (key === "description" ? 10_000 : 500))) throw new Error("Anime detail is too long");
    if (value === null || value === "" || Array.isArray(value) && !value.length) cleared.add(key); else cleared.delete(key);
  }
  if (args.totalEpisodes !== undefined) { if (args.totalEpisodes === null) cleared.add("totalEpisodes"); else cleared.delete("totalEpisodes"); }
  const details = { ...(item.details ?? {}), ...args.details, providerCleared: [...cleared] };
  const previousDetails = { ...(item.details ?? {}), providerCleared: item.details?.providerCleared ?? [] };
  const changed = title !== item.title || (args.year !== undefined && (args.year !== item.year || (item.yearCleared ?? false) !== (args.year === null))) || (args.totalEpisodes !== undefined && args.totalEpisodes !== item.totalEpisodes) || JSON.stringify(details) !== JSON.stringify(previousDetails);
  if (changed) {
    await ctx.db.patch(args.id, { title, titleSortV1: titleSortKeyV1(title), galleryUpdatedAtV1: Date.now(), searchText: title, ...(args.year !== undefined ? { year: args.year, yearCleared: args.year === null } : {}), ...(args.totalEpisodes !== undefined ? { totalEpisodes: args.totalEpisodes } : {}), details, detailsRevision: (item.detailsRevision ?? 0) + 1 });
    await ctx.db.insert("activity", { itemId: args.id, category: "anime", meaning: "details_edited", payload: { detailsEdited: true }, occurredAt: null });
  }
  await ctx.db.insert("itemIntents", { intentId: args.intentId, fingerprint, category: "anime", itemId: args.id, deleted: false });
  return null;
} });

export const create = mutation({
  args: { title: v.string(), expectedGeneration: v.optional(v.number()), year: v.union(v.number(), v.null()), totalEpisodes: v.union(v.number(), v.null()), intentId: v.string(), status: v.optional(statusValidator), note: v.optional(v.string()), source: v.optional(v.object({ provider: v.string(), id: v.string(), summary: v.string() })), provider: v.optional(v.object({ id: v.string(), canonicalUrl: v.string(), posterUrl: v.optional(v.string()), details: v.object({ description: v.union(v.string(), v.null()), totalEpisodes: v.union(v.number(), v.null()), animeType: v.union(v.string(), v.null()), airingStatus: v.union(v.string(), v.null()) }) })) },
  returns: v.object({ id: v.id("items"), created: v.boolean() }),
  handler: async (ctx, args) => {
    await requireLocalLibrary(ctx);
    const title = args.title.trim();
    if (!title || title.length > 500 || (args.year !== null && (!Number.isInteger(args.year) || args.year < 1 || args.year > 9999)) ||
      (args.totalEpisodes !== null && (!Number.isInteger(args.totalEpisodes) || args.totalEpisodes < 0 || args.totalEpisodes > MAX_EPISODES)) || (args.note?.length ?? 0) > 20_000 || !args.intentId.trim() || args.intentId.length > 200) throw new Error("Invalid anime details");
    const provider = args.provider;
    if (provider) {
      let posterValid = true;
      if (provider.posterUrl) { try { const url = new URL(provider.posterUrl); posterValid = url.protocol === "https:" && !url.username && !url.password && provider.posterUrl.length <= 2000; } catch { posterValid = false; } }
      if (args.source || !/^[0-9]{1,20}$/.test(provider.id) || provider.canonicalUrl !== `https://kitsu.io/anime/${provider.id}` || !posterValid || provider.details.totalEpisodes !== args.totalEpisodes || (provider.details.description?.length ?? 0) > 10_000 || (provider.details.animeType?.length ?? 0) > 500 || (provider.details.airingStatus?.length ?? 0) > 500) throw new Error("Invalid Kitsu anime details");
    }
    const source = provider ? { provider: "kitsu", id: provider.id, summary: provider.details.description ?? "", canonicalUrl: provider.canonicalUrl, ...(provider.posterUrl ? { coverId: provider.posterUrl } : {}) } : args.source ?? { provider: "manual", id: "", summary: "" };
    if (!source.provider.trim() || source.provider.length > 80 || source.id.length > 500 || source.summary.length > 10_000 ||
      (source.provider === "manual" && source.id) || (source.provider !== "manual" && !source.id)) throw new Error("Invalid anime source identity");
    const fingerprint = JSON.stringify({ category: "anime", title, year: args.year, totalEpisodes: args.totalEpisodes, source, ...(provider ? { provider } : {}), ...(args.status && args.status !== 'watchlist' ? { status: args.status } : {}), ...(args.note ? { note: args.note } : {}) });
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
        const existing = await ctx.db.get(provider.itemId);
        if (existing?.category !== "anime" || existing.source?.provider !== source.provider || existing.source.id !== source.id) throw new Error("Anime provider identity is already assigned to another record");
        await ctx.db.insert("itemIntents", { intentId: args.intentId, fingerprint, category: "anime", itemId: provider.itemId, deleted: false });
        return { id: provider.itemId, created: false };
      }
    }
    const sourceKey = source.id ? `${source.provider}:${source.id}` : undefined;
    const id = await ctx.db.insert("items", { category: "anime", title, titleSortV1: titleSortKeyV1(title), galleryUpdatedAtV1: Date.now(), searchText: title, year: args.year, totalEpisodes: args.totalEpisodes, status: args.status ?? "watchlist", rating: null, ratingSortV1: 0, consumptionCount: null, revisit: null, note: args.note ?? "", source, sourceKey, ...(provider ? { details: { description: provider.details.description, animeType: provider.details.animeType, airingStatus: provider.details.airingStatus, descriptionChecked: true }, providerPosterUrl: provider.posterUrl, coverMode: "provider" as const } : {}) });
    await ctx.db.insert("activity", { itemId: id, category: "anime", meaning: "item_added", payload: {}, occurredAt: null });
    if (source.id) await ctx.db.insert("providerRecords", { category: "anime", provider: source.provider, providerId: source.id, itemId: id });
    await ctx.db.insert("itemIntents", { intentId: args.intentId, fingerprint, category: "anime", itemId: id, deleted: false });
    return { id, created: true };
  },
});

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
  const page = await ctx.db.query("activity").withIndex("by_item_recorded", q => q.eq("itemId", id)).order("desc").paginate({ ...paginationOpts, maximumBytesRead: 2_000_000 });
  return { ...page, page: page.page.map(row => ({ ...row, _creationTime: row.recordedAt ?? row._creationTime })) };
} });

export const remove = mutation({ args: { id: v.id("items") }, handler: async (ctx, { id }) => {
  await requireLocalLibrary(ctx);
  const item = await ctx.db.get(id);
  if (item?.category !== "anime") return null;
  const providerRows = await ctx.db.query("providerRecords").withIndex("by_item", q => q.eq("itemId", id)).take(2);
  if (providerRows.length > 1) throw new Error("Anime has unexpected provider identities");
  for (const row of providerRows) await ctx.db.delete(row._id);
  const refs = await ctx.db.query("coverReferences").withIndex("by_item", q => q.eq("itemId", id)).take(10);
  for (const ref of refs) await ctx.db.delete(ref._id);
  const state = await ctx.db.query("animeTracking").withIndex("by_item", q => q.eq("itemId", id)).unique();
  if (state) await ctx.db.delete(state._id);
  await ctx.db.delete(id);
  for (const storageId of new Set([...refs.map(row => row.storageId), item.customCover?.detailId, item.customCover?.galleryId].filter((value): value is Id<"_storage"> => Boolean(value)))) {
    if (!(await ctx.db.query("coverReferences").withIndex("by_storage", q => q.eq("storageId", storageId)).first()) && !(await isDemoBaselineAssetPinned(ctx, storageId)) && await ctx.db.system.get(storageId)) await ctx.storage.delete(storageId);
  }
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

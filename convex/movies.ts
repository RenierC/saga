import { titleSortKeyV1, withoutGallerySortFields } from "./titleSort";
import { galleryPage, gallerySort, galleryStatus } from "./galleryQuery";
import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { internalQuery, query } from "./_generated/server";
import { internalMutation, mutation } from "./activityOverviewWrites";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { requireLocalLibrary } from "./policy";
import { isDemoBaselineAssetPinned } from "./demoRestoreAssets";

const status = v.union(v.literal("watchlist"), v.literal("in_progress"), v.literal("completed"), v.literal("dropped"), v.literal("paused"));

const detailsValidator = v.object({ year: v.optional(v.union(v.number(), v.null())), runtime: v.optional(v.union(v.number(), v.null())), director: v.optional(v.union(v.string(), v.null())), plot: v.optional(v.union(v.string(), v.null())), genres: v.optional(v.union(v.array(v.string()), v.null())), imdbRating: v.optional(v.union(v.number(), v.null())) });
const movie = (row: Doc<"items">): row is Extract<Doc<"items">, { category: "movies" }> => row.category === "movies";
type Movie = Extract<Doc<"items">, { category: "movies" }>;
const movieId = v.id("items");
const intentText = v.string();


async function getMovie(ctx: QueryCtx | MutationCtx, id: Id<"items">) {
  await requireLocalLibrary(ctx);
  const row = await ctx.db.get(id);
  return row && movie(row) ? row : null;
}
async function requiredMovie(ctx: QueryCtx | MutationCtx, id: Id<"items">) {
  const row = await getMovie(ctx, id);
  if (!row) throw new Error("Movie no longer exists");
  return row;
}
function validIntent(value: string) { if (!value.trim() || value.length > 200) throw new Error("Invalid intent ID"); }
async function priorIntent(ctx: MutationCtx, intentId: string, fingerprint: string, id?: Id<"items">) {
  validIntent(intentId);
  const prior = await ctx.db.query("itemIntents").withIndex("by_intent", q => q.eq("intentId", intentId)).unique();
  if (!prior) return null;
  if (prior.category !== "movies" || prior.fingerprint !== fingerprint || (id && prior.itemId !== id)) throw new Error("Intent ID was already used for a different submission");
  if (prior.deleted || !prior.itemId || !(await ctx.db.get(prior.itemId))) throw new Error("This submission was deleted and cannot be replayed");
  return prior.itemId;
}
async function receipt(ctx: MutationCtx, intentId: string, fingerprint: string, id: Id<"items">) {
  await ctx.db.insert("itemIntents", { intentId, fingerprint, category: "movies", itemId: id, deleted: false });
}
async function event(ctx: MutationCtx, itemId: Id<"items">, meaning: "item_added" | "details_edited" | "status_changed" | "rating_changed" | "rating_cleared" | "revisit_changed" | "note_added" | "note_edited" | "note_removed" | "completion_logged" | "completion_count_corrected", payload: Record<string, string | number | boolean | null> = {}) {
  await ctx.db.insert("activity", { itemId, category: "movies", meaning, payload, occurredAt: null });
}
async function releaseCustomCover(ctx: MutationCtx, itemId: Id<"items">, cover: Movie["customCover"]) {
  if (!cover) return;
  for (const storageId of [cover.detailId, cover.galleryId]) {
    for (const ref of await ctx.db.query("coverReferences").withIndex("by_storage", q => q.eq("storageId", storageId)).take(100)) if (ref.itemId === itemId) await ctx.db.delete(ref._id);
    const remaining = await ctx.db.query("coverReferences").withIndex("by_storage", q => q.eq("storageId", storageId)).first();
    if (!remaining && !(await isDemoBaselineAssetPinned(ctx, storageId)) && await ctx.db.system.get(storageId)) await ctx.storage.delete(storageId);
  }
}
function publicMovie(item: Movie) {
  const { customCoverJob: _job, customCover: _custom, ...rest } = withoutGallerySortFields(item);
  return { ...rest, _creationTime: item.originalCreationTime ?? item._creationTime, details: item.details ?? {}, detailsRevision: item.detailsRevision ?? 0, coverRevision: item.coverRevision ?? 0, galleryCoverUrl: undefined as string | null | undefined, coverUrl: undefined as string | null | undefined };
}
async function withCoverUrls(ctx: QueryCtx, item: Movie) {
  const detail = item.coverMode === "custom" && item.customCover ? await ctx.storage.getUrl(item.customCover.detailId)
    : item.coverMode === "removed" ? null : item.coverMode === "provider" ? item.remoteCoverUrl ?? item.providerPosterUrl ?? null : null;
  const gallery = item.coverMode === "custom" && item.customCover ? await ctx.storage.getUrl(item.customCover.galleryId) : detail;
  return { ...publicMovie(item), coverUrl: detail, galleryCoverUrl: gallery };
}
async function galleryMovie(ctx: QueryCtx, item: Movie) {
  const art = await withCoverUrls(ctx, item);
  return { _id: art._id, _creationTime: item.originalCreationTime ?? art._creationTime, title: art.title, details: { year: item.details?.year }, status: art.status, rating: art.rating, coverUrl: art.coverUrl, galleryCoverUrl: art.galleryCoverUrl, consumptionCount: art.consumptionCount };
}
function validHttpsUrl(value: string) { try { const url = new URL(value); return url.protocol === "https:" && value.length <= 2000; } catch { return false; } }
function validateDetails(details: Record<string, unknown>) {
  const { year, runtime, director, plot, genres, imdbRating } = details;
  if (year != null && (!Number.isSafeInteger(year) || (year as number) < 1800 || (year as number) > 2100)) throw new Error("Movie year must be between 1800 and 2100");
  if (runtime != null && (!Number.isSafeInteger(runtime) || (runtime as number) < 1 || (runtime as number) > 1000)) throw new Error("Runtime must be a positive whole number");
  for (const text of [director, plot]) if (text != null && typeof text === "string" && text.length > (text === plot ? 10_000 : 500)) throw new Error("Movie details are too long");
  if (genres != null && (!Array.isArray(genres) || genres.length > 50 || genres.some(g => typeof g !== "string" || g.length > 100))) throw new Error("Invalid movie genres");
  if (imdbRating != null && (typeof imdbRating !== "number" || !Number.isFinite(imdbRating) || imdbRating < 0 || imdbRating > 10)) throw new Error("IMDb rating must be from 0 to 10");
}

export const list = query({
  args: { paginationOpts: paginationOptsValidator, status: galleryStatus, sort: gallerySort, year: v.optional(v.number()) },
  handler: async (ctx, { paginationOpts, status, sort, year }) => {
    await requireLocalLibrary(ctx);
    if (!Number.isSafeInteger(paginationOpts.numItems) || paginationOpts.numItems < 1 || paginationOpts.numItems > 100) throw new Error("Gallery page size must be 1–100");
    const page = await galleryPage(ctx, "movies", paginationOpts, status, sort, year);
    return { ...page, page: await Promise.all(page.page.filter(movie).map(item => galleryMovie(ctx, item))) };
  },
});
export const search = query({
  args: { text: v.string() },
  handler: async (ctx, { text }) => {
    await requireLocalLibrary(ctx);
    const normalized = text.trim();
    if (normalized.length > 120) throw new Error("Search text must be 120 characters or fewer");
    const results = normalized ? await ctx.db.query("items").withSearchIndex("search_title", q => q.search("title", normalized).eq("category", "movies")).take(50)
      : await ctx.db.query("items").withIndex("by_category", q => q.eq("category", "movies")).order("desc").take(50);
    return await Promise.all(results.filter(movie).map(item => galleryMovie(ctx, item)));
  },
});
export const get = query({
  args: { id: v.string() },
  handler: async (ctx, { id }) => {
    await requireLocalLibrary(ctx);
    const item = await ctx.db.normalizeId("items", id);
    if (!item) return null;
    const row = await ctx.db.get(item);
    return row && movie(row) ? await withCoverUrls(ctx, row) : null;
  },
});
export const providerMatches = query({
  args: { ids: v.array(v.string()) }, returns: v.array(v.object({ id: v.string(), itemId: movieId })),
  handler: async (ctx, { ids }) => {
    await requireLocalLibrary(ctx);
    if (ids.length > 50 || ids.some(id => !id || id.length > 500)) throw new Error("Invalid provider IDs");
    const matches = await Promise.all(ids.map(async id => {
      const row = await ctx.db.query("providerRecords").withIndex("by_exact_record", q => q.eq("category", "movies").eq("provider", "cinemeta").eq("providerId", id)).unique();
      const item = row ? await ctx.db.get(row.itemId) : null;
      return item && movie(item) ? { id, itemId: row!.itemId } : null;
    }));
    return matches.filter((match): match is NonNullable<typeof match> => match !== null);
  },
});
export const create = mutation({
  args: { intentId: intentText, expectedGeneration: v.optional(v.number()), title: v.string(), year: v.optional(v.number()), status: v.optional(status), note: v.optional(v.string()), provider: v.optional(v.object({ id: v.string(), posterUrl: v.optional(v.string()) })) },
  returns: v.object({ id: movieId, created: v.boolean() }),
  handler: async (ctx, args) => {
    await requireLocalLibrary(ctx);
    const title = args.title.trim();
    if (!title || title.length > 500 || (args.year !== undefined && (!Number.isSafeInteger(args.year) || args.year < 1800 || args.year > 2100)) || (args.note?.length ?? 0) > 20_000) throw new Error("Invalid movie submission");
    if (args.provider && (!/^tt\d{7,10}$/.test(args.provider.id) || (args.provider.posterUrl && !validHttpsUrl(args.provider.posterUrl)))) throw new Error("Invalid Cinemeta movie identity or poster URL");
    const normalized = { intentId: args.intentId, title, year: args.year ?? null, status: args.status ?? "watchlist", note: args.note ?? "", provider: args.provider ?? null };
    const fingerprint = JSON.stringify(normalized);
    const prior = await priorIntent(ctx, args.intentId, fingerprint);
    if (prior) return { id: prior, created: false };
    if (args.provider) {
      const existing = await ctx.db.query("providerRecords").withIndex("by_exact_record", q => q.eq("category", "movies").eq("provider", "cinemeta").eq("providerId", args.provider!.id)).unique();
      if (existing) {
        const row = await ctx.db.get(existing.itemId);
        if (row && movie(row)) { await receipt(ctx, args.intentId, fingerprint, row._id); return { id: row._id, created: false }; }
      }
    }
    const id = await ctx.db.insert("items", { category: "movies", title, titleSortV1: titleSortKeyV1(title), galleryUpdatedAtV1: Date.now(), searchText: title, status: normalized.status, rating: null, ratingSortV1: 0, consumptionCount: 0, revisit: null, note: normalized.note, details: args.year === undefined ? {} : { year: args.year }, detailsRevision: 0, coverRevision: 0, source: args.provider ? { provider: "cinemeta", id: args.provider.id, summary: "", canonicalUrl: `https://www.imdb.com/title/${args.provider.id}/` } : { provider: "manual", id: "", summary: "" }, ...(args.provider ? { sourceKey: `cinemeta:${args.provider.id}`, providerPosterUrl: args.provider.posterUrl, coverMode: "provider" as const } : {}) });
    await event(ctx, id, "item_added", { status: normalized.status });
    if (args.provider) await ctx.db.insert("providerRecords", { category: "movies", provider: "cinemeta", providerId: args.provider.id, itemId: id });
    await receipt(ctx, args.intentId, fingerprint, id);
    return { id, created: true };
  },
});
export const editDetails = mutation({
  args: { id: movieId, intentId: intentText, expectedRevision: v.number(), title: v.string(), year: v.optional(v.union(v.number(), v.null())), details: v.object({ year: v.optional(v.union(v.number(), v.null())), runtime: v.optional(v.union(v.number(), v.null())), director: v.optional(v.union(v.string(), v.null())), plot: v.optional(v.union(v.string(), v.null())), genres: v.optional(v.union(v.array(v.string()), v.null())) }) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const item = await requiredMovie(ctx, args.id);
    const title = args.title.trim(); if (!title || title.length > 500) throw new Error("Title must contain 1–500 characters");
    const details = { ...args.details, ...(args.year === undefined ? {} : { year: args.year }) }; validateDetails(details);
    const fingerprint = JSON.stringify({ action: "editDetails", id: args.id, expectedRevision: args.expectedRevision, title, details });
    if (await priorIntent(ctx, args.intentId, fingerprint, args.id)) return null;
    if ((item.detailsRevision ?? 0) !== args.expectedRevision) throw new Error("Movie details changed; reload before saving");
    const next = { ...(item.details ?? {}), ...details };
    const changed = item.title !== title || Object.entries(details).some(([key, value]) => {
      const current = item.details?.[key as keyof typeof item.details];
      return value === null ? current !== null : JSON.stringify(current) !== JSON.stringify(value);
    });
    if (changed) {
      await ctx.db.patch("items", args.id, { title, titleSortV1: titleSortKeyV1(title), galleryUpdatedAtV1: Date.now(), searchText: title, details: next, detailsRevision: (item.detailsRevision ?? 0) + 1 });
      await event(ctx, args.id, "details_edited", { detailsEdited: true });
    }
    await receipt(ctx, args.intentId, fingerprint, args.id);
    return null;
  },
});
const personalChange = v.union(v.object({ field: v.literal("status"), value: status, expected: status }), v.object({ field: v.literal("rating"), value: v.union(v.number(), v.null()), expected: v.union(v.number(), v.null()) }), v.object({ field: v.literal("note"), value: v.string(), expected: v.string() }), v.object({ field: v.literal("revisit"), value: v.union(v.boolean(), v.null()), expected: v.union(v.boolean(), v.null()) }));
export const updatePersonal = mutation({
  args: { id: movieId, intentId: intentText, change: personalChange }, returns: v.null(),
  handler: async (ctx, { id, intentId, change }) => {
    const item = await requiredMovie(ctx, id);
    const fingerprint = JSON.stringify({ action: "updatePersonal", id, change });
    if (await priorIntent(ctx, intentId, fingerprint, id)) return null;
    const field = change.field;
    const current = field === "status" ? item.status : field === "rating" ? item.rating : field === "note" ? item.note : item.revisit;
    if (current !== change.expected) throw new Error(`Movie ${field} changed; reload before saving`);
    if (field === "rating" && change.value !== null && (!Number.isInteger(change.value) || change.value < 0 || change.value > 10)) throw new Error("Rating must be a whole number from 0 to 10");
    if (field === "note" && change.value.length > 20_000) throw new Error("Personal note is too long");
    if (current !== change.value) {
      await ctx.db.patch("items", id, { [field]: change.value, galleryUpdatedAtV1: Date.now(), ...(field === "rating" ? { ratingSortV1: change.value ?? 0 } : {}) } as Partial<Movie>);
      if (field === "status") await event(ctx, id, "status_changed", { from: String(current), to: String(change.value) });
      else if (field === "rating") await event(ctx, id, change.value === null ? "rating_cleared" : "rating_changed", { rating: change.value });
      else if (field === "revisit") await event(ctx, id, "revisit_changed", { prevRevisit: current, revisit: change.value });
      else await event(ctx, id, !current && change.value ? "note_added" : current && !change.value ? "note_removed" : "note_edited", { contentLength: change.value.length });
    }
    await receipt(ctx, intentId, fingerprint, id);
    return null;
  },
});
export const updateCount = mutation({
  args: { id: movieId, intentId: intentText, change: v.union(v.object({ kind: v.literal("increment") }), v.object({ kind: v.literal("correct"), value: v.union(v.number(), v.null()), expected: v.union(v.number(), v.null()) })) }, returns: v.null(),
  handler: async (ctx, { id, intentId, change }) => {
    const item = await requiredMovie(ctx, id);
    const fingerprint = JSON.stringify({ action: "updateCount", id, change });
    if (await priorIntent(ctx, intentId, fingerprint, id)) return null;
    let next: number;
    if (change.kind === "increment") {
      if (item.consumptionCount === null) throw new Error("Movie count is unknown; an explicit correction is required before incrementing");
      next = item.consumptionCount + 1;
    }
    else {
      if (item.consumptionCount !== change.expected) throw new Error("Movie count changed; reload before correcting");
      if (change.value !== null && (!Number.isSafeInteger(change.value) || change.value < 0)) throw new Error("Count must be a non-negative whole number");
      if (item.consumptionCount === null && change.value === null) throw new Error("An explicit non-null correction is required for an unknown movie count");
      next = change.value ?? -1;
    }
    if (change.kind === "correct" && change.value === null) {
      await ctx.db.patch("items", id, { consumptionCount: null, galleryUpdatedAtV1: Date.now() });
      await event(ctx, id, "completion_count_corrected");
      await receipt(ctx, intentId, fingerprint, id);
      return null;
    }
    if (!Number.isSafeInteger(next) || next < 0 || next > 10_000_000) throw new Error("Movie count is out of range");
    await ctx.db.patch("items", id, { consumptionCount: next, galleryUpdatedAtV1: Date.now() });
    await event(ctx, id, change.kind === "increment" ? "completion_logged" : "completion_count_corrected");
    await receipt(ctx, intentId, fingerprint, id);
    return null;
  },
});
export const activityFor = query({
  args: { id: movieId, paginationOpts: paginationOptsValidator },
  handler: async (ctx, { id, paginationOpts }) => {
    const item = await getMovie(ctx, id);
    if (!item) return { page: [], isDone: true, continueCursor: "" };
    if (!Number.isSafeInteger(paginationOpts.numItems) || paginationOpts.numItems < 1 || paginationOpts.numItems > 100) throw new Error("History page size must be 1–100");
    const page = await ctx.db.query("activity").withIndex("by_item_recorded", q => q.eq("itemId", id)).order("desc").paginate(paginationOpts);
    return { ...page, page: page.page.map(row => ({ ...row, _creationTime: row.recordedAt ?? row._creationTime })) };
  },
});
export const remove = mutation({
  args: { id: movieId, intentId: intentText }, returns: v.null(),
  handler: async (ctx, { id, intentId }) => {
    const fingerprint = JSON.stringify({ action: "remove", id });
    validIntent(intentId);
    const prior = await ctx.db.query("itemIntents").withIndex("by_intent", q => q.eq("intentId", intentId)).unique();
    if (prior) {
      if (prior.category !== "movies" || prior.fingerprint !== fingerprint || prior.itemId !== id) throw new Error("Intent ID was already used for a different submission");
      if (prior.deleted) return null;
      if (!(await ctx.db.get(id))) throw new Error("This submission was deleted and cannot be replayed");
      return null;
    }
    const item = await getMovie(ctx, id);
    if (!item) return null;
    const providers = await ctx.db.query("providerRecords").withIndex("by_item", q => q.eq("itemId", id)).take(10);
    for (const row of providers) await ctx.db.delete(row._id);
    const covers = await ctx.db.query("coverReferences").withIndex("by_item", q => q.eq("itemId", id)).take(10);
    for (const ref of covers) await ctx.db.delete(ref._id);
    await ctx.db.delete("items", id);
    for (const ref of covers) {
      if (!(await ctx.db.query("coverReferences").withIndex("by_storage", q => q.eq("storageId", ref.storageId)).first()) && !(await isDemoBaselineAssetPinned(ctx, ref.storageId)) && await ctx.db.system.get(ref.storageId)) await ctx.storage.delete(ref.storageId);
    }
    for (const coverId of [item.customCover?.detailId, item.customCover?.galleryId]) if (coverId && !(await ctx.db.query("coverReferences").withIndex("by_storage", q => q.eq("storageId", coverId)).first()) && !(await isDemoBaselineAssetPinned(ctx, coverId)) && await ctx.db.system.get(coverId)) await ctx.storage.delete(coverId);
    await ctx.db.insert("itemIntents", { intentId, fingerprint, category: "movies", itemId: id, deleted: true });
    await ctx.scheduler.runAfter(0, internal.movies.cleanupDeleted, { id });
    return null;
  },
});
export const cleanupDeleted = internalMutation({
  args: { id: movieId }, returns: v.null(),
  handler: async (ctx, { id }) => {
    await requireLocalLibrary(ctx);
    if (await ctx.db.get(id)) return null;
    const rows = await ctx.db.query("activity").withIndex("by_item_recorded", q => q.eq("itemId", id)).take(50);
    for (const row of rows) await ctx.db.delete(row._id);
    if (rows.length === 50) await ctx.scheduler.runAfter(0, internal.movies.cleanupDeleted, { id });
    return null;
  },
});
export const enrichmentTarget = internalQuery({
  args: { id: movieId }, returns: v.union(v.object({ providerId: v.string(), revision: v.number() }), v.null()),
  handler: async (ctx, { id }) => { await requireLocalLibrary(ctx); const item = await ctx.db.get(id); return item && movie(item) && item.source?.provider === "cinemeta" ? { providerId: item.source.id, revision: item.detailsRevision ?? 0 } : null; },
});
export const applyEnrichment = internalMutation({
  args: { id: movieId, providerId: v.string(), revision: v.number(), details: detailsValidator, posterUrl: v.optional(v.string()) },
  returns: v.object({ applied: v.boolean(), stale: v.boolean() }),
  handler: async (ctx, args) => {
    await requireLocalLibrary(ctx);
    const item = await ctx.db.get(args.id);
    if (!item || !movie(item) || item.source?.provider !== "cinemeta" || item.source.id !== args.providerId || (item.detailsRevision ?? 0) !== args.revision) return { applied: false, stale: true };
    validateDetails(args.details);
    if (args.posterUrl && !validHttpsUrl(args.posterUrl)) throw new Error("Poster URL must use HTTPS");
    const next = { ...(item.details ?? {}) };
    for (const [key, value] of Object.entries(args.details)) if (value !== undefined && next[key as keyof typeof next] === undefined) (next as Record<string, unknown>)[key] = value;
    const patch: Partial<Movie> = {};
    if (JSON.stringify(next) !== JSON.stringify(item.details ?? {})) { patch.details = next; patch.detailsRevision = (item.detailsRevision ?? 0) + 1; }
    if (args.posterUrl && item.coverMode !== "custom" && item.coverMode !== "removed" && !item.providerPosterUrl) patch.providerPosterUrl = args.posterUrl;
    if (Object.keys(patch).length) await ctx.db.patch("items", args.id, patch);
    return { applied: true, stale: false };
  },
});
export const setArtwork = mutation({
  args: { id: movieId, intentId: intentText, expectedRevision: v.number(), choice: v.union(v.object({ kind: v.literal("remote"), url: v.string() }), v.object({ kind: v.literal("provider") }), v.object({ kind: v.literal("removed") })) }, returns: v.null(),
  handler: async (ctx, args) => {
    const item = await requiredMovie(ctx, args.id);
    const fingerprint = JSON.stringify({ action: "setArtwork", id: args.id, expectedRevision: args.expectedRevision, choice: args.choice });
    if (await priorIntent(ctx, args.intentId, fingerprint, args.id)) return null;
    if ((item.coverRevision ?? 0) !== args.expectedRevision) throw new Error("Artwork changed; reload before saving");
    if (args.choice.kind === "remote" && !validHttpsUrl(args.choice.url)) throw new Error("Artwork URL must use HTTPS");
    const old = item.customCover;
    const patch: Partial<Movie> = { coverRevision: args.expectedRevision + 1, customCoverJob: undefined, galleryUpdatedAtV1: Date.now() };
    if (args.choice.kind === "remote") { patch.remoteCoverUrl = args.choice.url; patch.coverMode = "provider"; patch.customCover = undefined; }
    if (args.choice.kind === "provider") { patch.coverMode = "provider"; patch.remoteCoverUrl = undefined; patch.customCover = undefined; }
    if (args.choice.kind === "removed") { patch.coverMode = "removed"; patch.customCover = undefined; }
    await ctx.db.patch("items", args.id, patch);
    await releaseCustomCover(ctx, args.id, old);
    await receipt(ctx, args.intentId, fingerprint, args.id);
    return null;
  },
});
export const beginCustomCover = internalMutation({
  args: { id: movieId, intentId: intentText, expectedRevision: v.number(), fingerprint: v.string() }, returns: v.union(v.object({ revision: v.number(), replay: v.boolean() }), v.null()),
  handler: async (ctx, args) => {
    const item = await requiredMovie(ctx, args.id);
    validIntent(args.intentId);
    const prior = await ctx.db.query("itemIntents").withIndex("by_intent", q => q.eq("intentId", args.intentId)).unique();
    if (prior && (prior.category !== "movies" || prior.fingerprint !== args.fingerprint || prior.itemId !== args.id || prior.deleted)) throw new Error("Intent ID was already used for a different submission");
    if (prior) return { revision: item.coverRevision ?? 0, replay: true };
    const activeJob = item.customCoverJob;
    if (activeJob?.intentId === args.intentId && activeJob.fingerprint === args.fingerprint && activeJob.revision === item.coverRevision) return { revision: activeJob.revision, replay: false };
    if (activeJob?.intentId === args.intentId) throw new Error("Artwork changed; this custom intent no longer owns the pending revision");
    if ((item.coverRevision ?? 0) !== args.expectedRevision) throw new Error("Artwork changed; reload before saving");
    const revision = (item.coverRevision ?? 0) + 1;
    await ctx.db.patch("items", args.id, { coverRevision: revision, customCoverJob: { revision, startedAt: Date.now(), intentId: args.intentId, fingerprint: args.fingerprint } });
    return { revision, replay: false };
  },
});
export const finishCustomCover = internalMutation({
  args: { id: movieId, intentId: intentText, revision: v.number(), detailId: v.id("_storage"), galleryId: v.id("_storage") }, returns: v.boolean(),
  handler: async (ctx, args) => {
    const item = await getMovie(ctx, args.id);
    if (!item || item.coverRevision !== args.revision || item.customCoverJob?.revision !== args.revision || item.customCoverJob.intentId !== args.intentId) return false;
    const prior = await ctx.db.query("itemIntents").withIndex("by_intent", q => q.eq("intentId", args.intentId)).unique();
    if (prior) {
      if (prior.category !== "movies" || prior.itemId !== args.id || prior.fingerprint !== item.customCoverJob.fingerprint || prior.deleted) throw new Error("Intent ID was already used for a different submission");
      return true;
    }
    if (args.detailId === args.galleryId) throw new Error("Cover renditions must be separate assets");
    for (const storageId of [args.detailId, args.galleryId]) {
      const file = await ctx.db.system.get(storageId);
      if (!file || file.contentType !== "image/jpeg" || file.size <= 0 || file.size > 700 * 1024) throw new Error("Processed cover failed storage validation");
      if (await ctx.db.query("coverReferences").withIndex("by_storage", q => q.eq("storageId", storageId)).first()) throw new Error("Processed cover assets must be new and unshared");
    }
    const old = item.customCover;
    await ctx.db.patch("items", args.id, { customCover: { detailId: args.detailId, galleryId: args.galleryId }, coverMode: "custom", customCoverJob: undefined, galleryUpdatedAtV1: Date.now() });
    await ctx.db.insert("coverReferences", { itemId: args.id, storageId: args.detailId });
    await ctx.db.insert("coverReferences", { itemId: args.id, storageId: args.galleryId });
    await receipt(ctx, args.intentId, item.customCoverJob.fingerprint, args.id);
    if (old) await releaseCustomCover(ctx, args.id, old);
    return true;
  },
});
export const failCustomCover = internalMutation({
  args: { id: movieId, revision: v.number() }, returns: v.null(),
  handler: async () => null,
});

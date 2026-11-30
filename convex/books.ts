import { titleSortKeyV1 } from "./titleSort";
import { galleryPage, gallerySort, galleryStatus } from "./galleryQuery";
import { v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { query, action, internalMutation as baseInternalMutation } from "./_generated/server";
import { internalMutation, mutation } from "./activityOverviewWrites";
import { internal } from "./_generated/api";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { activateIfQueued } from "./startedProgress";
import { searchOpenLibrary } from "./openLibrary";
import { mayRetryProviderCover } from "./providerCover";
import { isCurrentCoverJob, isOldBooksCoverCandidate, recoverCoverState } from "./coverLifecycle";
import { safeUrl } from "./coverUrl";
import { requireLocalAction, requireLocalLibrary } from "./policy";
import { isDemoBaselineAssetPinned } from "./demoRestoreAssets";

const sourceValidator = v.object({
  provider: v.string(),
  id: v.string(),
  summary: v.string(),
  canonicalUrl: v.optional(v.string()),
  coverId: v.optional(v.string()),
});
const statusValidator = v.union(v.literal("watchlist"), v.literal("in_progress"), v.literal("completed"), v.literal("dropped"), v.literal("paused"));
const optionalText = v.optional(v.union(v.string(), v.null()));
const bookFields = v.object({
  _id: v.id("items"),
  _creationTime: v.number(),
  category: v.literal("books"),
  title: v.string(),
  author: v.string(),
  publishedYear: v.union(v.number(), v.null()),
  publisher: v.union(v.string(), v.null()),
  totalPages: v.optional(v.number()),
  isbn: v.union(v.string(), v.null()),
  edition: v.union(v.string(), v.null()),
  language: v.union(v.string(), v.null()),
  description: v.union(v.string(), v.null()),
  genres: v.union(v.array(v.string()), v.null()),
  status: statusValidator,
  rating: v.union(v.number(), v.null()),
  consumptionCount: v.union(v.number(), v.null()),
  revisit: v.union(v.boolean(), v.null()),
  page: v.optional(v.number()),
  note: v.string(),
  detailsRevision: v.optional(v.number()),
  searchText: v.optional(v.string()),
  sourceKey: v.optional(v.string()),
  source: sourceValidator,
  coverStorageId: v.optional(v.id("_storage")),
  coverMode: v.union(v.literal("provider"), v.literal("custom"), v.literal("removed"), v.null()),
  coverState: v.union(v.literal("none"), v.literal("loading"), v.literal("failed"), v.literal("absent"), v.literal("ready"), v.literal("custom_loading"), v.literal("custom_failed")),
  coverUrl: v.union(v.string(), v.null()),
  coverThumbUrl: v.union(v.string(), v.null()),
  providerCoverAvailable: v.boolean(),
  providerRetryAvailable: v.boolean(),
});
const COVER_JOB_LEASE_MS = 5 * 60_000;
const ORPHAN_MIN_AGE_MS = 60 * 60_000;
const STORAGE_SCAN_PAGE = 100;
type BookDoc = Extract<Doc<"items">, { category: "books" }>;

async function findRetry(ctx: QueryCtx | MutationCtx, retryKey: string) {
  return await ctx.db.query("itemIntents").withIndex("by_intent", q => q.eq("intentId", retryKey)).unique();
}

async function getOptionalBook(ctx: QueryCtx | MutationCtx, id: import("./_generated/dataModel").Id<"items">) {
  await requireLocalLibrary(ctx);
  const book = await ctx.db.get(id);
  return book?.category === "books" ? book : null;
}

// The picked provider's cover is a plain URL the browser loads (no download or re-encode), like the other categories.
function providerCoverFields(coverId: string | undefined) {
  if (!coverId || !/^\d{1,12}$/.test(coverId)) return { coverMode: "provider" as const, coverState: "absent" as const, providerCoverRetries: 0 };
  return { coverMode: "provider" as const, coverState: "ready" as const, providerCoverRetries: 0, remoteCoverUrl: `https://covers.openlibrary.org/b/id/${coverId}-L.jpg` };
}

async function getBook(ctx: QueryCtx | MutationCtx, id: import("./_generated/dataModel").Id<"items">) {
  const book = await getOptionalBook(ctx, id);
  if (!book) throw new Error("Book no longer exists");
  return book;
}

async function coverUrls(ctx: QueryCtx, book: BookDoc) {
  if (book.coverMode === "removed") return { coverUrl: null, coverThumbUrl: null };
  if (book.coverMode === "custom" && book.customCover) return {
    coverUrl: await ctx.storage.getUrl(book.customCover.detailId),
    coverThumbUrl: await ctx.storage.getUrl(book.customCover.galleryId),
  };
  if (book.coverMode === "provider" && book.remoteCoverUrl) return { coverUrl: book.remoteCoverUrl, coverThumbUrl: book.remoteCoverUrl };
  if (book.coverMode === "provider" && book.providerCover) return {
    coverUrl: await ctx.storage.getUrl(book.providerCover.detailId),
    coverThumbUrl: await ctx.storage.getUrl(book.providerCover.galleryId),
  };
  const legacy = book.coverStorageId ? await ctx.storage.getUrl(book.coverStorageId) : null;
  return { coverUrl: legacy, coverThumbUrl: legacy };
}

function publicBook(book: BookDoc) {
  const { titleSortV1: _titleSort, ratingSortV1: _ratingSort, galleryUpdatedAtV1: _updatedAt, coverRevision: _revision, coverPreviousState: _previousState, coverJob: _job, providerCoverRetries: _retries, customCover: _custom, providerCover: _provider, remoteCoverUrl: _remote, originalCreationTime, _creationTime, ...fields } = book;
  return { ...fields, _creationTime: originalCreationTime ?? _creationTime };
}

function providerRetryAvailable(book: BookDoc) {
  return book.coverMode === "provider" && mayRetryProviderCover(book.coverState, book.providerCoverRetries ?? 0) &&
    book.source?.provider === "openlibrary" && Boolean(book.source.coverId);
}

type BookEventKind = "created" | "read_logged" | "progressed" | "details_edited" | "status_changed" | "rated" | "rating_cleared" | "revisit_toggled" | "note_added" | "note_edited" | "note_deleted" | "count_corrected";
type EventPayload = Record<string, string | number | boolean | null>;
async function appendEvent(ctx: MutationCtx, bookId: import("./_generated/dataModel").Id<"items">, kind: BookEventKind, detail: string, payload: EventPayload = {}) {
  const meaning = ({ created: "item_added", read_logged: "read_logged", progressed: "reading_position_changed", details_edited: "details_edited", status_changed: "status_changed", rated: "rating_changed", rating_cleared: "rating_cleared", revisit_toggled: "revisit_changed", note_added: "note_added", note_edited: "note_edited", note_deleted: "note_removed", count_corrected: "read_count_corrected" } as const)[kind];
  void detail;
  await ctx.db.insert("activity", { itemId: bookId, category: "books", meaning, payload, occurredAt: null });
}

type CoverStorageId = import("./_generated/dataModel").Id<"_storage">;
async function deleteCoverIfUnreferenced(ctx: MutationCtx, storageId: CoverStorageId | undefined) {
  if (!storageId) return;
  const reference = await ctx.db.query("coverReferences").withIndex("by_storage", q => q.eq("storageId", storageId)).first();
  if (!reference && !(await isDemoBaselineAssetPinned(ctx, storageId)) && await ctx.db.system.get(storageId)) await ctx.storage.delete(storageId);
}

function bookCoverIds(book: BookDoc) {
  return [...new Set([book.coverStorageId, book.customCover?.detailId, book.customCover?.galleryId, book.providerCover?.detailId, book.providerCover?.galleryId].filter((id): id is CoverStorageId => Boolean(id)))];
}

async function syncCoverReferences(ctx: MutationCtx, id: import("./_generated/dataModel").Id<"items">) {
  const item = await ctx.db.get(id);
  const wanted = new Set(item?.category === "books" ? bookCoverIds(item) : []);
  const existing = await ctx.db.query("coverReferences").withIndex("by_item", q => q.eq("itemId", id)).take(10);
  for (const ref of existing) {
    if (!wanted.has(ref.storageId)) { await ctx.db.delete(ref._id); await deleteCoverIfUnreferenced(ctx, ref.storageId); }
    else wanted.delete(ref.storageId);
  }
  for (const storageId of wanted) await ctx.db.insert("coverReferences", { itemId: id, storageId });
}

function recoveredCoverState(book: BookDoc) {
  return recoverCoverState({ mode: book.coverMode, state: book.coverState ?? book.coverPreviousState, job: book.coverJob,
    hasCustom: Boolean(book.customCover), hasLegacy: Boolean(book.coverStorageId), hasProvider: Boolean(book.providerCover) });
}

async function expireCoverJobIfStale(ctx: MutationCtx, id: import("./_generated/dataModel").Id<"items">, revision: number) {
  const book = await getOptionalBook(ctx, id);
  if (!book?.coverJob || book.coverJob.revision !== revision || book.coverJob.expiresAt > Date.now()) return false;
  const state = recoveredCoverState(book);
  if (book.coverJob.intentId) {
    const intent = await ctx.db.query("bookCoverIntents").withIndex("by_intent", q => q.eq("intentId", book.coverJob!.intentId!)).unique();
    if (intent?.state === "running" && intent.revision === revision) await ctx.db.patch("bookCoverIntents", intent._id, { state: "failed", revision: revision + 1 });
  }
  await ctx.db.patch("items", id, { coverJob: undefined, coverRevision: revision + 1, coverState: state, coverPreviousState: undefined });
  return true;
}

async function scheduleCoverExpiry(ctx: MutationCtx, id: import("./_generated/dataModel").Id<"items">, revision: number) {
  await ctx.scheduler.runAt(Date.now() + COVER_JOB_LEASE_MS, internal.books.expireCoverJob, { id, revision });
}

// Trusted orphan finalizer for stored-but-unaccepted provider bytes. It is
// intentionally available during restore; references and baseline pins are
// still checked transactionally before deleting any object.
export const cleanupCoverAssets = baseInternalMutation({
  args: { ids: v.array(v.id("_storage")) }, returns: v.null(),
  handler: async (ctx, { ids }) => {
    await requireLocalLibrary(ctx);
    for (const storageId of new Set(ids)) await deleteCoverIfUnreferenced(ctx, storageId);
    return null;
  },
});

export const expireCoverJob = internalMutation({
  args: { id: v.id("items"), revision: v.number() }, returns: v.null(),
  handler: async (ctx, { id, revision }) => { await expireCoverJobIfStale(ctx, id, revision); return null; },
});

export const reconcileCoverStorage = internalMutation({
  args: { cursor: v.union(v.string(), v.null()) },
  returns: v.object({ scanned: v.number(), deleted: v.number(), isDone: v.boolean() }),
  handler: async (ctx, { cursor }) => {
    await requireLocalLibrary(ctx);
    const page = await ctx.db.system.query("_storage").paginate({ numItems: STORAGE_SCAN_PAGE, cursor });
    let deleted = 0;
    for (const file of page.page) {
      if (!isOldBooksCoverCandidate(file, Date.now(), ORPHAN_MIN_AGE_MS)) continue;
      const id = file._id as CoverStorageId;
      const referenced = await ctx.db.query("coverReferences").withIndex("by_storage", q => q.eq("storageId", id)).first();
      if (!referenced && !(await isDemoBaselineAssetPinned(ctx, id))) { await ctx.storage.delete(id); deleted++; }
    }
    if (!page.isDone) await ctx.scheduler.runAfter(0, internal.books.reconcileCoverStorage, { cursor: page.continueCursor });
    return { scanned: page.page.length, deleted, isDone: page.isDone };
  },
});

async function deleteBookCovers(ctx: MutationCtx, book: BookDoc) {
  for (const ref of await ctx.db.query("coverReferences").withIndex("by_item", q => q.eq("itemId", book._id)).take(10)) await ctx.db.delete(ref._id);
  for (const id of bookCoverIds(book)) await deleteCoverIfUnreferenced(ctx, id);
}

async function createBook(ctx: MutationCtx, args: {
  title: string;
  author: string;
  totalPages?: number;
  publishedYear?: number;
  description?: string;
  status?: 'watchlist' | 'in_progress' | 'completed' | 'paused' | 'dropped';
  note?: string;
  retryKey: string;
  source: { provider: string; id: string; summary: string; canonicalUrl?: string; coverId?: string };
}, failAfterInsert = false) {
  if (!args.title.trim() || args.title.length > 500 || !args.retryKey || args.retryKey.length > 200) {
    throw new Error("Invalid book title or retry key");
  }
  if (args.totalPages !== undefined && (!Number.isSafeInteger(args.totalPages) || args.totalPages <= 0 || args.totalPages > 10_000_000)) {
    throw new Error("Total pages must be a positive whole number");
  }
  if (args.publishedYear !== undefined && (!Number.isInteger(args.publishedYear) || args.publishedYear < 1 || args.publishedYear > 9999)) {
    throw new Error("Publication year must be a whole year between 1 and 9999");
  }
  if (args.author.length > 500 || (args.description?.length ?? 0) > 10_000 || (args.note?.length ?? 0) > 20_000 ||
    args.source.provider.length > 80 || args.source.id.length > 500 || args.source.summary.length > 10_000 ||
    (args.source.canonicalUrl !== undefined && (args.source.canonicalUrl.length > 2_000 || !args.source.canonicalUrl.startsWith("https://openlibrary.org/works/")))) {
    throw new Error("Book reference metadata is invalid or too long");
  }
  if ((args.source.provider === "manual" && (args.source.id || args.source.canonicalUrl || args.source.coverId)) ||
    (args.source.provider === "openlibrary" && (!/^\/works\/OL\d+W$/.test(args.source.id) || (args.source.canonicalUrl !== undefined && args.source.canonicalUrl !== `https://openlibrary.org${args.source.id}`))) ||
    (args.source.provider !== "manual" && args.source.provider !== "openlibrary") || args.retryKey === "demo-moon-sail-v1") throw new Error("Invalid book source identity");
  const fingerprint = JSON.stringify({ category: "books", title: args.title.trim(), author: args.author.trim(), totalPages: args.totalPages ?? null, publishedYear: args.publishedYear ?? null, description: args.description ?? null, source: args.source, ...(args.status && args.status !== 'watchlist' ? { status: args.status } : {}), ...(args.note ? { note: args.note } : {}) });
  const existing = await findRetry(ctx, args.retryKey);
  if (existing) {
    if (existing.category !== "books" || existing.fingerprint !== fingerprint) throw new Error("Intent ID was already used for a different submission");
    if (existing.deleted || !existing.itemId) throw new Error("This submission was deleted and cannot be replayed");
    if (!(await ctx.db.get(existing.itemId))) throw new Error("This submission was deleted and cannot be replayed");
    return { id: existing.itemId, created: false };
  }
  const sourceKey = args.source.id ? `${args.source.provider}:${args.source.id}` : undefined;
  if (args.source.id) {
    const selected = await ctx.db.query("providerRecords").withIndex("by_exact_record", q => q.eq("category", "books").eq("provider", args.source.provider).eq("providerId", args.source.id)).unique();
    if (selected) {
      await ctx.db.insert("itemIntents", { intentId: args.retryKey, fingerprint, category: "books", itemId: selected.itemId, deleted: false });
      return { id: selected.itemId, created: false };
    }
  }
  const bookId = await ctx.db.insert("items", {
    category: "books",
    ...(sourceKey ? { sourceKey } : {}),
    title: args.title.trim(),
    titleSortV1: titleSortKeyV1(args.title.trim()),
    galleryUpdatedAtV1: Date.now(), ratingSortV1: 0,
    searchText: `${args.title.trim()} ${args.author.trim()}`,
    detailsRevision: 0,
    author: args.author.trim(),
    publishedYear: args.publishedYear,
    totalPages: args.totalPages,
    description: args.description,
    status: args.status ?? "watchlist",
    rating: null,
    consumptionCount: null,
    revisit: null,
    note: args.note ?? "",
    source: args.source,
    ...(args.source.provider === "openlibrary" ? providerCoverFields(args.source.coverId) : {}),
  });
  if (failAfterInsert) throw new Error("Injected test failure after book insert");
  await appendEvent(ctx, bookId, "created", "Book added", { status: args.status ?? "watchlist" });
  if (sourceKey) await ctx.db.insert("providerRecords", { category: "books", provider: args.source.provider, providerId: args.source.id, itemId: bookId });
  await ctx.db.insert("itemIntents", { intentId: args.retryKey, fingerprint, category: "books", itemId: bookId, deleted: false });
  return { id: bookId, created: true };
}

export const list = query({
  args: { paginationOpts: paginationOptsValidator, status: galleryStatus, sort: gallerySort },
  handler: async (ctx, { paginationOpts, status, sort }) => {
    await requireLocalLibrary(ctx);
    if (!Number.isSafeInteger(paginationOpts.numItems) || paginationOpts.numItems < 1 || paginationOpts.numItems > 100) throw new Error("Gallery page size must be 1–100");
    const page = await galleryPage(ctx, "books", paginationOpts, status, sort);
    return { ...page, page: await Promise.all(page.page.filter(book => book.category === "books").map(async book => ({
    ...publicBook(book),
    author: book.author ?? "",
    publishedYear: book.publishedYear ?? null,
    publisher: book.publisher ?? null,
    isbn: book.isbn ?? null,
    edition: book.edition ?? null,
    language: book.language ?? null,
    description: book.description ?? null,
    genres: book.genres ?? null,
    rating: book.rating ?? null,
    consumptionCount: book.consumptionCount ?? null,
    revisit: book.revisit ?? null,
    status: book.status ?? "watchlist",
    source: book.source ?? { provider: "manual", id: "", summary: "" },
    coverMode: book.coverMode ?? (book.coverStorageId ? "custom" : null),
    coverState: book.coverState ?? (book.coverStorageId ? "ready" : book.source?.coverId ? "none" : "none"),
    ...await coverUrls(ctx, book),
    providerCoverAvailable: Boolean(book.providerCover),
    providerRetryAvailable: providerRetryAvailable(book),
    }))) };
  },
});

export const get = query({
  args: { id: v.id("items") },
  returns: v.union(bookFields, v.null()),
  handler: async (ctx, { id }) => {
    await requireLocalLibrary(ctx);
    const row = await ctx.db.get(id);
    const book = row?.category === "books" ? row : null;
    return book?.category === "books" ? {
      ...publicBook(book),
      category: "books" as const,
      author: book.author ?? "",
      publishedYear: book.publishedYear ?? null,
      publisher: book.publisher ?? null,
      isbn: book.isbn ?? null,
      edition: book.edition ?? null,
      language: book.language ?? null,
      description: book.description ?? null,
      genres: book.genres ?? null,
      rating: book.rating ?? null,
      consumptionCount: book.consumptionCount ?? null,
      revisit: book.revisit ?? null,
      status: book.status ?? "watchlist",
      source: book.source ?? { provider: "manual", id: "", summary: "" },
      coverMode: book.coverMode ?? (book.coverStorageId ? "custom" : null),
      coverState: book.coverState ?? (book.coverStorageId ? "ready" : "none"),
      ...await coverUrls(ctx, book),
      providerCoverAvailable: Boolean(book.providerCover),
      providerRetryAvailable: providerRetryAvailable(book),
    } : null;
  },
});

export const create = mutation({
  args: {
    title: v.string(),
    expectedGeneration: v.optional(v.number()),
    author: v.string(),
    totalPages: v.optional(v.number()),
    publishedYear: v.optional(v.number()),
    description: v.optional(v.string()),
    status: v.optional(statusValidator),
    note: v.optional(v.string()),
    retryKey: v.string(),
    source: sourceValidator,
  },
  returns: v.object({ id: v.id("items"), created: v.boolean() }),
  handler: async (ctx, args) => { await requireLocalLibrary(ctx); return await createBook(ctx, args); },
});

// Progress and item details are separate writes so a stale details draft can
// never overwrite a page position saved through the inline progress control.
export const savePage = mutation({
  args: { id: v.id("items"), page: v.number(), expectedPage: v.union(v.number(), v.null()) },
  returns: v.null(),
  handler: async (ctx, { id, page, expectedPage }) => {
    const book = await getBook(ctx, id);
    if ((book.page ?? null) !== expectedPage) throw new Error("Reading position changed; reload before saving");
    if (!book) throw new Error("Book no longer exists");
    if (!Number.isSafeInteger(page) || page < 0 || page > 10_000_000) {
      throw new Error("Page must be a non-negative whole number");
    }
    if (book.totalPages !== undefined && page > book.totalPages) {
      throw new Error("Page cannot exceed total pages");
    }
    if (book.page === page) return null;
    await ctx.db.patch("items", id, { page });
  await appendEvent(ctx, id, "progressed", "Reading position updated", { currentPage: page, totalPages: book.totalPages ?? null });
    if (page > 0) await activateIfQueued(ctx, book, "books");
    return null;
  },
});

export const saveDetails = mutation({
  args: {
    id: v.id("items"),
    title: v.optional(v.string()),
    author: optionalText,
    publishedYear: v.optional(v.union(v.number(), v.null())),
    publisher: optionalText,
    totalPages: v.optional(v.union(v.number(), v.null())),
    isbn: optionalText,
    edition: optionalText,
    language: optionalText,
    description: optionalText,
    genres: v.optional(v.array(v.string())),
    expectedRevision: v.number(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const book = await getBook(ctx, args.id);
    if ((book.detailsRevision ?? 0) !== args.expectedRevision) throw new Error("Book details changed; reload before saving");
    if (!book) throw new Error("Book no longer exists");
    const totalPages = args.totalPages === undefined ? book.totalPages : args.totalPages ?? undefined;
    if (args.title !== undefined && (!args.title.trim() || args.title.length > 500)) throw new Error("Title must contain 1–500 characters");
    if (args.publishedYear != null && (!Number.isSafeInteger(args.publishedYear) || args.publishedYear < 1 || args.publishedYear > 9999)) throw new Error("Invalid publication year");
    for (const field of [args.author, args.publisher, args.isbn, args.edition, args.language]) if (field != null && field.length > 500) throw new Error("Book detail is too long");
    if (args.description != null && args.description.length > 10_000) throw new Error("Book description is too long");
    if (args.genres && (args.genres.length > 50 || args.genres.some(genre => genre.length > 100))) throw new Error("Too many or overly long genres");
    if (args.totalPages !== undefined && args.totalPages !== null &&
      (!Number.isSafeInteger(args.totalPages) || args.totalPages <= 0 || args.totalPages > 10_000_000)) {
      throw new Error("Total pages must be a positive whole number");
    }
    if (book.page !== undefined && totalPages !== undefined && book.page > totalPages) {
      throw new Error("Total pages cannot be less than the saved page");
    }
    const currentFields = book as unknown as Record<string, unknown>;
    const changed = Object.entries(args).some(([key, value]) => key !== "id" && key !== "expectedRevision" && value !== undefined &&
      JSON.stringify(currentFields[key] ?? null) !== JSON.stringify(value));
    if (!changed) return null;
    await ctx.db.patch("items", args.id, {
      detailsRevision: (book.detailsRevision ?? 0) + 1, galleryUpdatedAtV1: Date.now(),
      ...(args.title === undefined && args.author === undefined ? {} : { searchText: `${(args.title ?? book.title).trim()} ${(args.author ?? book.author ?? "").trim()}` }),
      ...(args.title === undefined ? {} : { title: args.title.trim(), titleSortV1: titleSortKeyV1(args.title.trim()) }),
      ...(args.author === undefined ? {} : { author: args.author ?? undefined }),
      ...(args.publishedYear === undefined ? {} : { publishedYear: args.publishedYear ?? undefined }),
      ...(args.publisher === undefined ? {} : { publisher: args.publisher ?? undefined }),
      ...(args.totalPages === undefined ? {} : { totalPages }),
      ...(args.isbn === undefined ? {} : { isbn: args.isbn ?? undefined }),
      ...(args.edition === undefined ? {} : { edition: args.edition ?? undefined }),
      ...(args.language === undefined ? {} : { language: args.language ?? undefined }),
      ...(args.description === undefined ? {} : { description: args.description ?? undefined }),
      ...(args.genres === undefined ? {} : { genres: args.genres }),
    });
    if (changed) await appendEvent(ctx, args.id, "details_edited", "Book details updated", { detailsEdited: true });
    return null;
  },
});

export const saveStatus = mutation({
  args: { id: v.id("items"), status: statusValidator }, returns: v.null(),
  handler: async (ctx, { id, status }) => {
    const book = await getBook(ctx, id);
    if (!book) throw new Error("Book no longer exists");
    if (book.status === status) return null;
    await ctx.db.patch("items", id, { status, galleryUpdatedAtV1: Date.now() });
    await appendEvent(ctx, id, "status_changed", "Status changed", { from: book.status, to: status });
    return null;
  },
});

export const saveRating = mutation({
  args: { id: v.id("items"), rating: v.union(v.number(), v.null()) }, returns: v.null(),
  handler: async (ctx, { id, rating }) => {
    const book = await getBook(ctx, id);
    if (!book) throw new Error("Book no longer exists");
    if (rating !== null && (!Number.isFinite(rating) || rating < 0 || rating > 10 || rating * 2 !== Math.round(rating * 2))) throw new Error("Rating must be 0–10 in half steps");
    if ((book.rating ?? null) === rating) return null;
    await ctx.db.patch("items", id, { rating, ratingSortV1: rating ?? 0, galleryUpdatedAtV1: Date.now() });
    await appendEvent(ctx, id, rating === null ? "rating_cleared" : "rated", rating === null ? "Rating cleared" : "Rating updated", { rating });
    return null;
  },
});

export const saveRevisit = mutation({
  args: { id: v.id("items"), revisit: v.union(v.boolean(), v.null()) }, returns: v.null(),
  handler: async (ctx, { id, revisit }) => {
    const book = await getBook(ctx, id);
    if (!book) throw new Error("Book no longer exists");
    if ((book.revisit ?? null) === revisit) return null;
    await ctx.db.patch("items", id, { revisit, galleryUpdatedAtV1: Date.now() });
    await appendEvent(ctx, id, "revisit_toggled", "Reread preference updated", { prevRevisit: book.revisit ?? null, revisit });
    return null;
  },
});

export const saveNote = mutation({
  args: { id: v.id("items"), note: v.string(), expectedNote: v.string() }, returns: v.null(),
  handler: async (ctx, { id, note, expectedNote }) => {
    const book = await getBook(ctx, id);
    if (book.note !== expectedNote) throw new Error("Personal note changed; reload before saving");
    if (note.length > 20_000) throw new Error("Personal note is too long");
    if (!book) throw new Error("Book no longer exists");
    if (book.note === note) return null;
    await ctx.db.patch("items", id, { note, galleryUpdatedAtV1: Date.now() });
    const kind: BookEventKind = !book.note && note ? "note_added" : book.note && !note ? "note_deleted" : "note_edited";
    await appendEvent(ctx, id, kind, kind === "note_added" ? "Personal note added" : kind === "note_deleted" ? "Personal note removed" : "Personal note edited", { contentLength: note.length });
    return null;
  },
});

export const saveCount = mutation({
  args: { id: v.id("items"), consumptionCount: v.union(v.number(), v.null()), expectedCount: v.union(v.number(), v.null()) }, returns: v.null(),
  handler: async (ctx, { id, consumptionCount, expectedCount }) => {
    const book = await getBook(ctx, id);
    if ((book.consumptionCount ?? null) !== expectedCount) throw new Error("Read count changed; reload before saving");
    if (!book) throw new Error("Book no longer exists");
    if (consumptionCount !== null && (!Number.isSafeInteger(consumptionCount) || consumptionCount < 0)) throw new Error("Read count must be a non-negative whole number");
    if ((book.consumptionCount ?? null) === consumptionCount) return null;
    await ctx.db.patch("items", id, { consumptionCount, galleryUpdatedAtV1: Date.now() });
    await appendEvent(ctx, id, "count_corrected", "Read count corrected", { from: book.consumptionCount ?? null, to: consumptionCount });
    return null;
  },
});

export const logRead = mutation({
  args: { id: v.id("items"), intentId: v.string() }, returns: v.null(),
  handler: async (ctx, { id, intentId }) => {
    const book = await getBook(ctx, id);
    if (!intentId.trim() || intentId.length > 160) throw new Error("Invalid read intent");
    const prior = await ctx.db.query("bookLogIntents").withIndex("by_item_intent", q => q.eq("itemId", id).eq("intentId", intentId)).unique();
    if (prior) return null;
    if (!book) throw new Error("Book no longer exists");
    if (book.consumptionCount === undefined || book.consumptionCount === null) throw new Error("Set a known read count before logging another read");
    const consumptionCount = book.consumptionCount + 1;
    await ctx.db.patch("items", id, { consumptionCount, galleryUpdatedAtV1: Date.now() });
    await appendEvent(ctx, id, "read_logged", `Read logged · total ${consumptionCount}`, { total: consumptionCount });
    await ctx.db.insert("bookLogIntents", { itemId: id, intentId });
    return null;
  },
});

export const search = query({
  args: { text: v.string(), category: v.optional(v.string()), limit: v.optional(v.number()) },
  returns: v.array(v.id("items")),
  handler: async (ctx, { text, category, limit }) => {
    await requireLocalLibrary(ctx);
    if (category && category !== "books") return [];
    const boundedLimit = limit ?? 25;
    if (!Number.isSafeInteger(boundedLimit) || boundedLimit < 1 || boundedLimit > 100) throw new Error("Search limit must be between 1 and 100");
    const normalized = text.trim();
    if (normalized.length > 120) throw new Error("Search text must be 120 characters or fewer");
    if (!normalized) return (await ctx.db.query("items").withIndex("by_category", q => q.eq("category", "books")).order("desc").take(boundedLimit)).map(book => book._id);
    return (await ctx.db.query("items").withSearchIndex("search_books", q => q.search("searchText", normalized).eq("category", "books")).take(boundedLimit)).map(book => book._id);
  },
});

export const find = query({
  args: { text: v.string() },
  handler: async (ctx, { text }) => {
    await requireLocalLibrary(ctx);
    const term = text.trim();
    if (term.length > 120) throw new Error("Search text must be 120 characters or fewer");
    if (!term) return [];
    const rows = await ctx.db.query("items").withSearchIndex("search_books", q => q.search("searchText", term).eq("category", "books")).take(50);
    return rows.filter(row => row.category === "books").map(row => ({ id: row._id, title: row.title, author: row.author ?? "" }));
  },
});

export const providerMatches = query({
  args: { records: v.array(v.object({ provider: v.string(), id: v.string() })) },
  returns: v.array(v.object({ provider: v.string(), id: v.string(), itemId: v.id("items") })),
  handler: async (ctx, { records }) => {
    await requireLocalLibrary(ctx);
    if (records.length > 20) throw new Error("Too many provider records");
    const matches = await Promise.all(records.map(async record => {
      if (!record.provider || !record.id || record.provider.length > 80 || record.id.length > 500) throw new Error("Invalid provider record");
      const row = await ctx.db.query("providerRecords").withIndex("by_exact_record", q => q.eq("category", "books").eq("provider", record.provider).eq("providerId", record.id)).unique();
      if (!row) return null;
      const item = await ctx.db.get(row.itemId);
      return item?.category === "books" ? { provider: record.provider, id: record.id, itemId: row.itemId } : null;
    }));
    return matches.filter((row): row is NonNullable<typeof row> => row !== null);
  },
});

export const nativeSearch = query({
  args: { text: v.string() },
  returns: v.array(v.id("items")),
  handler: async (ctx, { text }) => {
    await requireLocalLibrary(ctx);
    return await ctx.db.query("items").withSearchIndex("search_title", q => q.search("title", text).eq("category", "books"))
      .take(25).then(books => books.map(book => book._id));
  },
});

export const providerSearch = action({
  args: { query: v.string() },
  returns: v.array(v.object({
    provider: v.string(), id: v.string(), title: v.string(), author: v.string(),
    summary: v.string(), canonicalUrl: v.string(), publishedYear: v.optional(v.number()), coverId: v.optional(v.string()),
  })),
  handler: async (ctx, { query }) => { await requireLocalAction(ctx); return await searchOpenLibrary({ query }); },
});

export const removeCover = mutation({
  args: { id: v.id("items") }, returns: v.null(),
  handler: async (ctx, { id }) => {
    const book = await getBook(ctx, id);
    if (!book) throw new Error("Book no longer exists");
    await ctx.db.patch("items", id, { galleryUpdatedAtV1: Date.now(), coverStorageId: undefined, customCover: undefined, providerCover: undefined, remoteCoverUrl: undefined, coverMode: "removed", coverState: "none", coverPreviousState: undefined, coverJob: undefined, coverRevision: (book.coverRevision ?? 0) + 1 });
    await deleteBookCovers(ctx, book);
    return null;
  },
});

// A picked image URL is stored as-is; the browser loads it and falls back to the placeholder.
export const setRemoteCover = mutation({
  args: { id: v.id("items"), url: v.string() }, returns: v.null(),
  handler: async (ctx, { id, url }) => {
    const book = await getBook(ctx, id);
    safeUrl(url);
    await ctx.db.patch("items", id, { remoteCoverUrl: url, coverMode: "provider", coverState: "ready", coverStorageId: undefined, customCover: undefined, providerCover: undefined, coverPreviousState: undefined, coverJob: undefined, galleryUpdatedAtV1: Date.now(), coverRevision: (book.coverRevision ?? 0) + 1 });
    await deleteBookCovers(ctx, book);
    return null;
  },
});

// Palette uploads use a durable intent alongside the existing leased cover job.
export const beginIntentCover = internalMutation({
  args: { id: v.id("items"), intentId: v.string(), fingerprint: v.string(), expectedRevision: v.number() },
  returns: v.object({ revision: v.number(), replay: v.boolean() }),
  handler: async (ctx, args) => {
    if (!args.intentId.trim() || args.intentId.length > 200) throw new Error("Invalid artwork intent");
    const prior = await ctx.db.query("bookCoverIntents").withIndex("by_intent", q => q.eq("intentId", args.intentId)).unique();
    if (prior && (prior.itemId !== args.id || prior.fingerprint !== args.fingerprint)) throw new Error("Artwork intent was used for a different submission");
    let book = await getBook(ctx, args.id);
    if (!book) throw new Error("Book no longer exists");
    if (prior?.state === "done") return { revision: prior.revision, replay: true };
    if (book.coverJob && book.coverJob.expiresAt <= Date.now()) {
      await expireCoverJobIfStale(ctx, args.id, book.coverJob.revision);
      book = await getBook(ctx, args.id);
      if (!book) throw new Error("Book no longer exists");
    }
    const currentIntent = prior ? await ctx.db.get(prior._id) : null;
    if (book.coverJob) throw new Error("Another artwork change is still processing. Wait briefly and retry.");
    if (currentIntent ? currentIntent.state !== "failed" || (book.coverRevision ?? 0) !== currentIntent.revision : (book.coverRevision ?? 0) !== args.expectedRevision) throw new Error("Artwork changed; reload before saving");
    const revision = (book.coverRevision ?? 0) + 1;
    const priorState = book.coverState ?? (book.customCover || book.coverStorageId || book.providerCover ? "ready" : "none");
    const expiresAt = Date.now() + COVER_JOB_LEASE_MS;
    if (currentIntent) await ctx.db.patch("bookCoverIntents", currentIntent._id, { revision, state: "running" });
    else await ctx.db.insert("bookCoverIntents", { intentId: args.intentId, itemId: args.id, fingerprint: args.fingerprint, revision, state: "running" });
    await ctx.db.patch("items", args.id, { coverRevision: revision, coverState: "custom_loading", coverPreviousState: priorState, coverJob: { kind: "custom", revision, startedAt: Date.now(), expiresAt, previousMode: book.coverMode, previousState: priorState, intentId: args.intentId } });
    await scheduleCoverExpiry(ctx, args.id, revision);
    return { revision, replay: false };
  },
});

export const beginCustomCover = internalMutation({
  args: { id: v.id("items") }, returns: v.union(v.number(), v.null()),
  handler: async (ctx, { id }) => {
    const book = await getBook(ctx, id);
    if (!book) return null;
    if (book.coverJob && book.coverJob.expiresAt > Date.now() && book.coverJob.kind !== "restore") return null;
    if (book.coverJob && book.coverJob.expiresAt <= Date.now()) await expireCoverJobIfStale(ctx, id, book.coverJob.revision);
    const current = await getBook(ctx, id);
    if (!current) return null;
    const revision = (current.coverRevision ?? 0) + 1;
    const priorState = current.coverState ?? (current.customCover || current.coverStorageId ? "ready" : current.providerCover ? "ready" : "none");
    const expiresAt = Date.now() + COVER_JOB_LEASE_MS;
    await ctx.db.patch("items", id, { coverRevision: revision, coverState: "custom_loading", coverPreviousState: priorState, coverJob: { kind: "custom", revision, startedAt: Date.now(), expiresAt, previousMode: current.coverMode, previousState: priorState } });
    await scheduleCoverExpiry(ctx, id, revision);
    return revision;
  },
});

export const finishCustomCover = internalMutation({
  args: { id: v.id("items"), revision: v.number(), detailId: v.id("_storage"), galleryId: v.id("_storage"), intentId: v.optional(v.string()) },
  returns: v.boolean(),
  handler: async (ctx, { id, revision, detailId, galleryId, intentId }) => {
    const book = await getOptionalBook(ctx, id);
    if (!book || book.coverRevision !== revision || book.coverJob?.kind !== "custom" || book.coverJob.intentId !== intentId || !isCurrentCoverJob(book.coverJob, revision, Date.now())) return false;
    const intent = intentId ? await ctx.db.query("bookCoverIntents").withIndex("by_intent", q => q.eq("intentId", intentId)).unique() : null;
    if (intentId && (!intent || intent.itemId !== id || intent.revision !== revision || intent.state !== "running")) return false;
    if (detailId === galleryId) throw new Error("Cover renditions must be separate assets.");
    for (const storageId of [detailId, galleryId]) {
      const file = await ctx.db.system.get(storageId);
      if (!file || file.contentType !== "image/jpeg" || file.size <= 0 || file.size > 700 * 1024) throw new Error("Processed cover asset failed storage validation.");
    }
    const previousCustom = book.customCover;
    const previousLegacy = book.coverStorageId;
    await ctx.db.patch("items", id, { galleryUpdatedAtV1: Date.now(), customCover: { detailId, galleryId }, coverStorageId: undefined, remoteCoverUrl: undefined, coverMode: "custom", coverState: "ready", coverPreviousState: undefined, coverJob: undefined });
    await syncCoverReferences(ctx, id);
    if (intent) await ctx.db.patch("bookCoverIntents", intent._id, { state: "done" });
    await deleteCoverIfUnreferenced(ctx, previousCustom?.detailId);
    await deleteCoverIfUnreferenced(ctx, previousCustom?.galleryId);
    await deleteCoverIfUnreferenced(ctx, previousLegacy);
    return true;
  },
});

export const failCustomCover = internalMutation({
  args: { id: v.id("items"), revision: v.number() }, returns: v.null(),
  handler: async (ctx, { id, revision }) => {
    const book = await getOptionalBook(ctx, id);
    if (book?.coverRevision === revision && book.coverJob?.kind === "custom" && book.coverJob.expiresAt > Date.now()) {
      if (book.coverJob.intentId) {
        const intent = await ctx.db.query("bookCoverIntents").withIndex("by_intent", q => q.eq("intentId", book.coverJob!.intentId!)).unique();
        if (intent?.revision === revision && intent.state === "running") await ctx.db.patch("bookCoverIntents", intent._id, { state: "failed" });
      }
      const restoredState = book.coverMode === "removed" ? "none"
        : book.customCover || book.coverStorageId || book.providerCover ? "ready"
          : book.coverPreviousState === "loading" || book.coverPreviousState === "custom_loading" ? "failed"
            : book.coverPreviousState ?? "none";
      await ctx.db.patch("items", id, { coverState: restoredState, coverPreviousState: undefined, coverJob: undefined });
    }
    return null;
  },
});

export const beginProviderCover = internalMutation({
  args: { id: v.id("items"), retry: v.boolean() },
  returns: v.union(v.object({ revision: v.number(), coverId: v.string() }), v.null()),
  handler: async (ctx, { id, retry }) => {
    const book = await getOptionalBook(ctx, id);
    if (!book || book.coverMode === "custom" || book.coverMode === "removed" || (!book.coverMode && book.coverStorageId)) return null;
    if (book.coverJob && book.coverJob.expiresAt > Date.now()) return null;
    if (book.coverJob) await expireCoverJobIfStale(ctx, id, book.coverJob.revision);
    const current = await getBook(ctx, id);
    if (!current) return null;
    if (!retry && current.coverState && current.coverState !== "none") return null;
    if (retry && !mayRetryProviderCover(current.coverState, current.providerCoverRetries ?? 0)) return null;
    const coverId = current.source?.provider === "openlibrary" ? current.source.coverId : undefined;
    const revision = (current.coverRevision ?? 0) + 1;
    const expiresAt = Date.now() + COVER_JOB_LEASE_MS;
    await ctx.db.patch("items", id, { coverMode: "provider", coverRevision: revision, coverState: coverId ? "loading" : "absent", coverPreviousState: undefined, providerCoverRetries: (current.providerCoverRetries ?? 0) + (retry ? 1 : 0), coverJob: { kind: "provider", revision, startedAt: Date.now(), expiresAt, previousMode: current.coverMode, previousState: current.coverState ?? "none", coverId } });
    await scheduleCoverExpiry(ctx, id, revision);
    return coverId && /^\d{1,12}$/.test(coverId) ? { revision, coverId } : null;
  },
});

export const finishProviderCover = internalMutation({
  args: { id: v.id("items"), revision: v.number(), coverId: v.string(), detailId: v.id("_storage"), galleryId: v.id("_storage") },
  returns: v.boolean(),
  handler: async (ctx, { id, revision, coverId, detailId, galleryId }) => {
    const book = await getOptionalBook(ctx, id);
    if (!book || book.coverRevision !== revision || !book.coverJob || !["provider", "restore"].includes(book.coverJob.kind) || !isCurrentCoverJob(book.coverJob, revision, Date.now()) || (book.coverJob.kind === "provider" && book.coverMode !== "provider") ||
      book.source?.provider !== "openlibrary" || book.source.coverId !== coverId) return false;
    for (const storageId of [detailId, galleryId]) {
      const file = await ctx.db.system.get(storageId);
      if (!file || file.contentType !== "image/jpeg" || file.size <= 0 || file.size > 700 * 1024) throw new Error("Processed provider cover failed storage validation.");
    }
    const previous = book.providerCover;
    const oldCustom = book.customCover;
    const oldLegacy = book.coverStorageId;
    await ctx.db.patch("items", id, { ...(book.coverJob.kind === "restore" ? { galleryUpdatedAtV1: Date.now() } : {}), providerCover: { detailId, galleryId, coverId }, remoteCoverUrl: undefined, customCover: undefined, coverStorageId: undefined, coverMode: "provider", coverState: "ready", coverPreviousState: undefined, coverJob: undefined });
    await syncCoverReferences(ctx, id);
    await deleteCoverIfUnreferenced(ctx, oldCustom?.detailId);
    await deleteCoverIfUnreferenced(ctx, oldCustom?.galleryId);
    await deleteCoverIfUnreferenced(ctx, oldLegacy);
    await deleteCoverIfUnreferenced(ctx, previous?.detailId);
    await deleteCoverIfUnreferenced(ctx, previous?.galleryId);
    return true;
  },
});

export const failProviderCover = internalMutation({
  args: { id: v.id("items"), revision: v.number(), state: v.union(v.literal("failed"), v.literal("absent")) }, returns: v.null(),
  handler: async (ctx, { id, revision, state }) => {
    const book = await getOptionalBook(ctx, id);
    if (book?.coverRevision === revision && book.coverJob && ["provider", "restore"].includes(book.coverJob.kind) && book.coverJob.expiresAt > Date.now()) {
      const restoredMode = book.coverJob.kind === "restore" ? book.coverJob.previousMode : book.coverMode;
      const restoredState = book.coverJob.kind === "restore"
        ? (book.customCover || book.coverStorageId ? "ready" : book.coverJob.previousState ?? state)
        : state;
      await ctx.db.patch("items", id, { coverMode: restoredMode, coverState: restoredState, coverPreviousState: undefined, coverJob: undefined });
    }
    return null;
  },
});

export const beginProviderRestore = internalMutation({
  args: { id: v.id("items") }, returns: v.union(v.object({ revision: v.number(), coverId: v.string() }), v.null()),
  handler: async (ctx, { id }) => {
    const book = await getBook(ctx, id);
    if (!book) throw new Error("Book no longer exists");
    if (book.source?.provider !== "openlibrary") throw new Error("This book has no Open Library cover source.");
    if (book.coverJob && book.coverJob.expiresAt > Date.now()) throw new Error("Another artwork change is still processing. Wait briefly and retry.");
    if (book.coverJob) await expireCoverJobIfStale(ctx, id, book.coverJob.revision);
    const current = await getBook(ctx, id);
    if (!current) throw new Error("Book no longer exists");
    const source = current.source;
    if (source?.provider !== "openlibrary") throw new Error("This book has no Open Library cover source.");
    const cachedPair = current.providerCover;
    const cachedFiles = cachedPair ? await Promise.all([ctx.db.system.get(cachedPair.detailId), ctx.db.system.get(cachedPair.galleryId)]) : [];
    const cachedIsUsable = Boolean(cachedPair && cachedPair.coverId === source.coverId && cachedPair.detailId !== cachedPair.galleryId &&
      cachedFiles.length === 2 && cachedFiles.every(file => file && file.contentType === "image/jpeg" && file.size > 0 && file.size <= 700 * 1024));
    if (cachedPair && cachedIsUsable) {
      const oldCustom = current.customCover;
      const oldLegacy = current.coverStorageId;
      await ctx.db.patch("items", id, { galleryUpdatedAtV1: Date.now(), customCover: undefined, coverStorageId: undefined, remoteCoverUrl: undefined, coverMode: "provider", coverState: "ready", coverPreviousState: undefined, coverJob: undefined, providerCoverRetries: 0, coverRevision: (current.coverRevision ?? 0) + 1 });
      await syncCoverReferences(ctx, id);
      await deleteCoverIfUnreferenced(ctx, oldCustom?.detailId);
      await deleteCoverIfUnreferenced(ctx, oldCustom?.galleryId);
      await deleteCoverIfUnreferenced(ctx, oldLegacy);
      return null;
    }
    const coverId = source.coverId;
    if (!coverId || !/^\d{1,12}$/.test(coverId)) throw new Error("Open Library has no usable cover for this selected book.");
    const revision = (current.coverRevision ?? 0) + 1;
    const startedAt = Date.now();
    const expiresAt = startedAt + COVER_JOB_LEASE_MS;
    await ctx.db.patch("items", id, { coverRevision: revision, coverState: "loading", coverJob: { kind: "restore", revision, startedAt, expiresAt, previousMode: current.coverMode, previousState: current.coverState ?? "none", coverId } });
    await scheduleCoverExpiry(ctx, id, revision);
    return { revision, coverId };
  },
});

export const remove = mutation({
  args: { id: v.id("items") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    await requireLocalLibrary(ctx);
    const book = await ctx.db.get(id);
    if (book?.category !== "books") return null;
    const providerRows = await ctx.db.query("providerRecords").withIndex("by_item", q => q.eq("itemId", id)).take(2);
    if (providerRows.length > 1) throw new Error("Book has unexpected provider identities");
    for (const row of providerRows) await ctx.db.delete(row._id);
    await ctx.db.delete("items", id);
    await deleteBookCovers(ctx, book);
    await ctx.scheduler.runAfter(0, internal.books.cleanupDeletedBook, { id });
    return null;
  },
});

export const cleanupDeletedBook = internalMutation({
  args: { id: v.id("items") }, returns: v.null(),
  handler: async (ctx, { id }) => {
    await requireLocalLibrary(ctx);
    if (await ctx.db.get(id)) return null;
    const events = await ctx.db.query("activity").withIndex("by_item_recorded", q => q.eq("itemId", id)).take(50);
    const logs = await ctx.db.query("bookLogIntents").withIndex("by_item_intent", q => q.eq("itemId", id)).take(50);
    for (const row of events) await ctx.db.delete(row._id);
    for (const row of logs) await ctx.db.delete(row._id);
    if (events.length === 50 || logs.length === 50) await ctx.scheduler.runAfter(0, internal.books.cleanupDeletedBook, { id });
    return null;
  },
});

export const resetDemo = mutation({
  args: { confirmation: v.literal("RESET_FICTIONAL_BOOKS_DEMO") },
  returns: v.null(),
  handler: async ctx => {
    await requireLocalLibrary(ctx);
    const runtime = await ctx.db.query("libraryRuntime").first();
    if (runtime?.mode !== "demo") throw new Error("Demo reset is unavailable for this library.");
    const restore = await ctx.db.query("demoRestoreControl").first();
    if (restore?.baselineGeneration !== undefined) throw new Error("The legacy Books-only reset is disabled after the full demo restore baseline is captured.");
    if (runtime.fixtureItemId) {
      const old = await ctx.db.get(runtime.fixtureItemId);
      if (old?.category === "books") {
        const oldProvider = await ctx.db.query("providerRecords").withIndex("by_item", q => q.eq("itemId", old._id)).first();
        if (oldProvider) await ctx.db.delete(oldProvider._id);
        await ctx.db.delete("items", old._id);
        await deleteBookCovers(ctx, old);
        await ctx.scheduler.runAfter(0, internal.books.cleanupDeletedBook, { id: old._id });
      }
    }
    const id = await ctx.db.insert("items", {
      category: "books",
      title: "Moon-Sail Chronicles",
      originalCreationTime: Date.now(),
      titleSortV1: titleSortKeyV1("Moon-Sail Chronicles"),
      galleryUpdatedAtV1: Date.now(), ratingSortV1: 0,
      author: "Iris Quill",
      totalPages: 240,
      status: "watchlist",
      rating: null,
      consumptionCount: null,
      revisit: null,
      note: "A fictional demo note, editable in the app.",
      sourceKey: "saga-demo-fixture:fixture-moon-sail",
      source: {
        provider: "saga-demo-fixture",
        id: "fixture-moon-sail",
        summary: "A fictional fixture-provider summary; not a personal note.",
      },
    });
    await appendEvent(ctx, id, "created", "Fictional Books demo restored via Convex mutation", { status: "watchlist" });
    await ctx.db.patch(runtime._id, { fixtureItemId: id });
    await ctx.db.insert("providerRecords", { category: "books", provider: "saga-demo-fixture", providerId: "fixture-moon-sail", itemId: id });
    return null;
  },
});

export const activityFor = query({
  args: { id: v.id("items"), paginationOpts: paginationOptsValidator },
  handler: async (ctx, { id, paginationOpts }) => {
    await requireLocalLibrary(ctx);
    const item = await ctx.db.get(id);
    if (item?.category !== "books") return { page: [], isDone: true, continueCursor: "" };
    if (!Number.isSafeInteger(paginationOpts.numItems) || paginationOpts.numItems < 1 || paginationOpts.numItems > 100) throw new Error("History page size must be 1–100");
    const page = await ctx.db.query("activity").withIndex("by_item_recorded", q => q.eq("itemId", id)).order("desc").paginate(paginationOpts);
    return { ...page, page: page.page.map(row => ({ ...row, _creationTime: row.recordedAt ?? row._creationTime })) };
  },
});

export const createThenFailForTest = internalMutation({
  args: {},
  returns: v.null(),
  handler: async ctx => {
    await createBook(ctx, {
      title: "Rollback fixture",
      author: "Failure fixture",
      retryKey: "repair-after-insert-failure-v1",
      source: { provider: "manual", id: "", summary: "" },
    }, true);
    return null;
  },
});

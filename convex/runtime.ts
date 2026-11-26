import { titleSortKeyV1 } from "./titleSort";
import { v } from "convex/values";
import { internalQuery, query } from "./_generated/server";
import { internalMutation, mutation } from "./activityOverviewWrites";
import { requireLocalLibrary } from "./policy";
import { paginationOptsValidator } from "convex/server";

// Each subscription reads one bounded index page and returns only its size.
export const categoryCountPage = query({
  args: { category: v.union(v.literal('anime'), v.literal('movies'), v.literal('series'), v.literal('books'), v.literal('games')), paginationOpts: paginationOptsValidator },
  handler: async (ctx, { category, paginationOpts }) => {
    await requireLocalLibrary(ctx);
    if (paginationOpts.numItems < 1 || paginationOpts.numItems > 200) throw new Error('Invalid count page size.');
    const page = await ctx.db.query('items').withIndex('by_category', q => q.eq('category', category)).paginate(paginationOpts);
    return { ...page, page: [page.page.length] };
  },
});

export const resolveSelection = query({
  args: { id: v.string(), category: v.union(v.literal('anime'), v.literal('books')) },
  handler: async (ctx, { id, category }) => {
    await requireLocalLibrary(ctx);
    const normalized = ctx.db.normalizeId('items', id);
    if (!normalized) return null;
    const item = await ctx.db.get(normalized);
    return item?.category === category ? normalized : null;
  },
});

export const setLibraryMode = internalMutation({
  args: { mode: v.union(v.literal("demo"), v.literal("personal")) },
  returns: v.null(),
  handler: async (ctx, { mode }) => {
    const existing = await ctx.db.query("libraryRuntime").first();
    if (existing) {
      if (existing.mode !== mode) throw new Error("This deployment is already bound to a different library mode.");
      return null;
    }
    await ctx.db.insert("libraryRuntime", { mode });
    return null;
  },
});

export const libraryMode = internalQuery({
  args: {},
  returns: v.union(v.literal("demo"), v.literal("personal"), v.null()),
  handler: async ctx => (await ctx.db.query("libraryRuntime").first())?.mode ?? null,
});

// Public and secret-free: callers bind creates to this deployment-local
// generation while restore administration remains internal-only.
export const lifecycle = query({
  args: {},
  returns: v.object({ generation: v.number(), status: v.string(), busy: v.boolean() }),
  handler: async ctx => {
    const library = await ctx.db.query("libraryRuntime").first();
    if (!library || (library.mode !== "demo" && library.mode !== "personal")) throw new Error("Saga library policy is not configured; this deployment is unavailable.");
    const operation = await ctx.db.query("demoRestoreControl").first();
    const status = operation?.status ?? "ready";
    const busy = status === "capturing" || status === "restoring" || (status === "failed" && operation?.baselineGeneration !== undefined);
    return { generation: library.restoreGeneration ?? 0, status, busy };
  },
});

// Bounded and idempotent: keyed writes remove each processed item from this index range.
export const titleSortReady = query({ args: {}, handler: async ctx => {
  await requireLocalLibrary(ctx);
  return !(await ctx.db.query("items").withIndex("by_title_sort_v1", q => q.eq("titleSortV1", undefined)).first()) && !(await ctx.db.query("items").withIndex("by_rating_sort_v1", q => q.eq("ratingSortV1", undefined)).first());
} });
export const reconcileTitleSort = mutation({ args: {}, handler: async ctx => {
  await requireLocalLibrary(ctx);
  const missingTitle = await ctx.db.query("items").withIndex("by_title_sort_v1", q => q.eq("titleSortV1", undefined)).take(100);
  const batch = missingTitle.length ? missingTitle : await ctx.db.query("items").withIndex("by_rating_sort_v1", q => q.eq("ratingSortV1", undefined)).take(100);
  for (const item of batch) await ctx.db.patch(item._id, { titleSortV1: titleSortKeyV1(item.title), ratingSortV1: item.rating ?? 0, galleryUpdatedAtV1: item.galleryUpdatedAtV1 ?? item._creationTime });
  return batch.length;
} });

export const categoryHasItems = query({
  args: { category: v.union(v.literal('anime'), v.literal('movies'), v.literal('series'), v.literal('books'), v.literal('games')) },
  handler: async (ctx, {category}) => {
    await requireLocalLibrary(ctx);
    return Boolean(await ctx.db.query('items').withIndex('by_category', q => q.eq('category', category)).first());
  },
});

const paletteCategory = v.union(v.literal('anime'), v.literal('movies'), v.literal('series'), v.literal('books'), v.literal('games'))

// Each category is searched before the merged result is limited. The bounded
// per-category reads also keep the unfiltered recent view independent of pages.
export const paletteLibrary = query({
  args: { text: v.string(), categories: v.array(paletteCategory) },
  handler: async (ctx, { text, categories }) => {
    await requireLocalLibrary(ctx)
    const term = text.trim()
    if (term.length > 120 || categories.length > 5 || new Set(categories).size !== categories.length) throw new Error('Invalid palette search')
    const selected: Array<'anime' | 'movies' | 'series' | 'books' | 'games'> = categories.length ? categories : ['anime', 'movies', 'series', 'books', 'games']
    const groups = await Promise.all(selected.map(async category => {
      const rows = term
        ? await ctx.db.query('items').withSearchIndex('search_title', q => q.search('title', term).eq('category', category)).take(50)
        : await ctx.db.query('items').withIndex('by_category', q => q.eq('category', category)).order('desc').take(10)
      return Promise.all(rows.map(async item => ({
        id: item._id, category: item.category, title: item.title, created: item.originalCreationTime ?? item._creationTime,
        year: item.category === 'books' ? item.publishedYear ?? null : item.category === 'movies' ? item.details?.year ?? null : item.year ?? null,
        status: item.status, rating: item.rating,
        coverImage: item.coverMode === 'removed' ? null : item.category === 'books'
          ? item.coverMode === 'custom' && item.customCover ? await ctx.storage.getUrl(item.customCover.galleryId)
            : item.coverMode === 'provider' && item.providerCover ? await ctx.storage.getUrl(item.providerCover.galleryId)
              : item.coverStorageId ? await ctx.storage.getUrl(item.coverStorageId) : null
          : item.coverMode === 'custom' && item.customCover ? await ctx.storage.getUrl(item.customCover.galleryId)
            : item.coverMode === 'provider' ? item.remoteCoverUrl ?? item.providerPosterUrl ?? null : null,
      })))
    }))
    const results = groups.flat()
    return term ? results : results.sort ( (a, b) => b.created - a.created || String(a.id).localeCompare(String(b.id))).slice(0, 10)
  },
})

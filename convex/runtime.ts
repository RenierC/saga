import { v } from "convex/values";
import { internalMutation, internalQuery, query } from "./_generated/server";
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

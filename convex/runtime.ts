import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";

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
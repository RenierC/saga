import type { MutationCtx } from "./_generated/server";

export async function isDemoBaselineAssetPinned(ctx: MutationCtx, storageId: import("./_generated/dataModel").Id<"_storage">) {
  return Boolean(await ctx.db.query("demoRestoreAssets").withIndex("by_storage", q => q.eq("storageId", storageId)).first());
}

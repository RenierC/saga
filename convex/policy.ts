import type { MutationCtx, QueryCtx, ActionCtx } from "./_generated/server";
import { internal } from "./_generated/api";


export async function requireLocalLibrary(ctx: QueryCtx | MutationCtx) {
  const runtime = await ctx.db.query("libraryRuntime").first();
  if (!runtime || (runtime.mode !== "demo" && runtime.mode !== "personal")) {
    throw new Error("Saga library policy is not configured; this deployment is unavailable.");
  }
  return runtime.mode;
}

export async function requireLocalAction(ctx: ActionCtx) {
  const mode = await ctx.runQuery(internal.runtime.libraryMode, {});
  if (mode !== "demo" && mode !== "personal") {
    throw new Error("Saga library policy is not configured; this deployment is unavailable.");
  }
  if (await ctx.runQuery(internal.demoRestore.isBusy, {})) throw new Error("Demo library actions are paused while a restore operation is active.");
  return mode;
}

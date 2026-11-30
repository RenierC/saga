import type { MutationCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";

/** First real progress (an episode, a page or a play) moves a queued item to Active and records it like any status change. */
export async function activateIfQueued(ctx: MutationCtx, item: Doc<"items">, category: "anime" | "series" | "books" | "games") {
  if (item.status !== "watchlist") return;
  await ctx.db.patch("items", item._id, { status: "in_progress", galleryUpdatedAtV1: Date.now() });
  await ctx.db.insert("activity", { itemId: item._id, category, meaning: "status_changed", payload: { from: "watchlist", to: "in_progress" }, occurredAt: null });
}

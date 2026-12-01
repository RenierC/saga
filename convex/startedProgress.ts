import type { MutationCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";

type Category = "anime" | "series" | "books" | "games";

async function moveStatus(ctx: MutationCtx, item: Doc<"items">, category: Category, from: "queued" | "active", to: "queued" | "active") {
  await ctx.db.patch("items", item._id, { status: to, galleryUpdatedAtV1: Date.now() });
  await ctx.db.insert("activity", { itemId: item._id, category, meaning: "status_changed", payload: { from, to }, occurredAt: null });
}

/** First real progress (an episode, a page or a play) moves a queued item to Active and records it like any status change. Returns whether it did. */
export async function activateIfQueued(ctx: MutationCtx, item: Doc<"items">, category: Category) {
  if (item.status !== "queued") return false;
  await moveStatus(ctx, item, category, "queued", "active");
  return true;
}

/** Undoing the action that auto-activated an item puts it back in the queue, unless the user has moved it on since. */
export async function revertActivation(ctx: MutationCtx, item: Doc<"items">, category: Category) {
  if (item.status === "active") await moveStatus(ctx, item, category, "active", "queued");
}

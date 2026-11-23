"use node";
import { v } from "convex/values";
import { action } from "./_generated/server";
import type { ActionCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { normalizeJpegCover } from "./coverImage";
import { requireLocalAction } from "./policy";

function blob(bytes: Uint8Array) {
  return new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], { type: "image/jpeg" });
}
async function store(ctx: ActionCtx, detail: Uint8Array, gallery: Uint8Array) {
  const detailId = await ctx.storage.store(blob(detail));
  try { return { detailId, galleryId: await ctx.storage.store(blob(gallery)) }; }
  catch (error) { await ctx.storage.delete(detailId).catch(() => undefined); throw error; }
}
export const saveCustom = action({
  args: { id: v.id("items"), intentId: v.string(), expectedRevision: v.number(), jpeg: v.bytes() },
  returns: v.null(),
  handler: async (ctx, { id, intentId, expectedRevision, jpeg }) => {
    await requireLocalAction(ctx);
    if (!intentId.trim() || intentId.length > 200) throw new Error("Invalid artwork intent");
    const bytes = new Uint8Array(jpeg);
    const renditions = normalizeJpegCover(bytes);
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    const fingerprint = JSON.stringify({ action: "saveCustom", id, expectedRevision, digest: Array.from(new Uint8Array(digest)).map(value => value.toString(16).padStart(2, "0")).join("") });
    const job: { revision: number; replay: boolean } | null = await ctx.runMutation(internal.movies.beginCustomCover, { id, intentId, expectedRevision, fingerprint });
    if (!job) throw new Error("Movie no longer exists");
    if (job.replay) return null;
    let stored: { detailId: Id<"_storage">; galleryId: Id<"_storage"> } | undefined;
    try {
      stored = await store(ctx, renditions.detail.bytes, renditions.gallery.bytes);
      const attached: boolean = await ctx.runMutation(internal.movies.finishCustomCover, { id, intentId, revision: job.revision, ...stored });
      if (!attached) throw new Error("Artwork changed while this cover was processing; keep the current cover and retry.");
      return null;
    } catch (error) {
      if (stored) await ctx.runMutation(internal.books.cleanupCoverAssets, { ids: [stored.detailId, stored.galleryId] }).catch(() => undefined);
      await ctx.runMutation(internal.movies.failCustomCover, { id, revision: job.revision }).catch(() => undefined);
      throw error;
    }
  },
});

"use node";

import { v } from "convex/values";
import { action } from "./_generated/server";
import type { ActionCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { normalizeJpegCover, validateCoverInputLength } from "./coverImage";
import { safeUrl } from "./coverUrl";
import { fetchRemoteImage, normalizeRemoteImage } from "./animeRemoteImage";
import { requireLocalAction } from "./policy";

function jpeg(bytes: Uint8Array) {
  return new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], { type: "image/jpeg" });
}

async function store(ctx: ActionCtx, detail: Uint8Array, gallery: Uint8Array) {
  const detailId = await ctx.storage.store(jpeg(detail));
  try {
    return { detailId, galleryId: await ctx.storage.store(jpeg(gallery)) };
  } catch (error) {
    await ctx.storage.delete(detailId).catch(() => undefined);
    throw error;
  }
}

type CoverJob = { revision: number; replay: boolean };
type StoredCover = { detailId: Id<"_storage">; galleryId: Id<"_storage"> };

async function finish(ctx: ActionCtx, id: Id<"items">, intentId: string, fingerprint: string, job: CoverJob,
  makeRenditions: () => Promise<{ detail: Uint8Array; gallery: Uint8Array }>) {
  if (job.replay) return null;
  let stored: StoredCover | undefined;
  try {
    const renditions = await makeRenditions();
    stored = await store(ctx, renditions.detail, renditions.gallery);
    const attached = await ctx.runMutation(internal.animeArtwork.finishCustomCover, { id, intentId, revision: job.revision, fingerprint, ...stored });
    if (!attached) throw new Error("Artwork changed while processing; keep the current image and retry");
    return null;
  } catch (error) {
    if (stored) await ctx.runMutation(internal.books.cleanupCoverAssets, { ids: [stored.detailId, stored.galleryId] }).catch(() => undefined);
    await ctx.runMutation(internal.animeArtwork.failCustomCover, { id, revision: job.revision }).catch(() => undefined);
    throw error;
  }
}

export const saveCustom = action({
  args: { id: v.id("items"), intentId: v.string(), expectedRevision: v.number(), jpeg: v.bytes() },
  returns: v.null(),
  handler: async (ctx, args): Promise<null> => {
    await requireLocalAction(ctx);
    if (!args.intentId.trim() || args.intentId.length > 200) throw new Error("Invalid artwork intent");
    validateCoverInputLength(args.jpeg.byteLength);
    const input = new Uint8Array(args.jpeg);
    const hash = await crypto.subtle.digest("SHA-256", input);
    const digest = Array.from(new Uint8Array(hash)).map(byte => byte.toString(16).padStart(2, "0")).join("");
    const fingerprint = JSON.stringify({ action: "saveCustom", id: args.id, expectedRevision: args.expectedRevision, digest });
    const job: CoverJob = await ctx.runMutation(internal.animeArtwork.beginCustomCover, { id: args.id, intentId: args.intentId, expectedRevision: args.expectedRevision, fingerprint });
    return await finish(ctx, args.id, args.intentId, fingerprint, job, async () => {
      const result = normalizeJpegCover(input);
      return { detail: result.detail.bytes, gallery: result.gallery.bytes };
    });
  },
});

export const replaceRemote = action({
  args: {
    id: v.id("items"), intentId: v.string(), expectedRevision: v.number(),
    choice: v.union(v.object({ kind: v.literal("remote"), url: v.string() }), v.object({ kind: v.literal("provider") })),
  },
  returns: v.null(),
  handler: async (ctx, args): Promise<null> => {
    await requireLocalAction(ctx);
    if (!args.intentId.trim() || args.intentId.length > 200) throw new Error("Invalid artwork intent");
    if (args.choice.kind === "remote") safeUrl(args.choice.url);
    const fingerprint = JSON.stringify({ action: "replaceRemote", id: args.id, expectedRevision: args.expectedRevision, choice: args.choice });
    const job: CoverJob & { url: string | null } = await ctx.runMutation(internal.animeArtwork.beginRemoteCover, { ...args, fingerprint });
    return await finish(ctx, args.id, args.intentId, fingerprint, job, async () => {
      if (!job.url) throw new Error("No artwork URL is available");
      return await normalizeRemoteImage(await fetchRemoteImage(job.url));
    });
  },
});

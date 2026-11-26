import { v } from "convex/values";
import { internalMutation, mutation } from "./activityOverviewWrites";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { requireLocalLibrary } from "./policy";
import { isDemoBaselineAssetPinned } from "./demoRestoreAssets";
import { safeUrl } from "./coverUrl";

const idValidator = v.id("items");
const remoteChoice = v.union(
  v.object({ kind: v.literal("remote"), url: v.string() }),
  v.object({ kind: v.literal("provider") }),
);

async function getAnime(ctx: QueryCtx | MutationCtx, id: Id<"items">) {
  await requireLocalLibrary(ctx);
  const row = await ctx.db.get(id);
  return row?.category === "anime" ? row : null;
}

async function requiredAnime(ctx: QueryCtx | MutationCtx, id: Id<"items">) {
  const row = await getAnime(ctx, id);
  if (!row) throw new Error("Anime no longer exists");
  return row;
}

function validIntent(value: string) {
  if (!value.trim() || value.length > 200) throw new Error("Invalid intent ID");
}

async function prior(ctx: MutationCtx, intentId: string, fingerprint: string, id: Id<"items">) {
  validIntent(intentId);
  const row = await ctx.db.query("itemIntents").withIndex("by_intent", q => q.eq("intentId", intentId)).unique();
  if (!row) return false;
  if (row.category !== "anime" || row.fingerprint !== fingerprint || row.itemId !== id) {
    throw new Error("Intent ID was already used for a different submission");
  }
  const item = row.itemId && await ctx.db.get(row.itemId);
  if (row.deleted || !item || item.category !== "anime") throw new Error("This submission was deleted and cannot be replayed");
  return true;
}

async function receipt(ctx: MutationCtx, intentId: string, fingerprint: string, id: Id<"items">) {
  await ctx.db.insert("itemIntents", { intentId, fingerprint, category: "anime", itemId: id, deleted: false });
}

async function discardUnreferenced(ctx: MutationCtx, ids: Id<"_storage">[]) {
  for (const storageId of new Set(ids)) {
    if (!(await ctx.db.query("coverReferences").withIndex("by_storage", q => q.eq("storageId", storageId)).first()) && !(await isDemoBaselineAssetPinned(ctx, storageId)) && await ctx.db.system.get(storageId)) {
      await ctx.storage.delete(storageId);
    }
  }
}

async function releaseOwned(ctx: MutationCtx, id: Id<"items">, ids: Id<"_storage">[]) {
  for (const storageId of new Set(ids)) {
    const refs = await ctx.db.query("coverReferences").withIndex("by_storage", q => q.eq("storageId", storageId)).take(100);
    for (const ref of refs) if (ref.itemId === id) await ctx.db.delete(ref._id);
  }
  await discardUnreferenced(ctx, ids);
}

// Only explicit removal is a synchronous change. Remote artwork must be fetched
// and validated by the action before the last visible image is replaced.
export const setArtwork = mutation({
  args: {
    id: idValidator, intentId: v.string(), expectedRevision: v.number(),
    choice: v.union(remoteChoice, v.object({ kind: v.literal("removed") })),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const item = await requiredAnime(ctx, args.id);
    const fingerprint = JSON.stringify({ action: "setArtwork", id: args.id, expectedRevision: args.expectedRevision, choice: args.choice });
    if (await prior(ctx, args.intentId, fingerprint, args.id)) return null;
    if ((item.coverRevision ?? 0) !== args.expectedRevision) throw new Error("Artwork changed; reload before saving");
    if (args.choice.kind !== "removed") throw new Error("Use the managed artwork replacement action");
    await ctx.db.patch(args.id, {
      coverRevision: args.expectedRevision + 1, customCoverJob: undefined, galleryUpdatedAtV1: Date.now(),
      customCover: undefined, coverMode: "removed", remoteCoverUrl: undefined,
    });
    if (item.customCover) await releaseOwned(ctx, args.id, [item.customCover.detailId, item.customCover.galleryId]);
    await receipt(ctx, args.intentId, fingerprint, args.id);
    return null;
  },
});

export const beginCustomCover = internalMutation({
  args: { id: idValidator, intentId: v.string(), expectedRevision: v.number(), fingerprint: v.string() },
  returns: v.object({ revision: v.number(), replay: v.boolean() }),
  handler: async (ctx, args) => {
    const item = await requiredAnime(ctx, args.id);
    if (await prior(ctx, args.intentId, args.fingerprint, args.id)) return { revision: item.coverRevision ?? 0, replay: true };
    const active = item.customCoverJob;
    if (active?.intentId === args.intentId && active.fingerprint === args.fingerprint && active.revision === item.coverRevision) {
      return { revision: active.revision, replay: false };
    }
    if (active?.intentId === args.intentId) throw new Error("Artwork changed; this intent no longer owns the pending revision");
    if ((item.coverRevision ?? 0) !== args.expectedRevision) throw new Error("Artwork changed; reload before saving");
    const revision = (item.coverRevision ?? 0) + 1;
    await ctx.db.patch(args.id, { coverRevision: revision, customCoverJob: { revision, startedAt: Date.now(), intentId: args.intentId, fingerprint: args.fingerprint } });
    return { revision, replay: false };
  },
});

export const beginRemoteCover = internalMutation({
  args: { id: idValidator, intentId: v.string(), expectedRevision: v.number(), fingerprint: v.string(), choice: remoteChoice },
  returns: v.object({ revision: v.number(), replay: v.boolean(), url: v.union(v.string(), v.null()) }),
  handler: async (ctx, args) => {
    const item = await requiredAnime(ctx, args.id);
    if (await prior(ctx, args.intentId, args.fingerprint, args.id)) return { revision: item.coverRevision ?? 0, replay: true, url: null };
    const active = item.customCoverJob;
    if (active?.intentId === args.intentId && active.fingerprint === args.fingerprint && active.revision === item.coverRevision && active.url) {
      return { revision: active.revision, replay: false, url: active.url };
    }
    if (active?.intentId === args.intentId) throw new Error("Artwork changed; this intent no longer owns the pending revision");
    if ((item.coverRevision ?? 0) !== args.expectedRevision) throw new Error("Artwork changed; reload before saving");
    let url: string;
    if (args.choice.kind === "provider") {
      if (item.source?.provider !== "kitsu" || !item.source.id || !item.providerPosterUrl) throw new Error("No selected provider artwork is available");
      const provider = await ctx.db.query("providerRecords").withIndex("by_exact_record", q => q.eq("category", "anime").eq("provider", "kitsu").eq("providerId", item.source!.id)).unique();
      if (provider?.itemId !== args.id) throw new Error("Selected provider identity no longer belongs to this anime");
      url = item.providerPosterUrl;
    } else {
      url = args.choice.url;
    }
    safeUrl(url);
    const revision = (item.coverRevision ?? 0) + 1;
    await ctx.db.patch(args.id, { coverRevision: revision, customCoverJob: { revision, startedAt: Date.now(), intentId: args.intentId, fingerprint: args.fingerprint, kind: args.choice.kind, url } });
    return { revision, replay: false, url };
  },
});

export const finishCustomCover = internalMutation({
  args: { id: idValidator, intentId: v.string(), revision: v.number(), fingerprint: v.string(), detailId: v.id("_storage"), galleryId: v.id("_storage") },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const item = await getAnime(ctx, args.id);
    if (!item) return false;
    if (await prior(ctx, args.intentId, args.fingerprint, args.id)) {
      // A concurrent identical attempt won. Delete only this attempt's unused bytes.
      await discardUnreferenced(ctx, [args.detailId, args.galleryId]);
      return true;
    }
    const job = item.customCoverJob;
    if (item.coverRevision !== args.revision || job?.revision !== args.revision || job.intentId !== args.intentId || job.fingerprint !== args.fingerprint) return false;
    if (args.detailId === args.galleryId) throw new Error("Cover renditions must be separate assets");
    for (const storageId of [args.detailId, args.galleryId]) {
      const file = await ctx.db.system.get(storageId);
      if (!file || file.contentType !== "image/jpeg" || file.size <= 0 || file.size > 700 * 1024) throw new Error("Processed cover failed storage validation");
      if (await ctx.db.query("coverReferences").withIndex("by_storage", q => q.eq("storageId", storageId)).first()) throw new Error("Processed cover assets must be new and unshared");
    }
    const previous = item.customCover;
    await ctx.db.patch(args.id, {
      customCover: { detailId: args.detailId, galleryId: args.galleryId }, galleryUpdatedAtV1: Date.now(),
      coverMode: job.kind ? "provider" : "custom",
      remoteCoverUrl: job.kind === "remote" ? job.url : undefined,
      customCoverJob: undefined,
    });
    await ctx.db.insert("coverReferences", { itemId: args.id, storageId: args.detailId });
    await ctx.db.insert("coverReferences", { itemId: args.id, storageId: args.galleryId });
    await receipt(ctx, args.intentId, job.fingerprint, args.id);
    if (previous) await releaseOwned(ctx, args.id, [previous.detailId, previous.galleryId]);
    return true;
  },
});

// Keep the same intent's job after failure so an ordinary retry can rejoin it.
// A newer checked revision, removal, or deletion still supersedes the job.
export const failCustomCover = internalMutation({
  args: { id: idValidator, revision: v.number() },
  returns: v.null(),
  handler: async (ctx, { id }) => { await getAnime(ctx, id); return null; },
});

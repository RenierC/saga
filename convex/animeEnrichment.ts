import { ConvexError, v } from "convex/values";
import { action, internalQuery } from "./_generated/server";
import { internalMutation } from "./activityOverviewWrites";
import { internal } from "./_generated/api";
import { requireLocalLibrary } from "./policy";
import { createKitsuProvider } from "./animeProvider";

// Capture the selected record and revisions before network I/O. Applying the
// response checks them again in the mutation, including ownership of artwork.
export const target = internalQuery({ args: { id: v.id("items") }, handler: async (ctx, { id }) => {
  await requireLocalLibrary(ctx);
  const item = await ctx.db.get(id);
  if (item?.category !== "anime" || item.source?.provider !== "kitsu" || !/^[0-9]{1,20}$/.test(item.source.id)) return null;
  return { providerId: item.source.id, revision: item.detailsRevision ?? 0, coverRevision: item.coverRevision ?? 0 };
} });

export const apply = internalMutation({ args: {
  id: v.id("items"), providerId: v.string(), revision: v.number(), coverRevision: v.number(), year: v.union(v.number(), v.null()),
  posterUrl: v.union(v.string(), v.null()), details: v.object({ description: v.union(v.string(), v.null()), totalEpisodes: v.union(v.number(), v.null()), animeType: v.union(v.string(), v.null()), airingStatus: v.union(v.string(), v.null()) }),
}, returns: v.boolean(), handler: async (ctx, args) => {
  await requireLocalLibrary(ctx);
  const item = await ctx.db.get(args.id);
  if (item?.category !== "anime" || item.source?.provider !== "kitsu" || item.source.id !== args.providerId || (item.detailsRevision ?? 0) !== args.revision) return false;
  const old = item.details ?? {};
  const cleared = new Set(old.providerCleared ?? []);
  const details = { ...old };
  for (const key of ["description", "animeType", "airingStatus"] as const) {
    if (!cleared.has(key) && old[key] == null && args.details[key] != null) details[key] = args.details[key];
  }
  const episodePatch = item.totalEpisodes === null && !cleared.has("totalEpisodes") && args.details.totalEpisodes !== null ? { totalEpisodes: args.details.totalEpisodes } : {};
  const yearPatch = item.year === null && !item.yearCleared && args.year !== null ? { year: args.year } : {};
  const canChangeArt = (item.coverRevision ?? 0) === args.coverRevision && !item.customCoverJob && !item.customCover && item.coverMode !== "custom" && item.coverMode !== "removed" && !item.remoteCoverUrl && (!item.providerPosterUrl || item.providerPosterUrl === item.source.coverId);
  const artPatch = canChangeArt && args.posterUrl && item.providerPosterUrl !== args.posterUrl ? { providerPosterUrl: args.posterUrl, coverMode: "provider" as const } : {};
  if (JSON.stringify(details) !== JSON.stringify(old) || Object.keys(episodePatch).length || Object.keys(yearPatch).length || Object.keys(artPatch).length) {
    await ctx.db.patch(args.id, { details, ...episodePatch, ...yearPatch, ...artPatch, detailsRevision: (item.detailsRevision ?? 0) + 1 });
  }
  return true;
} });

const provider = createKitsuProvider();
export const enrich = action({ args: { id: v.id("items") }, handler: async (ctx, { id }): Promise<{ enriched: true; id: string } | { stale: true } | { absent: true } | null> => {
  const selected = await ctx.runQuery(internal.animeEnrichment.target, { id });
  if (!selected) return null;
  let result;
  try { result = await provider.exact(selected.providerId); }
  catch (error) { throw new ConvexError(error instanceof Error ? error.message : "Kitsu details failed"); }
  if (!result) return { absent: true };
  const applied = await ctx.runMutation(internal.animeEnrichment.apply, { id, ...selected, year: result.year, posterUrl: result.posterUrl ?? null, details: result.details });
  return applied ? { enriched: true, id: result.id } : { stale: true };
} });

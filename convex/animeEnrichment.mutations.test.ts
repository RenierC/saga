import { convexTest } from "convex-test";
import { expect, test, vi } from "vitest";
import { makeFunctionReference } from "convex/server";
import schema from "./schema";
import { api, internal } from "./_generated/api";

declare global { interface ImportMeta { glob(pattern: string): Record<string, () => Promise<any>> } }
const modules = Object.fromEntries(Object.entries(import.meta.glob("./**/*.{ts,js}")).filter(([path]) => !path.includes(".test.") && !path.endsWith("/vitest.config.ts"))) as Record<string, () => Promise<any>>;
const target = makeFunctionReference<"query">("animeEnrichment:target");
const apply = makeFunctionReference<"mutation">("animeEnrichment:apply");
const enrich = makeFunctionReference<"action">("animeEnrichment:enrich");

test("selected anime enrichment respects exact identity, user clears, and revisions", async () => {
  const t = convexTest(schema, modules);
  await t.mutation(internal.runtime.setLibraryMode, { mode: "demo" });
  const { id } = await t.mutation(api.anime.create, { title: "Fixture", year: null, totalEpisodes: null, intentId: "create-enrich", provider: { id: "42", canonicalUrl: "https://kitsu.io/anime/42", details: { description: null, totalEpisodes: null, animeType: null, airingStatus: null } } });
  const selected = await t.query(target, { id });
  expect(selected).toEqual({ providerId: "42", revision: 0, coverRevision: 0 });
  const details = { description: "Reference text", totalEpisodes: 0, animeType: "TV", airingStatus: "finished" };
  expect(await t.mutation(apply, { id, ...selected, providerId: "43", year: 2020, posterUrl: "https://example.com/cover.jpg", details })).toBe(false);
  expect(await t.mutation(apply, { id, ...selected, year: 2020, posterUrl: "https://example.com/cover.jpg", details })).toBe(true);
  expect(await t.query(api.anime.get, { id })).toMatchObject({ year: 2020, totalEpisodes: 0, providerPosterUrl: "https://example.com/cover.jpg", details: { description: "Reference text" } });
  await t.mutation(api.anime.editDetails, { id, intentId: "clear", expectedRevision: 1, title: "Fixture", year: null, totalEpisodes: null, details: { description: null } });
  expect(await t.mutation(apply, { id, ...selected, year: 2021, posterUrl: null, details })).toBe(false);
  const current = await t.query(target, { id });
  await t.run(async ctx => { await ctx.db.patch(id, { coverMode: "removed", coverRevision: 1 }); });
  expect(await t.mutation(apply, { id, ...current, year: 2021, posterUrl: "https://example.com/new.jpg", details })).toBe(true);
  expect(await t.query(api.anime.get, { id })).toMatchObject({ year: null, totalEpisodes: null, coverMode: "removed", details: { description: null } });
});

test("enrichment resolves the exact selected ID through the action and stores its facts", async () => {
  const t = convexTest(schema, modules);
  await t.mutation(internal.runtime.setLibraryMode, { mode: "demo" });
  const { id } = await t.mutation(api.anime.create, { title: "Fixture", year: null, totalEpisodes: null, intentId: "create-action", provider: { id: "42", canonicalUrl: "https://kitsu.io/anime/42", details: { description: null, totalEpisodes: null, animeType: null, airingStatus: null } } });
  const fetch = vi.fn(async (_input: RequestInfo | URL) => new Response(JSON.stringify({ data: { type: "anime", id: "42", attributes: { canonicalTitle: "Fixture", synopsis: "Resolved synopsis", episodeCount: 12 } } }), { status: 200 }));
  vi.stubGlobal("fetch", fetch);
  try {
    expect(await t.action(enrich, { id })).toEqual({ enriched: true, id: "42" });
    expect(String(fetch.mock.calls[0]?.[0])).toBe("https://kitsu.io/api/edge/anime/42");
    expect(await t.query(api.anime.get, { id })).toMatchObject({ totalEpisodes: 12, details: { description: "Resolved synopsis" } });
  } finally { vi.unstubAllGlobals(); }
});

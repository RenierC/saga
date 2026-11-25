import { convexTest } from "convex-test";
import { expect, test, vi } from "vitest";
import schema from "./schema";
import { api, internal } from "./_generated/api";

declare global { interface ImportMeta { glob(pattern: string): Record<string, () => Promise<any>> } }
const modules = Object.fromEntries(Object.entries(import.meta.glob("./**/*.{ts,js}"))
  .filter(([path]) => !path.includes(".test.") && !path.endsWith("/vitest.config.ts"))) as Record<string, () => Promise<any>>;

test("genre staging pages more than 50 normalized genres without losing aliases, missingness, or zero ratings", async () => {
  vi.useFakeTimers();
  try {
    const t = convexTest(schema, modules);
    await t.mutation(internal.runtime.setLibraryMode, { mode: "demo" });
    const { id } = await t.mutation(api.anime.create, { title: "Wide genre set", year: null, totalEpisodes: 1, intentId: "wide-genres" });
    await t.run(ctx => ctx.db.patch(id, { details: { genres: [...Array.from({ length: 55 }, (_, i) => `Genre ${String(i).padStart(2, "0")}`), "Sci-Fi", "science fiction", "sci fi", "Drama", "Drama", "L".repeat(101)] } }));
    await t.mutation(api.anime.updatePersonal, { id, intentId: "wide-genres-zero-rating", change: { field: "rating", expected: null, value: 0 } });
    await t.mutation(api.animeTracking.command, { id, command: { type: "log_completion", actionId: "wide-genres-completion", expectedRevision: 0 } });
    const { id: missingId } = await t.mutation(api.anime.create, { title: "Missing genre", year: null, totalEpisodes: 1, intentId: "missing-genre" });
    await t.mutation(api.animeTracking.command, { id: missingId, command: { type: "log_completion", actionId: "missing-genre-completion", expectedRevision: 0 } });

    const job = await t.mutation((api as any).activityOverview.start, {});
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const pages: any[] = [];
    let cursor: string | null = null;
    do {
      const page: any = await t.query((api as any).activityOverview.overview, { jobId: job.jobId, page: "genres", cursor });
      expect(page.status).toBe("ready");
      pages.push(...page.page.items);
      cursor = page.page.cursor;
    } while (cursor !== null);
    expect(pages).toHaveLength(58);
    expect(new Set(pages.map(g => g.key)).size).toBe(58);
    expect(pages.find(g => g.key === "l".repeat(101)).genre).toBe("L".repeat(101));
    expect(pages.find(g => g.key === "science fiction")).toMatchObject({
      genre: "Science Fiction", titleCount: 1,
      appreciation: { ratedCount: 1, unratedCount: 0, meanRating: 0 },
    });
    expect(pages.find(g => g.key === "drama").titleCount).toBe(1);
    expect(pages.filter(g => g.key === "science fiction" || g.key === "drama"))
      .toHaveLength(2);
    const titles = await t.query((api as any).activityOverview.genreTitles, { jobId: job.jobId, genreKey: "science fiction" });
    expect(titles).toMatchObject({ status: "ready", titleCount: 1, titles: [{ itemId: id, rating: 0 }] });
    const overview: any = await t.query((api as any).activityOverview.overview, { jobId: job.jobId, page: "journal" });
    expect(overview.genreCoverage).toMatchObject({ eligibleTitleCount: 2, missingGenreTitleCount: 1 });
    expect(overview.appreciation).toEqual({ ratedCount: 1, unratedCount: 1, meanRating: 0 });
  } finally { vi.useRealTimers(); }
});

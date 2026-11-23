import { describe, expect, test } from "bun:test";
import { createTvmazeProvider, TVMAZE } from "../convex/seriesProvider";

const ok = (value: unknown) => new Response(JSON.stringify(value), { status: 200, headers: { "content-type": "application/json" } });
const show = (id = 42, extra: Record<string, unknown> = {}) => ({ id, name: "Fixture Show", url: `https://www.tvmaze.com/shows/${id}/fixture-show`, premiered: "2020-02-03", image: { original: "https://static.tvmaze.com/uploads/images/original_untouched/1.jpg" }, network: { name: "Fixture Network" }, webChannel: null, status: "Ended", officialSite: "https://official.example/show", rating: { average: 8.2 }, summary: "<p>A &amp; <b>good</b> show.</p>", genres: ["Drama", "Drama"], ...extra });

describe("bounded TVmaze provider", () => {
  test("search retains selected numeric ID, show URL separately from official link, and normalized details", async () => {
    const urls: string[] = [];
    const provider = createTvmazeProvider(async input => { urls.push(String(input)); return ok([{ score: 10, show: show() }]); });
    const [row] = await provider.search("Fixture Show");
    expect(row).toEqual({ id: "42", title: "Fixture Show", year: 2020, canonicalUrl: "https://www.tvmaze.com/shows/42/fixture-show", posterUrl: "https://static.tvmaze.com/uploads/images/original_untouched/1.jpg", details: { totalSeasons: null, totalEpisodes: null, network: "Fixture Network", showStatus: "Ended", officialSite: "https://official.example/show", tvmazeRating: 8.2, description: "A & good show.", genres: ["Drama"] } });
    expect(urls).toEqual([`${TVMAZE}/search/shows?q=Fixture+Show`]);
  });
  test("distinguishes valid empty search, confirmed missing selected show, and failures", async () => {
    expect(await createTvmazeProvider(async () => ok([])).search("no result")).toEqual([]);
    expect(await createTvmazeProvider(async () => new Response(null, { status: 404 })).enrich("42")).toBeNull();
    await expect(createTvmazeProvider(async () => new Response("down", { status: 503 })).search("x")).rejects.toThrow("HTTP 503");
    await expect(createTvmazeProvider(async () => ok({ metas: [] })).search("x")).rejects.toThrow("invalid search");
    await expect(createTvmazeProvider(async () => ok([{ show: show(43) }])).enrich("42")).rejects.toThrow("identity");
    await expect(createTvmazeProvider(async () => { throw new Error("offline"); }).search("x")).rejects.toThrow("could not be reached");
  });
  test("guide preserves named season/episode coordinates and trusted season order only", async () => {
    const requested: string[] = [];
    const provider = createTvmazeProvider(async input => { const url = String(input); requested.push(url); return url.endsWith("/seasons") ? ok([{ number: 0, episodeOrder: 1 }, { number: 2, episodeOrder: 12 }, { number: 4, episodeOrder: null }]) : ok([{ season: 2, number: 3, name: "Third", id: 1 }, { season: 4, number: 1, name: "Premiere", id: 2 }]); });
    expect(await provider.guide("42")).toEqual({ seasons: [{ season: 2, episodeOrder: 12 }, { season: 4, episodeOrder: null }], episodes: [{ season: 2, number: 3, name: "Third" }, { season: 4, number: 1, name: "Premiere" }] });
    expect(requested.sort()).toEqual([`${TVMAZE}/shows/42/episodes`, `${TVMAZE}/shows/42/seasons`]);
  });
  test("guide settles endpoints independently but fails when both fail", async () => {
    const partial = createTvmazeProvider(async input => String(input).endsWith("/seasons") ? new Response("offline", { status: 503 }) : ok([{ season: 1, number: 2, name: "Two" }]));
    expect(await partial.guide("42")).toEqual({ seasons: [], episodes: [{ season: 1, number: 2, name: "Two" }] });
    await expect(createTvmazeProvider(async () => new Response("offline", { status: 503 })).guide("42")).rejects.toThrow("could not be loaded");
    await expect(partial.guide("../../bad")).rejects.toThrow("Invalid TVmaze show ID");
  });
  test("rejects malformed identity, redirects, wrong hosts and oversized streamed payloads", async () => {
    await expect(createTvmazeProvider(async () => ok([{ show: show(42, { url: "https://evil.example/shows/42/wrong" }) }])).search("x")).rejects.toThrow("canonical URL");
    await expect(createTvmazeProvider(async () => ok([{ show: show(42, { url: "https://www.tvmaze.com/shows/42/valid?next=https://evil.example" }) }])).search("x")).rejects.toThrow("canonical URL");
    await expect(createTvmazeProvider(async () => ok([{ show: show(42, { url: "https://www.tvmaze.com:444/shows/42/valid" }) }])).search("x")).rejects.toThrow("canonical URL");
    await expect(createTvmazeProvider(async () => new Response(null, { status: 302, headers: { location: "https://evil.example" } })).search("x")).rejects.toThrow("redirects");
    await expect(createTvmazeProvider(async input => { expect(String(input)).toContain("https://api.tvmaze.com/"); return ok([]); }).search("x")).resolves.toEqual([]);
    const oversized = new Response(new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(1_000_001)); controller.close(); } }));
    await expect(createTvmazeProvider(async () => oversized).search("x")).rejects.toThrow("size limit");
  });
});

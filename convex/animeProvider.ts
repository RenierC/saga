import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { action, internalAction } from "./_generated/server";
import { present } from "./shared/present";

const BASE = "https://kitsu.io/api/edge";
const ID = /^[0-9]{1,20}$/;
const MAX_BYTES = 1_000_000;
type Fetcher = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
type Details = { description: string | null; totalEpisodes: number | null; animeType: string | null; airingStatus: string | null; rating: number | null };
export type AnimeCandidate = { id: string; title: string; year: number | null; canonicalUrl: string; posterUrl?: string; details: Details };
const record = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown, max = 500): string | null => typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null;
function image(v: unknown): string | undefined {
  if (typeof v !== "string" || v.length > 2000) return;
  try { const u = new URL(v); return u.protocol === "https:" && !u.username && !u.password ? v : undefined; } catch { return; }
}
/** Kitsu's `averageRating` is a percentage string such as "82.5"; the app shows 0–10. */
function kitsuRating(value: unknown): number | null {
  const percent = typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(percent) && percent > 0 && percent <= 100 ? Math.round(percent) / 10 : null;
}
function normalize(value: unknown): AnimeCandidate {
  if (!record(value) || value.type !== "anime" || typeof value.id !== "string" || !ID.test(value.id) || !record(value.attributes)) throw new Error("Kitsu returned an invalid anime record");
  const a = value.attributes; const titles = record(a.titles) ? a.titles : {};
  const title = text(a.canonicalTitle) ?? text(titles.en) ?? text(titles.en_jp);
  if (!title) throw new Error("Kitsu anime record has no title");
  const year = typeof a.startDate === "string" && /^\d{4}/.test(a.startDate) ? Number(a.startDate.slice(0, 4)) : null;
  const poster = record(a.posterImage) ? a.posterImage : {};
  const posterUrl = image(poster.original) ?? image(poster.large) ?? image(poster.medium) ?? image(poster.small);
  const totalEpisodes = typeof a.episodeCount === "number" && Number.isSafeInteger(a.episodeCount) && a.episodeCount >= 0 && a.episodeCount <= 10_000 ? a.episodeCount : null;
  return { id: value.id, title, year: year !== null && year >= 1 && year <= 9999 ? year : null, canonicalUrl: `https://kitsu.io/anime/${value.id}`, ...(posterUrl ? { posterUrl } : {}), details: { description: text(a.synopsis, 10_000), totalEpisodes, animeType: text(a.showType), airingStatus: text(a.status), rating: kitsuRating(a.averageRating) } };
}
async function request(fetcher: Fetcher, path: string): Promise<unknown> {
  let response: Response;
  try { response = await fetcher(`${BASE}${path}`, { signal: AbortSignal.timeout(8_000), redirect: "manual", headers: { accept: "application/vnd.api+json" } }); }
  catch (error) { if (error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError")) throw new Error("Kitsu request timed out"); throw new Error("Kitsu could not be reached"); }
  if (response.status >= 300 && response.status < 400) { await response.body?.cancel(); throw new Error("Kitsu redirects are not allowed"); }
  if (!response.ok) { await response.body?.cancel(); if (response.status === 404) return null; throw new Error(`Kitsu request failed (HTTP ${response.status})`); }
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_BYTES) { await response.body?.cancel(); throw new Error("Kitsu response exceeds size limit"); }
  const reader = response.body?.getReader(); if (!reader) throw new Error("Kitsu response body is missing");
  const chunks: Uint8Array[] = []; let size = 0;
  try { while (true) { const { done, value } = await reader.read(); if (done) break; size += value.byteLength; if (size > MAX_BYTES) { await reader.cancel(); throw new Error("Kitsu response exceeds size limit"); } chunks.push(value); } } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size); let offset = 0; for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try { return JSON.parse(new TextDecoder().decode(bytes)); } catch { throw new Error("Kitsu returned invalid JSON"); }
}
export function createKitsuProvider(fetcher: Fetcher = (input, init) => fetch(input, init)) {
  return {
    async search(input: string): Promise<AnimeCandidate[]> {
      const query = input.trim(); if (!query) return []; if (query.length > 120) throw new Error("Search text must be 120 characters or fewer");
      const params = new URLSearchParams({ "filter[text]": query, "page[limit]": "10" });
      const payload = await request(fetcher, `/anime?${params}`);
      if (!record(payload) || !Array.isArray(payload.data) || payload.data.length > 10) throw new Error("Kitsu returned an invalid search response");
      return payload.data.map(normalize);
    },
    async exact(id: string): Promise<AnimeCandidate | null> {
      if (!ID.test(id)) throw new Error("Invalid Kitsu anime ID");
      const payload = await request(fetcher, `/anime/${id}`); if (payload === null) return null;
      if (!record(payload) || !record(payload.data) || payload.data.id !== id) throw new Error("Kitsu anime identity mismatch");
      return normalize(payload.data);
    },
  };
}
const provider = createKitsuProvider();
export const search = action({ args: { text: v.string() }, handler: async (_ctx, { text }) => { try { return await provider.search(text); } catch (error) { throw new ConvexError(error instanceof Error ? error.message : "Kitsu search failed"); } } });
/** Scheduled once after a Kitsu anime is added; fills only empty fields. */
export const enrich = internalAction({ args: { id: v.id("items") }, handler: async (ctx, { id }) => {
  const source = await ctx.runQuery(internal.items.enrichTarget, { id });
  if (source?.provider !== "kitsu") return;
  const anime = await provider.exact(source.id);
  if (!anime) return;
  const { description, totalEpisodes, animeType, airingStatus, rating } = anime.details;
  await ctx.runMutation(internal.items.applyMetadata, { id, metadata: {
    ...present({ year: anime.year, description, coverUrl: anime.posterUrl }),
    details: { category: "anime", ...present({ totalEpisodes, format: animeType, airingStatus }) },
    ...(rating === null ? {} : { providerRating: { label: "Kitsu", value: rating } }),
  } });
} });

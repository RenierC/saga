import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { action } from "./_generated/server";
import { requireLocalAction } from "./policy";

export const TVMAZE = "https://api.tvmaze.com";
const TIMEOUT_MS = 5_000;
const MAX_BYTES = 1_000_000;
const ID = /^[1-9][0-9]{0,9}$/;
type Fetcher = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
type Details = { totalSeasons: number | null; totalEpisodes: number | null; network: string | null; showStatus: string | null; officialSite: string | null; tvmazeRating: number | null; description: string | null; genres: string[] };
type SearchRow = { id: string; title: string; year: number | null; canonicalUrl: string; posterUrl?: string; details: Details };
function record(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }
function text(value: unknown, max = 500): string | null { return typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null; }
function https(value: unknown): string | undefined { if (typeof value !== "string" || value.length > 2000) return; try { const u = new URL(value); return u.protocol === "https:" && !u.username && !u.password ? value : undefined; } catch { return; } }
function summary(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const clean = value.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ").replace(/<br\s*\/?>|<\/(?:p|div|li|h[1-6])\s*>/gi, " ").replace(/<[^>]*>/g, " ")
    .replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (_m, code: string) => {
      if (code[0] === "#") { const hex = code[1]?.toLowerCase() === "x"; const n = Number.parseInt(code.slice(hex ? 2 : 1), hex ? 16 : 10); return Number.isSafeInteger(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : " "; }
      return ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " } as Record<string, string>)[code.toLowerCase()] ?? " ";
    }).replace(/\s+/g, " ").trim();
  return clean ? clean.slice(0, 10_000) : null;
}
function canonicalShowUrl(value: unknown, id: string): string | null {
  if (typeof value !== "string" || value.length > 2000) return null;
  try { const u = new URL(value); return u.protocol === "https:" && u.hostname === "www.tvmaze.com" && !u.port && !u.username && !u.password && !u.search && !u.hash && new RegExp(`^/shows/${id}/[^/]+$`).test(u.pathname) ? value : null; } catch { return null; }
}
function showDetails(show: Record<string, unknown>): Details {
  const network = record(show.network) ? text(show.network.name) : null;
  const webChannel = record(show.webChannel) ? text(show.webChannel.name) : null;
  const rating = record(show.rating) && typeof show.rating.average === "number" && Number.isFinite(show.rating.average) && show.rating.average >= 0 && show.rating.average <= 10 ? show.rating.average : null;
  const genres = Array.isArray(show.genres) ? [...new Set(show.genres.flatMap(g => typeof g === "string" && g.trim() ? [g.trim().slice(0, 100)] : []))].slice(0, 50) : [];
  return { totalSeasons: null, totalEpisodes: null, network: network ?? webChannel, showStatus: text(show.status), officialSite: https(show.officialSite) ?? null, tvmazeRating: rating, description: summary(show.summary), genres };
}
async function boundedJson(fetcher: Fetcher, url: string): Promise<unknown> {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" || parsed.hostname !== "api.tvmaze.com" || parsed.username || parsed.password) throw new Error("TVmaze request host is not allowed");
  let response: Response;
  try { response = await fetcher(url, { signal: AbortSignal.timeout(TIMEOUT_MS), redirect: "manual", headers: { accept: "application/json" } }); }
  catch (error) { if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) throw new Error("TVmaze request timed out"); throw new Error("TVmaze could not be reached"); }
  if (response.status >= 300 && response.status < 400) { await response.body?.cancel(); throw new Error("TVmaze redirects are not allowed"); }
  if (!response.ok) { await response.body?.cancel(); if (response.status === 404) return null; throw new Error(`TVmaze request failed (HTTP ${response.status})`); }
  const declared = Number(response.headers.get("content-length")); if (Number.isFinite(declared) && declared > MAX_BYTES) { await response.body?.cancel(); throw new Error("TVmaze response exceeds size limit"); }
  const reader = response.body?.getReader(); if (!reader) throw new Error("TVmaze response body is missing");
  const chunks: Uint8Array[] = []; let size = 0;
  try { while (true) { const { done, value } = await reader.read(); if (done) break; size += value.byteLength; if (size > MAX_BYTES) { await reader.cancel(); throw new Error("TVmaze response exceeds size limit"); } chunks.push(value); } } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size); let at = 0; for (const chunk of chunks) { bytes.set(chunk, at); at += chunk.byteLength; }
  try { return JSON.parse(new TextDecoder().decode(bytes)); } catch { throw new Error("TVmaze returned invalid JSON"); }
}
function normalizeShow(value: unknown): SearchRow {
  if (!record(value) || !ID.test(String(value.id)) || typeof value.name !== "string" || !value.name.trim()) throw new Error("TVmaze returned an invalid show candidate");
  const id = String(value.id); const canonicalUrl = canonicalShowUrl(value.url, id); if (!canonicalUrl) throw new Error("TVmaze show identity did not match its canonical URL");
  let year: number | null = null;
  if (value.premiered != null) { if (typeof value.premiered !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value.premiered)) throw new Error("TVmaze returned an invalid premiere date"); const n = Number(value.premiered.slice(0, 4)); if (n >= 1800 && n <= 2100) year = n; }
  const image = record(value.image) ? value.image : null;
  return { id, title: value.name.trim().slice(0, 500), year, canonicalUrl, ...(https(image?.original) || https(image?.medium) ? { posterUrl: https(image?.original) ?? https(image?.medium)! } : {}), details: showDetails(value) };
}
function seasons(value: unknown) {
  if (!Array.isArray(value)) throw new Error("TVmaze returned an invalid seasons response");
  const rows = value.map(row => {
    if (!record(row) || !Number.isSafeInteger(row.number) || Number(row.number) < 0 || Number(row.number) > 10_000 || (row.episodeOrder != null && (!Number.isSafeInteger(row.episodeOrder) || Number(row.episodeOrder) < 1 || Number(row.episodeOrder) > 10_000))) throw new Error("TVmaze returned an invalid season");
    return { season: row.number as number, episodeOrder: (row.episodeOrder as number | null | undefined) ?? null };
  }).filter(row => row.season > 0);
  if (new Set(rows.map(row => row.season)).size !== rows.length) throw new Error("TVmaze returned duplicate seasons");
  return rows;
}
function episodes(value: unknown) {
  if (!Array.isArray(value)) throw new Error("TVmaze returned an invalid episodes response");
  const rows = value.map(row => {
    if (!record(row) || !Number.isSafeInteger(row.season) || Number(row.season) < 1 || Number(row.season) > 10_000 || !Number.isSafeInteger(row.number) || Number(row.number) < 1 || Number(row.number) > 10_000 || typeof row.name !== "string") throw new Error("TVmaze returned an invalid episode");
    return { season: row.season as number, number: row.number as number, name: row.name.slice(0, 500) };
  });
  return rows;
}
export function createTvmazeProvider(fetcher: Fetcher = (input, init) => fetch(input, init)) {
  return {
    async search(textValue: string): Promise<SearchRow[]> {
      const text = textValue.trim(); if (!text) return []; if (text.length > 120) throw new Error("Search text must be 120 characters or fewer");
      const payload = await boundedJson(fetcher, `${TVMAZE}/search/shows?${new URLSearchParams({ q: text })}`);
      if (!Array.isArray(payload)) throw new Error("TVmaze returned an invalid search response");
      if (payload.length > 100 || payload.some(row => !record(row) || !record(row.show))) throw new Error("TVmaze returned an invalid search candidate");
      return payload.slice(0, 8).map(row => normalizeShow((row as Record<string, unknown>).show));
    },
    async guide(rawId: string) {
      if (!ID.test(rawId)) throw new Error("Invalid TVmaze show ID");
      const [seasonResult, episodeResult] = await Promise.allSettled([
        boundedJson(fetcher, `${TVMAZE}/shows/${rawId}/seasons`).then(seasons), boundedJson(fetcher, `${TVMAZE}/shows/${rawId}/episodes`).then(episodes),
      ]);
      if (seasonResult.status === "rejected" && episodeResult.status === "rejected") throw new Error("TVmaze guide could not be loaded");
      return { seasons: seasonResult.status === "fulfilled" ? seasonResult.value : [], episodes: episodeResult.status === "fulfilled" ? episodeResult.value : [] };
    },
    async enrich(rawId: string): Promise<SearchRow | null> {
      if (!ID.test(rawId)) throw new Error("Invalid TVmaze show ID");
      const show = await boundedJson(fetcher, `${TVMAZE}/shows/${rawId}`);
      if (show === null) return null;
      if (!record(show) || String(show.id) !== rawId) throw new Error("TVmaze show identity mismatch");
      return normalizeShow(show);
    },
  };
}
const provider = createTvmazeProvider();
export const search = action({ args: { text: v.string() }, handler: async (ctx, { text }) => { await requireLocalAction(ctx); try { return await provider.search(text); } catch (error) { throw new ConvexError(error instanceof Error ? error.message : "TVmaze search failed"); } } });
export const guide = action({ args: { id: v.string() }, handler: async (ctx, { id }) => { await requireLocalAction(ctx); try { return await provider.guide(id); } catch (error) { throw new ConvexError(error instanceof Error ? error.message : "TVmaze guide failed"); } } });
export const enrich = action({ args: { id: v.id("items") }, handler: async (ctx, { id }): Promise<{ enriched: true; id: string } | { stale: true } | { absent: true } | null> => {
  const target = await ctx.runQuery(internal.series.enrichmentTarget, { id }); if (!target) return null;
  let selected: SearchRow | null; try { selected = await provider.enrich(target.providerId); } catch (error) { throw new ConvexError(error instanceof Error ? error.message : "TVmaze details failed"); }
  if (!selected) return { absent: true };
  const applied: boolean = await ctx.runMutation(internal.series.applyEnrichment, { id, providerId: target.providerId, revision: target.revision, coverRevision: target.coverRevision, details: { ...selected.details, descriptionChecked: true, genresChecked: true }, year: selected.year, posterUrl: selected.posterUrl ?? null });
  return applied ? { enriched: true, id: selected.id } : { stale: true };
} });

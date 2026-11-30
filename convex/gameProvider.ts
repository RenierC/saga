import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { action } from "./_generated/server";
import { requireLocalAction } from "./policy";

const STORE = "https://store.steampowered.com";
const SEARCH_LIMIT = 8;
const MAX_BYTES = 1_000_000;
const TIMEOUT_MS = 5_000;
const PORTRAIT_HOST = "shared.akamai.steamstatic.com";
const PORTRAIT_MAX_BYTES = 65_536;
const APP_ID = /^[1-9][0-9]{0,9}$/;
type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;
export type SteamResult = { id: string; title: string; year: number | null; canonicalUrl: string; posterUrl?: string; platform: string | null; description: string | null; genres: string[] };
function record(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }
async function json(fetcher: Fetcher, url: string): Promise<unknown> {
  const response = await fetcher(url, { signal: AbortSignal.timeout(TIMEOUT_MS), redirect: "manual", headers: { accept: "application/json" } });
  if (response.status >= 300 && response.status < 400) throw new Error("Steam redirects are not allowed");
  if (!response.ok) throw new Error(`Steam request failed (HTTP ${response.status})`);
  const size = Number(response.headers.get("content-length")); if (Number.isFinite(size) && size > MAX_BYTES) throw new Error("Steam response exceeds size limit");
  const bytes = await boundedBody(response, MAX_BYTES);
  try { return JSON.parse(new TextDecoder().decode(bytes)); } catch { throw new Error("Steam returned invalid JSON"); }
}
async function boundedBody(response: Response, limit: number): Promise<Uint8Array> {
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader(); const chunks: Uint8Array[] = []; let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read(); if (done) break;
      size += value.byteLength; if (size > limit) { await reader.cancel(); throw new Error("Steam response exceeds size limit"); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const result = new Uint8Array(size); let offset = 0; for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.byteLength; } return result;
}
function safeHttps(value: unknown): string | undefined { if (typeof value !== "string" || value.length > 2000) return; try { const u = new URL(value); return u.protocol === "https:" && !u.username && !u.password ? value : undefined; } catch { return; } }
function yearOf(value: unknown): number | null { if (!record(value) || typeof value.date !== "string") return null; const m = /\b(18|19|20|21)\d{2}\b/.exec(value.date); return m ? Number(m[0]) : null; }
function confirmedNonGame(id: string, value: unknown): boolean {
  return record(value) && value.steam_appid === Number(id) && typeof value.type === "string" && value.type !== "game" && typeof value.name === "string" && !!value.name.trim();
}
function normalizeGame(id: string, value: unknown): SteamResult | null {
  if (!record(value) || value.type !== "game" || value.steam_appid !== Number(id) || typeof value.name !== "string" || !value.name.trim()) return null;
  const platforms = record(value.platforms) ? value.platforms : null;
  const platform = platforms ? ["windows", "mac", "linux"].filter(key => platforms[key] === true).join(", ") || null : null;
  const descriptionSource = typeof value.short_description === "string" && value.short_description.trim() ? value.short_description : typeof value.about_the_game === "string" ? value.about_the_game : "";
  const description = descriptionSource.replace(/<[^>]*>/g, " ").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/\s+/g, " ").trim().slice(0, 10_000) || null;
  const genres = Array.isArray(value.genres) ? value.genres.slice(0, 50).flatMap(g => record(g) && typeof g.description === "string" && g.description.trim() ? [g.description.trim().slice(0, 100)] : []) : [];
  return { id, title: value.name.trim().slice(0, 500), year: yearOf(value.release_date), canonicalUrl: `${STORE}/app/${id}/`, ...(safeHttps(value.header_image) ? { posterUrl: safeHttps(value.header_image)! } : {}), platform, description, genres };
}

/** A real bounded Steam adapter with injected fetch for hermetic fixture tests. */
export function createSteamProvider(fetcher: Fetcher = (url, init) => fetch(url, init)) {
  const provider = {
    async search(text: string): Promise<SteamResult[]> {
      const query = text.trim(); if (!query) return []; if (query.length > 120) throw new Error("Search text must be 120 characters or fewer");
      const payload = await json(fetcher, `${STORE}/api/storesearch/?${new URLSearchParams({ term: query, cc: "US", l: "english" })}`);
      if (!record(payload) || !Array.isArray(payload.items)) throw new Error("Steam returned an invalid search response");
      const candidates = payload.items.slice(0, 50);
      if (candidates.some(row => !record(row) || !Number.isSafeInteger(row.id) || Number(row.id) <= 0 || typeof row.type !== "string" || typeof row.name !== "string")) throw new Error("Steam returned an invalid game candidate");
      const results: SteamResult[] = [];
      for (const candidate of candidates.filter((row): row is Record<string, unknown> => record(row) && row.type === "app").slice(0, SEARCH_LIMIT) as Array<{ id: number }>) {
        const id = String(candidate.id); const detail = await json(fetcher, `${STORE}/api/appdetails?${new URLSearchParams({ appids: id, cc: "US", l: "en" })}`);
        if (!record(detail) || !record(detail[id]) || typeof detail[id].success !== "boolean") throw new Error("Steam returned invalid game details");
        if (detail[id].success) {
          if (confirmedNonGame(id, detail[id].data)) continue;
          const game = normalizeGame(id, detail[id].data); if (!game) throw new Error("Steam game identity did not match the selected result");
          results.push(game);
        }
        if (results.length >= 5) break;
      }
      // Prefer Steam's vertical art so the gallery card fits; the wide header stays as the fallback.
      return await Promise.all(results.map(async game => {
        const portrait = await provider.fetchPortrait(game.id).catch(() => null);
        return portrait ? { ...game, posterUrl: portrait.url } : game;
      }));
    },
    async getById(rawId: string): Promise<SteamResult | null> {
      if (!APP_ID.test(rawId)) throw new Error("Invalid Steam app ID");
      const payload = await json(fetcher, `${STORE}/api/appdetails?${new URLSearchParams({ appids: rawId, cc: "US", l: "en" })}`);
      if (!record(payload) || !record(payload[rawId]) || typeof payload[rawId].success !== "boolean") throw new Error("Steam returned invalid game details");
      if (!payload[rawId].success) return null;
      if (confirmedNonGame(rawId, payload[rawId].data)) return null;
      const game = normalizeGame(rawId, payload[rawId].data); if (!game) throw new Error("Steam game identity did not match the selected ID"); return game;
    },
    async fetchPortrait(rawId: string): Promise<{ url: string } | null> {
      if (!APP_ID.test(rawId)) throw new Error("Invalid Steam app ID");
      const url = `https://${PORTRAIT_HOST}/store_item_assets/steam/apps/${rawId}/library_600x900.jpg`;
      const response = await fetcher(url, { signal: AbortSignal.timeout(TIMEOUT_MS), redirect: "manual", headers: { Range: `bytes=0-${PORTRAIT_MAX_BYTES - 1}` } });
      if (response.status === 404 || response.status === 410) return null;
      if (response.status < 200 || response.status >= 300) throw new Error(`Steam portrait request failed (HTTP ${response.status})`);
      if (!response.headers.get("content-type")?.toLowerCase().startsWith("image/")) throw new Error("Steam portrait response is not an image");
      const bytes = await boundedBody(response, PORTRAIT_MAX_BYTES); if (!bytes.length) throw new Error("Steam portrait exceeded its byte limit");
      const mime = response.headers.get("content-type")?.split(";",1)[0].toLowerCase();
      let width = 0, height = 0;
      if (mime === "image/jpeg" && bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
        let at=2; while(at+4<=bytes.length){ if(bytes[at++]!==0xff)throw new Error("Invalid Steam portrait JPEG"); while(at<bytes.length&&bytes[at]===0xff)at++; const marker=bytes[at++]; if(marker===0xda||marker===0xd9)break; if(marker===0x01||marker>=0xd0&&marker<=0xd7)continue; const len=bytes[at]*256+bytes[at+1]; if(len<2||at+len>bytes.length)throw new Error("Invalid Steam portrait JPEG"); if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)){if(len<7)throw new Error("Invalid Steam portrait JPEG");height=bytes[at+3]*256+bytes[at+4];width=bytes[at+5]*256+bytes[at+6];break} at+=len }
      } else if(mime === "image/png" && bytes.length >= 33 && [137,80,78,71,13,10,26,10].every((b,i)=>bytes[i]===b) && bytes[12]===73&&bytes[13]===72&&bytes[14]===68&&bytes[15]===82){const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);width=v.getUint32(16);height=v.getUint32(20)}
      if (!width || !height || width > 4096 || height > 4096) throw new Error("Steam portrait dimensions are invalid");
      if (width >= height || width / height > .9) return null;
      return { url };
    },
  };
  return provider;
}

const steam = createSteamProvider();
export const search = action({ args: { text: v.string() }, handler: async (ctx, { text }) => { await requireLocalAction(ctx); try { return await steam.search(text); } catch (error) { throw new ConvexError(error instanceof Error ? error.message : "Steam search failed"); } } });
export const enrich = action({ args: { id: v.id("items") }, handler: async (ctx, { id }) => {
  const target: { providerId: string; revision: number; coverRevision: number } | null = await ctx.runQuery(internal.games.enrichmentTarget, { id }); if (!target) return null;
  let game: SteamResult | null; try { game = await steam.getById(target.providerId); } catch (error) { throw new ConvexError(error instanceof Error ? error.message : "Steam details failed"); }
  if (!game) return { absent: true };
  let portrait: { url: string } | null = null; let portraitChecked: boolean | undefined;
  try { portrait = await steam.fetchPortrait(target.providerId); portraitChecked = true } catch { /* Keep absence unchecked so the same selected game can retry. */ }
  await ctx.runMutation(internal.games.applyEnrichment, { id, providerId: target.providerId, revision: target.revision, coverRevision: target.coverRevision, details: { platform: game.platform, description: game.description, genres: game.genres, descriptionChecked: true, genresChecked: true, ...(portraitChecked === undefined ? {} : { steamPortraitChecked: true }) }, year: game.year, posterUrl: portrait?.url ?? game.posterUrl ?? null }); return { enriched: true, portrait: portrait ? "ready" : portraitChecked ? "absent" : "retryable_failure" };
} });

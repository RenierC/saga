import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { action } from "./_generated/server";

import { requireLocalAction } from "./policy";

export const CINEMETA_HOST = "https://v3-cinemeta.strem.io";
export const CINEMETA_TIMEOUT_MS = 5_000;
export const CINEMETA_RESULT_LIMIT = 8;
const MAX_QUERY_LENGTH = 200;
const MAX_RESPONSE_BYTES = 1_000_000;
const MAX_ACTIVE_REQUESTS = 2;
const MAX_WAITERS = 16;
const MAX_CACHE_ENTRIES = 64;
const CACHE_TTL_MS = 30 * 60_000;
const IMDB_ID = /^tt[0-9]{7,10}$/;

type Fetcher = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
type MovieDetails = {
  id: string; type: "movie"; name: string; year?: number | string | null; releaseInfo?: unknown;
  poster?: string | null; description?: string | null; runtime?: string | null;
  imdbRating?: number | string | null; genres?: string[] | null; director?: string[] | string | null;
};
export type MovieSearchResult = { id: string; title: string; year: number | null; posterUrl?: string };
export type MovieEnrichment = {
  year?: number; runtime?: number; director?: string; plot?: string; genres?: string[]; imdbRating?: number; posterUrl?: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function movie(value: unknown): value is MovieDetails {
  return isRecord(value) && typeof value.id === "string" && IMDB_ID.test(value.id)
    && value.type === "movie" && typeof value.name === "string" && value.name.trim().length > 0
    && (value.year == null || typeof value.year === "number" || typeof value.year === "string")
    && (value.releaseInfo == null || typeof value.releaseInfo === "string")
    && ["poster", "description", "runtime"].every(key => value[key] == null || typeof value[key] === "string")
    && (value.imdbRating == null || typeof value.imdbRating === "number" || typeof value.imdbRating === "string")
    && (value.genres == null || (Array.isArray(value.genres) && value.genres.every(item => typeof item === "string")))
    && (value.director == null || typeof value.director === "string" || (Array.isArray(value.director) && value.director.every(item => typeof item === "string")));
}
// Match the inherited adapter exactly: releaseInfo, when present, is authoritative.
function normalizedYear(meta: MovieDetails): number | null {
  if (meta.releaseInfo !== undefined) {
    if (typeof meta.releaseInfo !== "string") return null;
    const match = /^\s*(\d{4})\s*$/.exec(meta.releaseInfo);
    if (!match) return null;
    const year = Number(match[1]);
    return year >= 1800 && year <= 2100 ? year : null;
  }
  return typeof meta.year === "number" && Number.isInteger(meta.year) && meta.year >= 1800 && meta.year <= 2100 ? meta.year : null;
}
function posterUrl(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 2000) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? value : undefined;
  } catch { return undefined; }
}
function normalizeGenres(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const aliases = new Map([["sci-fi", "Science Fiction"], ["sci fi", "Science Fiction"], ["science-fiction", "Science Fiction"], ["science fiction", "Science Fiction"]]);
  const result: string[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    if (typeof entry !== "string") continue;
    const label = entry.trim();
    if (!label) continue;
    const normalized = aliases.get(label.toLocaleLowerCase()) ?? label;
    const key = normalized.toLocaleLowerCase();
    if (!seen.has(key)) { seen.add(key); result.push(normalized); }
  }
  return result;
}
function normalizedEnrichment(meta: MovieDetails): MovieEnrichment {
  const runtimeMatch = typeof meta.runtime === "string" ? /^\s*(\d+)\s*(?:min|minutes)\s*$/i.exec(meta.runtime) : null;
  const runtime = runtimeMatch ? Number(runtimeMatch[1]) : null;
  const ratingText = typeof meta.imdbRating === "string" && /^\s*(?:\d+(?:\.\d+)?|\.\d+)\s*$/.test(meta.imdbRating) ? meta.imdbRating.trim() : null;
  const rating = typeof meta.imdbRating === "number" ? meta.imdbRating : ratingText === null ? NaN : Number(ratingText);
  const directors = Array.isArray(meta.director) ? meta.director.join(", ") : meta.director;
  const genres = normalizeGenres(meta.genres);
  const description = typeof meta.description === "string" && meta.description.trim() ? meta.description : undefined;
  const year = normalizedYear(meta);
  return {
    ...(year !== null ? { year } : {}),
    ...(runtime !== null && Number.isSafeInteger(runtime) && runtime > 0 && runtime <= 1000 ? { runtime } : {}),
    ...(directors ? { director: directors } : {}),
    ...(description ? { plot: description } : {}),
    ...(genres.length ? { genres } : {}),
    ...(Number.isFinite(rating) && rating >= 0 && rating <= 10 ? { imdbRating: rating } : {}),
    ...(posterUrl(meta.poster) ? { posterUrl: posterUrl(meta.poster)! } : {}),
  };
}

/** Adapter seam: deterministic fixtures inject HTTP; production uses global fetch. */
export function createCinemetaProvider(fetcher: Fetcher = fetch) {
  const cache = new Map<string, { expires: number; value: unknown }>();
  const inflight = new Map<string, Promise<unknown>>();
  let active = 0;
  let cooldownUntil = 0;
  const waiters: Array<() => void> = [];

  async function acquire(): Promise<() => void> {
    if (Date.now() < cooldownUntil) throw new Error("Cinemeta provider cooldown is active");
    if (active < MAX_ACTIVE_REQUESTS) { active++; return release; }
    if (waiters.length >= MAX_WAITERS) throw new Error("Cinemeta request queue is full");
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        const index = waiters.indexOf(activate);
        if (index >= 0) waiters.splice(index, 1);
        reject(new Error("Cinemeta request queue wait timed out"));
      }, CINEMETA_TIMEOUT_MS);
      const activate = () => {
        if (settled) return;
        settled = true; clearTimeout(timer);
        if (Date.now() < cooldownUntil) { release(); reject(new Error("Cinemeta provider cooldown is active")); return; }
        resolve();
      };
      waiters.push(activate);
    });
    return release;
  }
  function release() {
    const next = waiters.shift();
    if (next) next(); else active--;
  }
  async function request(key: string, url: string): Promise<unknown> {
    const cached = cache.get(key);
    if (cached && cached.expires > Date.now()) return cached.value;
    if (cached) cache.delete(key);
    const pending = inflight.get(key);
    if (pending) return pending;
    const operation = (async () => {
      const releaseSlot = await acquire();
      try {
        let response: Response;
        try {
          response = await fetcher(url, { signal: AbortSignal.timeout(CINEMETA_TIMEOUT_MS), redirect: "manual", headers: { accept: "application/json" } });
        } catch (error) {
          if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) throw new Error("Cinemeta request timed out");
          throw new Error("Cinemeta could not be reached");
        }
        if (response.status === 429 || response.status === 503) {
          const header = response.headers.get("retry-after");
          const numeric = header && /^\d+(?:\.\d+)?$/.test(header) ? Number(header) * 1000 : NaN;
          const date = header ? Date.parse(header) - Date.now() : NaN;
          cooldownUntil = Math.max(cooldownUntil, Date.now() + (Number.isFinite(numeric) ? numeric : Number.isFinite(date) ? Math.max(0, date) : 2_000));
        }
        if (response.status >= 300 && response.status < 400) { await response.body?.cancel(); throw new Error("Cinemeta redirects are not allowed"); }
        if (!response.ok) { await response.body?.cancel(); throw new Error(`Cinemeta request failed (HTTP ${response.status})`); }
        const declared = Number(response.headers.get("content-length"));
        if (Number.isFinite(declared) && declared > MAX_RESPONSE_BYTES) { await response.body?.cancel(); throw new Error("Cinemeta response exceeds size limit"); }
        const reader = response.body?.getReader();
        if (!reader) throw new Error("Cinemeta response body is missing");
        const chunks: Uint8Array[] = []; let size = 0;
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > MAX_RESPONSE_BYTES) { await reader.cancel(); throw new Error("Cinemeta response exceeds size limit"); }
            chunks.push(value);
          }
        } finally { reader.releaseLock(); }
        const bytes = new Uint8Array(size); let offset = 0;
        for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
        let payload: unknown;
        try { payload = JSON.parse(new TextDecoder().decode(bytes)); } catch { throw new Error("Cinemeta returned invalid JSON"); }
        cache.set(key, { expires: Date.now() + CACHE_TTL_MS, value: payload });
        while (cache.size > MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value!);
        return payload;
      } finally { releaseSlot(); }
    })().finally(() => inflight.delete(key));
    inflight.set(key, operation);
    return operation;
  }

  return {
    async search(text: string): Promise<MovieSearchResult[]> {
      if (typeof text !== "string") throw new Error("Search text must be a string");
      const query = text.trim();
      if (!query) return [];
      if (query.length > MAX_QUERY_LENGTH) throw new Error("Search text must be 200 characters or fewer");
      const key = `search:${query.toLocaleLowerCase()}`;
      const payload = await request(key, `${CINEMETA_HOST}/catalog/movie/top/search=${encodeURIComponent(query)}.json`);
      try {
        if (!isRecord(payload) || !Array.isArray(payload.metas)) throw new Error("Cinemeta returned an invalid search response");
        if (payload.metas.some(value => !isRecord(value) || typeof value.id !== "string" || !IMDB_ID.test(value.id)
          || typeof value.type !== "string" || typeof value.name !== "string" || !value.name.trim()
          || !movie({ ...value, type: "movie" }))) throw new Error("Cinemeta returned an invalid movie candidate");
        return payload.metas.filter(movie).slice(0, CINEMETA_RESULT_LIMIT)
          .map(meta => ({ id: meta.id, title: meta.name, year: normalizedYear(meta), ...(posterUrl(meta.poster) ? { posterUrl: posterUrl(meta.poster)! } : {}) }));
      } catch (error) { cache.delete(key); throw error; }
    },
    async enrich(id: string): Promise<MovieEnrichment> {
      if (!IMDB_ID.test(id)) throw new Error("Invalid IMDb movie ID");
      const key = `detail:${id}`;
      const payload = await request(key, `${CINEMETA_HOST}/meta/movie/${encodeURIComponent(id)}.json`);
      try {
        if (!isRecord(payload) || !movie(payload.meta)) throw new Error("Cinemeta returned invalid movie details");
        if (payload.meta.id !== id) throw new Error("Cinemeta movie identity mismatch");
        return normalizedEnrichment(payload.meta);
      } catch (error) { cache.delete(key); throw error; }
    },
  };
}

// Warm-instance state is process-local: it is not shared across workers or restarts.
const provider = createCinemetaProvider();
export const search = action({ args: { text: v.string() }, handler: async (ctx, { text }) => {
  await requireLocalAction(ctx);
  try { return await provider.search(text); }
  catch (error) { throw new ConvexError(error instanceof Error ? error.message : "Cinemeta search could not complete"); }
} });
export const enrich = action({ args: { id: v.id("items") }, handler: async (ctx, { id }) => {
  const target: { providerId: string; revision: number } | null = await ctx.runQuery(internal.movies.enrichmentTarget, { id });
  if (!target) return null;
  if (!IMDB_ID.test(target.providerId)) throw new Error("Invalid stored IMDb movie ID");
  let details: MovieEnrichment;
  try { details = await provider.enrich(target.providerId); }
  catch (error) { throw new ConvexError(error instanceof Error ? error.message : "Cinemeta details could not load"); }
  const { posterUrl, ...metadata } = details;
  await ctx.runMutation(internal.movies.applyEnrichment, { id, providerId: target.providerId, revision: target.revision, details: metadata, ...(posterUrl ? { posterUrl } : {}) });
  return details;
} });

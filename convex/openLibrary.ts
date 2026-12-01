import { ConvexError, v } from "convex/values";
import { action } from "./_generated/server";

export const OPEN_LIBRARY_SEARCH_URL = "https://openlibrary.org/search.json";
export const OPEN_LIBRARY_TIMEOUT_MS = 5_000;
export const OPEN_LIBRARY_RESULT_LIMIT = 10;
const MAX_QUERY_LENGTH = 120;
export type OpenLibraryFetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export type OpenLibraryBook = {
  provider: "openlibrary";
  id: string;
  title: string;
  author: string;
  summary: string;
  canonicalUrl: string;
  publishedYear?: number;
  coverId?: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function textList(value: unknown, field: string): string[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value) || value.some(item => typeof item !== "string")) {
    throw new Error(`Open Library returned invalid ${field} data.`);
  }
  return value as string[];
}

function mapDoc(value: unknown): OpenLibraryBook {
  if (!isRecord(value)) throw new Error("Open Library returned an invalid book result.");
  const key = value.key;
  const title = value.title;
  if (typeof key !== "string" || (!/^\/?works\/OL\d+W$/.test(key) && !/^OL\d+W$/.test(key))) {
    throw new Error("Open Library returned an invalid work identifier.");
  }
  if (typeof title !== "string" || !title.trim() || title.length > 500) {
    throw new Error("Open Library returned an invalid book title.");
  }
  const authors = textList(value.author_name, "author");
  const sentences = textList(value.first_sentence, "summary");
  const publishedYear = value.first_publish_year;
  const coverId = value.cover_i;
  if (publishedYear !== undefined && publishedYear !== null &&
    (typeof publishedYear !== "number" || !Number.isInteger(publishedYear) || publishedYear < 1 || publishedYear > 9999)) {
    throw new Error("Open Library returned an invalid publication year.");
  }
  if (coverId !== undefined && coverId !== null && (typeof coverId !== "number" || !Number.isSafeInteger(coverId) || coverId <= 0)) {
    throw new Error("Open Library returned an invalid cover identifier.");
  }
  const workId = key.startsWith("/works/") ? key : key.startsWith("works/") ? `/${key}` : `/works/${key}`;
  return {
    provider: "openlibrary",
    id: workId,
    title: title.trim(),
    author: authors?.join(", ") ?? "",
    summary: sentences?.[0]?.trim().slice(0, 500) ?? "",
    canonicalUrl: `https://openlibrary.org${workId}`,
    ...(typeof publishedYear === "number" ? { publishedYear } : {}),
    ...(typeof coverId === "number" ? { coverId: String(coverId) } : {}),
  };
}

export async function searchOpenLibrary(
  input: { query: string },
  fetcher: OpenLibraryFetch = fetch,
): Promise<OpenLibraryBook[]> {
  if (typeof input.query !== "string") throw new Error("Enter a book title to search Open Library.");
  const query = input.query.trim();
  if (!query) return [];
  if (query.length > MAX_QUERY_LENGTH) throw new Error(`Search text must be ${MAX_QUERY_LENGTH} characters or fewer.`);

  const url = new URL(OPEN_LIBRARY_SEARCH_URL);
  url.searchParams.set("q", query);
  url.searchParams.set("fields", "key,title,author_name,first_publish_year,first_sentence,cover_i");
  url.searchParams.set("limit", String(OPEN_LIBRARY_RESULT_LIMIT));

  let response: Response;
  try {
    response = await fetcher(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": "Saga local Books experiment (human book lookup)",
      },
      signal: AbortSignal.timeout(OPEN_LIBRARY_TIMEOUT_MS),
    });
  } catch (cause) {
    if (cause instanceof Error && (cause.name === "TimeoutError" || cause.name === "AbortError")) {
      throw new Error("Open Library search timed out. Try again.");
    }
    throw new Error("Open Library could not be reached. Check your connection and try again.");
  }
  if (!response.ok) throw new Error(`Open Library search failed (HTTP ${response.status}). Try again later.`);

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error("Open Library returned an unreadable response. Try again later.");
  }
  if (!isRecord(payload) || !Array.isArray(payload.docs) || payload.docs.length > OPEN_LIBRARY_RESULT_LIMIT) {
    throw new Error("Open Library returned an invalid search response. Try again later.");
  }
  return payload.docs.map(mapDoc);
}

export const OPEN_LIBRARY_EDITION_TIMEOUT_MS = 5_000;
export const OPEN_LIBRARY_EDITION_MAX_BYTES = 1_000_000;
export const OPEN_LIBRARY_EDITION_MAX_REDIRECTS = 2;
const OPEN_LIBRARY_ORIGIN = "https://openlibrary.org";
const ISBN_ENDPOINT = `${OPEN_LIBRARY_ORIGIN}/isbn/`;

type OpenLibraryEditionErrorKind = "invalid" | "notfound" | "malformed" | "retryable";
export class OpenLibraryEditionError extends Error {
  constructor(readonly kind: OpenLibraryEditionErrorKind, message: string) {
    super(message);
    this.name = "OpenLibraryEditionError";
  }
}

/** Exact ISBN edition candidate. Provider text never populates personal notes. */
export type OpenLibraryEdition = {
  provider: "openlibrary";
  id: string;
  canonicalUrl: string;
  /** Canonical ISBN13 when this edition has a 978 ISBN13; otherwise validated supplied ISBN. */
  isbn: string;
  workId?: string;
  title: string;
  author?: string;
  pages?: number;
  publicationDate?: string;
  publisher?: string;
  languages?: string[];
  editionName?: string;
  description: string | null;
  coverId?: number;
  providerNotes: null;
};

function editionError(kind: OpenLibraryEditionErrorKind, message: string): never {
  throw new OpenLibraryEditionError(kind, message);
}

function normalizeUserIsbn(input: unknown): { input: string; equivalent13: string; is979: boolean } {
  if (typeof input !== "string" || !input || input.length > 32 || !/^[0-9X -]+$/.test(input) ||
    input.startsWith(" ") || input.endsWith(" ") || input.startsWith("-") || input.endsWith("-") || /[ -]{2}/.test(input)) {
    return editionError("invalid", "Enter a valid ISBN-10 or ISBN-13.");
  }
  const isbn = input.replace(/[ -]/g, "");
  if (/^\d{9}[\dX]$/.test(isbn)) {
    const sum = [...isbn].reduce((total, digit, index) => total + (digit === "X" ? 10 : Number(digit)) * (10 - index), 0);
    if (sum % 11 !== 0) return editionError("invalid", "Enter a valid ISBN-10 or ISBN-13.");
    const first12 = `978${isbn.slice(0, 9)}`;
    const check = (10 - [...first12].reduce((sum, digit, index) => sum + Number(digit) * (index % 2 === 0 ? 1 : 3), 0) % 10) % 10;
    return { input: isbn, equivalent13: `${first12}${check}`, is979: false };
  }
  if (/^\d{13}$/.test(isbn) && /^(?:978|979)/.test(isbn)) {
    const sum = [...isbn.slice(0, 12)].reduce((total, digit, index) => total + Number(digit) * (index % 2 === 0 ? 1 : 3), 0);
    if ((10 - sum % 10) % 10 !== Number(isbn[12])) return editionError("invalid", "Enter a valid ISBN-10 or ISBN-13.");
    return { input: isbn, equivalent13: isbn, is979: isbn.startsWith("979") };
  }
  return editionError("invalid", "Enter a valid ISBN-10 or ISBN-13.");
}

function canonicalReturnedIsbn(value: string, field: "isbn_10" | "isbn_13"): string {
  if (field === "isbn_10") {
    if (!/^\d{9}[\dX]$/.test(value)) return editionError("malformed", "Open Library returned malformed isbn_10 data.");
    try {
      return normalizeUserIsbn(value).equivalent13;
    } catch {
      return editionError("malformed", "Open Library returned malformed isbn_10 data.");
    }
  }
  if (!/^97[89]\d{10}$/.test(value)) return editionError("malformed", "Open Library returned malformed isbn_13 data.");
  const sum = [...value.slice(0, 12)].reduce((total, digit, index) => total + Number(digit) * (index % 2 === 0 ? 1 : 3), 0);
  if ((10 - sum % 10) % 10 !== Number(value[12])) return editionError("malformed", "Open Library returned malformed isbn_13 data.");
  return value;
}

function safeEditionRedirect(location: string, current: string): URL {
  if (/[\u0000-\u001f\u007f\\%]/.test(location)) {
    return editionError("malformed", "Open Library returned an invalid edition redirect.");
  }
  const absoluteMatch = /^https:\/\/([^/?#]*)(\/[^?#]*)?$/i.exec(location);
  const protocolRelativeMatch = /^\/\/([^/?#]*)(\/[^?#]*)?$/i.exec(location);
  const exactEditionPath = /^\/books\/OL\d+M\.json$/;
  const relativeMatch = /^\/?books\/OL\d+M\.json$/.test(location);
  if ((absoluteMatch && (absoluteMatch[1]?.toLowerCase() !== "openlibrary.org" || !exactEditionPath.test(absoluteMatch[2] ?? ""))) ||
    (protocolRelativeMatch && (protocolRelativeMatch[1]?.toLowerCase() !== "openlibrary.org" || !exactEditionPath.test(protocolRelativeMatch[2] ?? ""))) ||
    (!absoluteMatch && !protocolRelativeMatch && !relativeMatch)) {
    return editionError("malformed", "Open Library returned an unsafe edition redirect.");
  }
  let target: URL;
  try { target = new URL(location, current); } catch { return editionError("malformed", "Open Library returned an invalid edition redirect."); }
  if (target.protocol !== "https:" || target.hostname !== "openlibrary.org" || target.origin !== OPEN_LIBRARY_ORIGIN ||
    target.username || target.password || target.port || target.search || target.hash ||
    !/^\/books\/OL\d+M\.json$/.test(target.pathname)) {
    return editionError("malformed", "Open Library returned an unsafe edition redirect.");
  }
  return target;
}

async function readBoundedJson(response: Response): Promise<unknown> {
  const length = response.headers.get("content-length");
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > OPEN_LIBRARY_EDITION_MAX_BYTES)) {
    return editionError("malformed", "Open Library edition response exceeds size limit.");
  }
  if (!response.body) return editionError("malformed", "Open Library returned an empty edition response.");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  let exceeded = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > OPEN_LIBRARY_EDITION_MAX_BYTES) {
        exceeded = true;
        await reader.cancel();
        break;
      }
      chunks.push(value);
    }
  } catch {
    return editionError("retryable", "Open Library edition response could not be read. Try again.");
  }
  if (exceeded) return editionError("malformed", "Open Library edition response exceeds size limit.");
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try { return JSON.parse(new TextDecoder().decode(bytes)) as unknown; }
  catch { return editionError("malformed", "Open Library returned invalid edition JSON."); }
}

function optionalText(value: unknown, field: string, max = 500): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string" || value.length > max) return editionError("malformed", `Open Library returned invalid edition ${field}.`);
  const text = value.trim();
  return text || undefined;
}

function mapEdition(value: unknown, isbnInput: { input: string; equivalent13: string; is979: boolean }, expectedId: string): OpenLibraryEdition {
  if (!isRecord(value)) return editionError("malformed", "Open Library returned an invalid edition response.");
  const key = value.key;
  if (typeof key !== "string" || !/^\/books\/OL\d+M$/.test(key) || key !== expectedId) {
    return editionError("malformed", "Open Library returned a mismatched edition identifier.");
  }
  const isbn10 = value.isbn_10;
  const isbn13 = value.isbn_13;
  for (const [field, list] of [["isbn_10", isbn10], ["isbn_13", isbn13]] as const) {
    if (list !== undefined && list !== null && (!Array.isArray(list) || list.length > 50 || list.some(item => typeof item !== "string"))) {
      return editionError("malformed", `Open Library returned invalid ${field} data.`);
    }
  }
  const returned: string[] = [];
  for (const value of Array.isArray(isbn10) ? isbn10 : []) {
    returned.push(canonicalReturnedIsbn(value as string, "isbn_10"));
  }
  for (const value of Array.isArray(isbn13) ? isbn13 : []) {
    returned.push(canonicalReturnedIsbn(value as string, "isbn_13"));
  }
  if (!returned.includes(isbnInput.equivalent13)) return editionError("malformed", "Open Library edition does not contain the requested ISBN.");

  const title = optionalText(value.title, "title");
  if (!title) return editionError("malformed", "Open Library returned an invalid edition title.");
  const pages = value.number_of_pages;
  if (pages !== undefined && pages !== null && (typeof pages !== "number" || !Number.isInteger(pages) || pages <= 0 || pages > 100_000)) {
    return editionError("malformed", "Open Library returned invalid edition page count.");
  }
  let workId: string | undefined;
  if (value.works !== undefined && value.works !== null) {
    if (!Array.isArray(value.works) || value.works.length > 50) return editionError("malformed", "Open Library returned invalid related work data.");
    const ids = value.works.map(work => {
      if (!isRecord(work) || typeof work.key !== "string" || !/^\/works\/OL\d+W$/.test(work.key)) {
        return editionError("malformed", "Open Library returned invalid related work data.");
      }
      return work.key;
    });
    const distinct = [...new Set(ids)];
    if (distinct.length === 1) workId = distinct[0];
  }
  const descriptionValue = value.description;
  let description: string | null = null;
  if (descriptionValue !== undefined && descriptionValue !== null) {
    const raw = typeof descriptionValue === "string" ? descriptionValue :
      isRecord(descriptionValue) ? descriptionValue.value : undefined;
    if (typeof raw !== "string" || raw.length > 5_000) return editionError("malformed", "Open Library returned invalid edition description.");
    description = raw.trim();
  }
  let coverId: number | undefined;
  if (value.covers !== undefined && value.covers !== null) {
    if (!Array.isArray(value.covers) || value.covers.length > 50 || value.covers.some(id => typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0)) {
      return editionError("malformed", "Open Library returned invalid edition cover reference.");
    }
    coverId = value.covers[0];
  }
  const publishers = value.publishers;
  if (publishers !== undefined && publishers !== null && (!Array.isArray(publishers) || publishers.length > 50 || publishers.some(item => typeof item !== "string" || item.length > 300))) {
    return editionError("malformed", "Open Library returned invalid edition publisher data.");
  }
  const languagesValue = value.languages;
  if (languagesValue !== undefined && languagesValue !== null && (!Array.isArray(languagesValue) || languagesValue.length > 50 || languagesValue.some(item => !isRecord(item) || typeof item.key !== "string" || !/^\/languages\/[a-z]{3}$/.test(item.key)))) {
    return editionError("malformed", "Open Library returned invalid edition language data.");
  }
  const publicationDate = optionalText(value.publish_date, "publication date", 120);
  const editionName = optionalText(value.edition_name, "edition name", 300);
  const author = optionalText(value.by_statement, "author", 500);
  const canonicalIsbn = !isbnInput.is979 && returned.includes(isbnInput.equivalent13)
    ? isbnInput.equivalent13 : isbnInput.input;
  return {
    provider: "openlibrary", id: key, canonicalUrl: `${OPEN_LIBRARY_ORIGIN}${key}`, isbn: canonicalIsbn,
    ...(workId ? { workId } : {}), title, ...(author ? { author } : {}), ...(typeof pages === "number" ? { pages } : {}),
    ...(publicationDate ? { publicationDate } : {}),
    ...(Array.isArray(publishers) && publishers.length ? { publisher: publishers[0] as string } : {}),
    ...(Array.isArray(languagesValue) && languagesValue.length ? { languages: languagesValue.map(language => (language as { key: string }).key.slice("/languages/".length)) } : {}),
    ...(editionName ? { editionName } : {}), description, ...(coverId ? { coverId } : {}), providerNotes: null,
  };
}

/**
 * Resolve one exact edition, never a work-search fallback. Accepts a validated
 * ISBN string and optional injected fetcher; each lookup is at most three
 * same-origin requests, 5 seconds, and 1 MB per JSON response.
 */
export async function resolveOpenLibraryIsbn(
  input: string,
  fetcher: OpenLibraryFetch = fetch,
): Promise<OpenLibraryEdition> {
  const isbn = normalizeUserIsbn(input);
  const timeout = AbortSignal.timeout(OPEN_LIBRARY_EDITION_TIMEOUT_MS);
  let url = new URL(`${ISBN_ENDPOINT}${encodeURIComponent(isbn.input)}.json`);
  let expectedId: string | undefined;
  const visited = new Set<string>();
  for (let requestCount = 0; requestCount <= OPEN_LIBRARY_EDITION_MAX_REDIRECTS; requestCount++) {
    const urlText = url.toString();
    if (visited.has(urlText)) return editionError("malformed", "Open Library returned an edition redirect cycle.");
    visited.add(urlText);
    let response: Response;
    try {
      response = await fetcher(url, { headers: { Accept: "application/json", "User-Agent": "Saga local Books experiment (human book lookup)" }, signal: timeout, redirect: "manual" });
    } catch (cause) {
      if (cause instanceof Error && (cause.name === "TimeoutError" || cause.name === "AbortError")) {
        return editionError("retryable", "Open Library edition lookup timed out. Try again.");
      }
      return editionError("retryable", "Open Library could not be reached. Check your connection and try again.");
    }
    if (response.status === 404) return editionError("notfound", "Open Library has no edition for this ISBN.");
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      if (requestCount >= OPEN_LIBRARY_EDITION_MAX_REDIRECTS) return editionError("malformed", "Open Library edition redirect limit exceeded.");
      const location = response.headers.get("location");
      if (!location) return editionError("malformed", "Open Library returned an edition redirect without a location.");
      const target = safeEditionRedirect(location, urlText);
      const targetId = target.pathname.slice(0, -5);
      if (expectedId && targetId !== expectedId) return editionError("malformed", "Open Library redirected to a different edition.");
      expectedId = targetId;
      url = target;
      continue;
    }
    if (!response.ok) return editionError("retryable", `Open Library edition lookup failed (HTTP ${response.status}). Try again later.`);
    if (url.origin !== OPEN_LIBRARY_ORIGIN || !/^\/books\/OL\d+M\.json$/.test(url.pathname) || !expectedId) {
      return editionError("malformed", "Open Library returned an unexpected edition route.");
    }
    const payload = await readBoundedJson(response);
    return mapEdition(payload, isbn, expectedId);
  }
  return editionError("malformed", "Open Library edition redirect limit exceeded.");
}

export const search = action({ args: { text: v.string() }, handler: async (_ctx, { text }) => {
  try { return await searchOpenLibrary({ query: text }); }
  catch (error) { throw new ConvexError(error instanceof Error ? error.message : "Open Library search failed"); }
} });

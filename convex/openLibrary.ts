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

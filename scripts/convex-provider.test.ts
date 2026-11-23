import { afterEach, describe, expect, test } from "bun:test";
import { OPEN_LIBRARY_RESULT_LIMIT, searchOpenLibrary } from "../convex/openLibrary";
import { CINEMETA_RESULT_LIMIT, createCinemetaProvider } from "../convex/movieProvider";

const work = {
  key: "/works/OL27448W",
  title: "The Left Hand of Darkness",
  author_name: ["Ursula K. Le Guin"],
  first_publish_year: 1969,
  first_sentence: ["A story about a journey across a frozen world."],
  cover_i: 123456,
};
const originalTimeout = AbortSignal.timeout;
let restoreTimeout: (() => void) | undefined;
afterEach(() => { restoreTimeout?.(); restoreTimeout = undefined; });

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

describe("Open Library search adapter used by the Convex action", () => {
  test("normalizes all valid work key forms to one source identity and canonical URL", async () => {
    const keys = ["OL123W", "works/OL123W", "/works/OL123W"];
    const books = await Promise.all(keys.map(key => searchOpenLibrary({ query: "title" }, async () => response({ docs: [{ key, title: "Title" }] }))));
    expect(books.map(([book]) => [book?.id, book?.canonicalUrl])).toEqual(keys.map(() => ["/works/OL123W", "https://openlibrary.org/works/OL123W"]));
  });

  test("rejects malformed work keys across normalization", async () => {
    for (const key of ["/books/OL123M", "works/OL123W/extra", "OLabcW", "//works/OL123W", " works/OL123W"]) {
      await expect(searchOpenLibrary({ query: "title" }, async () => response({ docs: [{ key, title: "Title" }] }))).rejects.toThrow("invalid work identifier");
    }
  });

  test("bounds the keyless request and keeps work metadata without inventing edition fields", async () => {
    let calledUrl = "";
    let requestHeaders: Headers | undefined;
    let timeoutMs = 0;
    AbortSignal.timeout = (milliseconds: number) => {
      timeoutMs = milliseconds;
      return originalTimeout(milliseconds);
    };
    restoreTimeout = () => { AbortSignal.timeout = originalTimeout; };
    const books = await searchOpenLibrary({ query: "  The Left Hand of Darkness  " }, async (input, init) => {
      calledUrl = String(input);
      requestHeaders = new Headers(init?.headers);
      return response({ docs: [work] });
    });
    const url = new URL(calledUrl);
    expect(url.origin + url.pathname).toBe("https://openlibrary.org/search.json");
    expect(url.searchParams.get("q")).toBe("The Left Hand of Darkness");
    expect(url.searchParams.get("limit")).toBe(String(OPEN_LIBRARY_RESULT_LIMIT));
    expect(url.searchParams.get("fields")).toContain("first_publish_year");
    expect(url.searchParams.get("fields")).toContain("cover_i");
    expect(requestHeaders?.get("user-agent")).toContain("Saga local Books experiment");
    expect(timeoutMs).toBe(5_000);
    expect(books).toEqual([{
      provider: "openlibrary",
      id: "/works/OL27448W",
      title: "The Left Hand of Darkness",
      author: "Ursula K. Le Guin",
      summary: "A story about a journey across a frozen world.",
      canonicalUrl: "https://openlibrary.org/works/OL27448W",
      publishedYear: 1969,
      coverId: "123456",
    }]);
    expect(books[0]).not.toHaveProperty("totalPages");
    expect(books[0]).not.toHaveProperty("isbn");
    expect(books[0]).not.toHaveProperty("publisher");
  });

  test("accepts missing optional reference data and valid empty results", async () => {
    const books = await searchOpenLibrary({ query: "A book" }, async () => response({ docs: [{ key: "OL123W", title: "A book", author_name: null, first_publish_year: null, first_sentence: null }] }));
    expect(books[0]).toEqual({ provider: "openlibrary", id: "/works/OL123W", title: "A book", author: "", summary: "", canonicalUrl: "https://openlibrary.org/works/OL123W" });
    expect(await searchOpenLibrary({ query: "not found" }, async () => response({ docs: [] }))).toEqual([]);
    expect(await searchOpenLibrary({ query: "   " }, async () => { throw new Error("must not fetch"); })).toEqual([]);
  });

  test("preserves only a valid selected result cover identifier", async () => {
    const [selected] = await searchOpenLibrary({ query: "book" }, async () => response({ docs: [{ key: "OL321W", title: "Book", cover_i: 654321 }] }));
    expect(selected?.coverId).toBe("654321");
    for (const cover_i of ["654321", -5, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
      await expect(searchOpenLibrary({ query: "book" }, async () => response({ docs: [{ key: "OL321W", title: "Book", cover_i }] }))).rejects.toThrow("cover identifier");
    }
  });

  test("keeps optional provider summaries bounded to one source sentence", async () => {
    const longSentence = "x".repeat(700);
    const [book] = await searchOpenLibrary({ query: "A book" }, async () => response({ docs: [{ ...work, first_sentence: [longSentence, "another language sentence"] }] }));
    expect(book?.summary).toBe("x".repeat(500));
  });

  test("reports HTTP, network, timeout, JSON and schema failures instead of returning an empty list", async () => {
    await expect(searchOpenLibrary({ query: "title" }, async () => response({ error: "busy" }, 503))).rejects.toThrow("HTTP 503");
    await expect(searchOpenLibrary({ query: "title" }, async () => { throw new TypeError("offline"); })).rejects.toThrow("could not be reached");
    await expect(searchOpenLibrary({ query: "title" }, async () => { throw new DOMException("Timed out", "TimeoutError"); })).rejects.toThrow("timed out");
    await expect(searchOpenLibrary({ query: "title" }, async () => new Response("not json"))).rejects.toThrow("unreadable response");
    await expect(searchOpenLibrary({ query: "title" }, async () => response({ docs: {} }))).rejects.toThrow("invalid search response");
    await expect(searchOpenLibrary({ query: "title" }, async () => response({ docs: [{ key: "/books/OL123M", title: "Wrong identity" }] }))).rejects.toThrow("invalid work identifier");
    await expect(searchOpenLibrary({ query: "title" }, async () => response({ docs: [work, ...Array.from({ length: 10 }, (_, index) => ({ ...work, key: `OL${index + 1}W` }))] }))).rejects.toThrow("invalid search response");
  });

  test("rejects overlong queries before making a request", async () => {
    let called = false;
    await expect(searchOpenLibrary({ query: "x".repeat(121) }, async () => { called = true; return response({ docs: [] }); })).rejects.toThrow("120 characters");
    expect(called).toBe(false);
  });
});

describe("Cinemeta movie adapter used by the Convex actions", () => {
  test("maps movie results with valid exact IMDb identities and baseline year/poster normalization", async () => {
    const provider = createCinemetaProvider(async () => response({ metas: [
      { id: "tt1234567", type: "movie", name: "Film", releaseInfo: "1999", poster: "https://images.example/poster.jpg" },
      { id: "tt1234568", type: "series", name: "Not a movie" },
      { id: "tt1234569", type: "movie", name: "Unknown year", releaseInfo: "1999–2001", poster: "http://bad.example/poster" },
    ] }));
    expect(await provider.search(" Film ")).toEqual([
      { id: "tt1234567", title: "Film", year: 1999, posterUrl: "https://images.example/poster.jpg" },
      { id: "tt1234569", title: "Unknown year", year: null },
    ]);
    expect(CINEMETA_RESULT_LIMIT).toBe(8);
  });

  test("separates empty search from HTTP, network, payload, and identity failures", async () => {
    expect(await createCinemetaProvider(async () => response({ metas: [] })).search("none")).toEqual([]);
    await expect(createCinemetaProvider(async () => response({}, 503)).search("x")).rejects.toThrow("HTTP 503");
    await expect(createCinemetaProvider(async () => { throw new Error("offline"); }).search("x")).rejects.toThrow("could not be reached");
    await expect(createCinemetaProvider(async () => new Response("bad json")).search("x")).rejects.toThrow("invalid JSON");
    await expect(createCinemetaProvider(async () => response({ metas: [{ id: "tt1", type: "movie", name: "Bad" }] })).search("x")).rejects.toThrow("invalid movie candidate");
    await expect(createCinemetaProvider(async () => response({ meta: { id: "tt7654321", type: "movie", name: "Other" } })).enrich("tt1234567")).rejects.toThrow("identity mismatch");
  });

  test("enriches exact ID with baseline sparse field normalization and rejects unsupported IDs before fetch", async () => {
    let url = "";
    const provider = createCinemetaProvider(async input => {
      url = String(input);
      return response({ meta: { id: "tt1234567", type: "movie", name: "Title", runtime: " 123 min ", director: ["A", "B"], releaseInfo: "2001", description: "Plot", genres: ["Drama", "sci-fi", "Science Fiction", " Drama "], imdbRating: "7.5", poster: "https://images.example/p.jpg" } });
    });
    expect(await provider.enrich("tt1234567")).toEqual({ year: 2001, runtime: 123, director: "A, B", plot: "Plot", genres: ["Drama", "Science Fiction"], imdbRating: 7.5, posterUrl: "https://images.example/p.jpg" });
    expect(url).toBe("https://v3-cinemeta.strem.io/meta/movie/tt1234567.json");
    let called = false;
    await expect(createCinemetaProvider(async () => { called = true; return response({}); }).enrich("tt123")).rejects.toThrow("Invalid IMDb movie ID");
    expect(called).toBe(false);
  });

  test("pins request host/path, timeout, no redirects, response size, result count, and query bound", async () => {
    let url = "";
    let init: RequestInit | undefined;
    const provider = createCinemetaProvider(async (input, requestInit) => {
      url = String(input); init = requestInit;
      return response({ metas: Array.from({ length: 9 }, (_, index) => ({ id: `tt${String(index + 1).padStart(7, "0")}`, type: "movie", name: `Movie ${index}` })) });
    });
    expect(await provider.search("A/B & C")).toHaveLength(CINEMETA_RESULT_LIMIT);
    expect(url).toBe("https://v3-cinemeta.strem.io/catalog/movie/top/search=A%2FB%20%26%20C.json");
    expect(init?.redirect).toBe("manual");
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    await expect(createCinemetaProvider(async () => new Response("x".repeat(1_000_001))).search("x")).rejects.toThrow("exceeds size limit");
    await expect(provider.search("x".repeat(201))).rejects.toThrow("200 characters");
  });

  test("coalesces identical in-flight work and applies Retry-After cooldown without retrying", async () => {
    let calls = 0;
    let complete!: (value: Response) => void;
    const gate = new Promise<Response>(resolve => { complete = resolve; });
    const provider = createCinemetaProvider(async () => { calls++; return gate; });
    const first = provider.search("same");
    const second = provider.search("same");
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(calls).toBe(1);
    complete(response({ metas: [] }));
    await Promise.all([first, second]);
    let attempts = 0;
    const limited = createCinemetaProvider(async () => { attempts++; return new Response("busy", { status: 429, headers: { "Retry-After": "30" } }); });
    await expect(limited.search("limited")).rejects.toThrow("HTTP 429");
    await expect(limited.search("another")).rejects.toThrow("cooldown");
    expect(attempts).toBe(1);
  });

  test("allows an explicit retry to recover from an invalid upstream response", async () => {
    let attempts = 0;
    const provider = createCinemetaProvider(async () => ++attempts === 1 ? response({ invalid: true }) : response({ metas: [] }));
    await expect(provider.search("retry me")).rejects.toThrow("invalid search response");
    await expect(provider.search("retry me")).resolves.toEqual([]);
    expect(attempts).toBe(2);
  });
});

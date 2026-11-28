import { afterEach, describe, expect, test } from "bun:test";
import { OPEN_LIBRARY_RESULT_LIMIT, resolveOpenLibraryIsbn, searchOpenLibrary, type OpenLibraryEdition } from "../convex/openLibrary";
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

const editionUrl = "https://openlibrary.org/books/OL42M.json";
const edition = {
  key: "/books/OL42M",
  title: "Fixture Edition",
  isbn_10: ["0306406152"],
  isbn_13: ["9780306406157"],
  works: [{ key: "/works/OL99W" }],
  number_of_pages: 241,
  publish_date: "2001",
  publishers: ["Example Press"],
  languages: [{ key: "/languages/eng" }],
  description: { value: "Fictionalized edition fixture." },
  covers: [12345],
};

function redirect(location: string, status = 302) {
  return new Response(null, { status, headers: { Location: location } });
}

describe("Open Library exact ISBN edition adapter", () => {
  test("converges ISBN10 and equivalent ISBN13 on a verified canonical edition", async () => {
    const requests: string[] = [];
    let timeoutMs = 0;
    AbortSignal.timeout = milliseconds => { timeoutMs = milliseconds; return originalTimeout(milliseconds); };
    restoreTimeout = () => { AbortSignal.timeout = originalTimeout; };
    const fetcher = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input); requests.push(url);
      expect(init?.redirect).toBe("manual");
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      if (url === "https://openlibrary.org/isbn/0306406152.json") return redirect("/books/OL42M.json");
      if (url === "https://openlibrary.org/isbn/9780306406157.json") return redirect(editionUrl);
      if (url === editionUrl) return response(edition);
      throw new Error(`unexpected URL ${url}`);
    };
    const by10 = await resolveOpenLibraryIsbn("0306406152", fetcher);
    const by13 = await resolveOpenLibraryIsbn("978-0-306-40615-7", fetcher);
    expect(by10).toEqual(by13);
    expect(by10).toEqual<OpenLibraryEdition>({
      provider: "openlibrary", id: "/books/OL42M", canonicalUrl: "https://openlibrary.org/books/OL42M",
      isbn: "9780306406157", workId: "/works/OL99W", title: "Fixture Edition", pages: 241,
      publicationDate: "2001", publisher: "Example Press", languages: ["eng"], description: "Fictionalized edition fixture.",
      coverId: 12345, providerNotes: null,
    });
    expect(requests).toEqual([
      "https://openlibrary.org/isbn/0306406152.json", editionUrl,
      "https://openlibrary.org/isbn/9780306406157.json", editionUrl,
    ]);
    expect(timeoutMs).toBe(5_000);
  });

  test("accepts terminal X and validates checksum/format before any I/O", async () => {
    const xIsbn = "080442957X";
    const xIsbn13 = "9780804429573";
    const xEdition = await resolveOpenLibraryIsbn(xIsbn, async input => {
      if (String(input).includes("/isbn/")) return redirect("/books/OL43M.json");
      return response({ ...edition, key: "/books/OL43M", isbn_10: [xIsbn], isbn_13: [xIsbn13] });
    });
    expect(xEdition.isbn).toBe(xIsbn13);
    let calls = 0;
    for (const bad of ["0306406153", "9780306406158", "4006381333931", "0-306-40615-3", "9780306406157x", "978--0306406157"]) {
      await expect(resolveOpenLibraryIsbn(bad, async () => { calls++; throw new Error("unexpected fetch"); })).rejects.toThrow(/valid ISBN/);
    }
    expect(calls).toBe(0);
  });

  test("does not infer ISBN10 identity for 979 ISBN13 and preserves distinct editions of a shared work", async () => {
    const isbn979 = "9791090636071";
    let calls = 0;
    const result = await resolveOpenLibraryIsbn(isbn979, async input => {
      calls++;
      if (String(input) === `https://openlibrary.org/isbn/${isbn979}.json`) return redirect("/books/OL44M.json");
      if (String(input) === "https://openlibrary.org/books/OL44M.json") return response({ ...edition, key: "/books/OL44M", isbn_13: [isbn979], isbn_10: [], works: [{ key: "/works/OL99W" }] });
      throw new Error("unexpected URL");
    });
    expect(result.id).toBe("/books/OL44M");
    expect(result.isbn).toBe(isbn979);
    expect(result.workId).toBe("/works/OL99W");
    expect(calls).toBe(2);
  });

  test("keeps unknown and ambiguous work links and missing pages truthful", async () => {
    for (const works of [undefined, [], [{ key: "/works/OL99W" }, { key: "/works/OL100W" }], [{ key: "/works/OL99W" }, { key: "/works/OL100W" }, { key: "/works/OL99W" }]]) {
      const body = { ...edition, isbn_10: ["0306406152"], isbn_13: ["9780306406157"], number_of_pages: null, works };
      const result = await resolveOpenLibraryIsbn("0306406152", async input => String(input).includes("/isbn/") ? redirect(editionUrl) : response(body));
      expect(result.pages).toBeUndefined();
      expect(result.workId).toBeUndefined();
    }
    const unknownOptionals = { ...edition, number_of_pages: undefined, description: null, covers: null, publishers: null, languages: null, works: [{ key: "/works/OL99W" }] };
    const result = await resolveOpenLibraryIsbn("0306406152", async input => String(input).includes("/isbn/") ? redirect(editionUrl) : response(unknownOptionals));
    expect(result).not.toHaveProperty("pages");
    expect(result.description).toBeNull();
    expect(result).not.toHaveProperty("coverId");
    expect(result).not.toHaveProperty("publisher");
    expect(result).not.toHaveProperty("languages");
  });

  test("rejects wrong identity, malformed pages, conflicting works, and unsafe redirects", async () => {
    for (const body of [
      { ...edition, key: "/books/OL45M" },
      { ...edition, isbn_10: ["0000000000"], isbn_13: [] },
      { ...edition, number_of_pages: 0 },
      { ...edition, number_of_pages: "241" },
    ]) {
      await expect(resolveOpenLibraryIsbn("0306406152", async input => String(input).includes("/isbn/") ? redirect(editionUrl) : response(body))).rejects.toThrow();
    }
    for (const body of [
      { ...edition, isbn_10: ["9780306406157"], isbn_13: [] },
      { ...edition, isbn_10: [], isbn_13: ["0306406152"] },
    ]) {
      await expect(resolveOpenLibraryIsbn("0306406152", async input => String(input).includes("/isbn/") ? redirect(editionUrl) : response(body))).rejects.toThrow(/isbn_10|isbn_13|ISBN/i);
    }
    for (const location of [

      "http://openlibrary.org/books/OL42M.json", "https://evil.example/books/OL42M.json",
      "https://openlibrary.org:443/books/OL42M.json", "https://user@openlibrary.org/books/OL42M.json",
      "https://openlibrary.org/books/OL42M.json?x=1", "https://openlibrary.org/books/OL42M.json#frag",
      "https://openlibrary.org/books/OL42M.json/extra", "/works/OL99W.json",
      "https://openlibrary.org\\\\books\\\\OL42M.json", "/books/OL%34%32M.json", "/books/OL42M.json\u0001",
    ]) {
      await expect(resolveOpenLibraryIsbn("0306406152", async () => redirect(location))).rejects.toThrow();
    }
    let explicitDefaultPortCalls = 0;
    await expect(resolveOpenLibraryIsbn("0306406152", async () => {
      explicitDefaultPortCalls++;
      return redirect("https://openlibrary.org:443/books/OL42M.json");
    })).rejects.toThrow();
    expect(explicitDefaultPortCalls).toBe(1);
    let redirectCount = 0;
    await expect(resolveOpenLibraryIsbn("0306406152", async input => {
      if (String(input).includes("/isbn/")) return redirect("/books/OL42M.json");
      redirectCount++;
      return redirect("/books/OL43M.json");
    })).rejects.toThrow(/different edition/);
    expect(redirectCount).toBe(1);
  });

  test("rejects literal default HTTPS port before a second fetch", async () => {
    let calls = 0;
    await expect(resolveOpenLibraryIsbn("0306406152", async () => {
      calls++;
      return redirect("https://openlibrary.org:443/books/OL42M.json");
    })).rejects.toThrow();
    expect(calls).toBe(1);
  });

  test("rejects raw redirect paths that normalize into an edition route before another fetch", async () => {
    const locations = [
      "https://openlibrary.org/books/./OL42M.json",
      "https://openlibrary.org/unexpected/../books/OL42M.json",
      "//openlibrary.org/books/../books/OL42M.json",
    ];
    const outcomes: Array<{ resolved: boolean; calls: number }> = [];
    for (const location of locations) {
      let calls = 0;
      let resolved = false;
      try {
        await resolveOpenLibraryIsbn("0306406152", async input => {
          calls++;
          if (String(input) === "https://openlibrary.org/isbn/0306406152.json") return redirect(location);
          return response(edition);
        });
        resolved = true;
      } catch { /* unsafe locations should be rejected */ }
      outcomes.push({ resolved, calls });
    }
    expect(outcomes).toEqual(locations.map(() => ({ resolved: false, calls: 1 })));
  });

  test("accepts canonical absolute, protocol-relative and root-relative edition redirects", async () => {
    for (const location of [
      "https://openlibrary.org/books/OL42M.json",
      "//openlibrary.org/books/OL42M.json",
      "/books/OL42M.json",
    ]) {
      const requests: string[] = [];
      const result = await resolveOpenLibraryIsbn("0306406152", async input => {
        requests.push(String(input));
        return String(input) === "https://openlibrary.org/isbn/0306406152.json" ? redirect(location) : response(edition);
      });
      expect(result.id).toBe("/books/OL42M");
      expect(requests).toEqual(["https://openlibrary.org/isbn/0306406152.json", editionUrl]);
    }
  });

  test("bounds redirects, response bytes, and distinguishes not-found from retryable failures", async () => {
    await expect(resolveOpenLibraryIsbn("0306406152", async () => response({}, 404))).rejects.toMatchObject({ kind: "notfound" });
    for (const status of [406, 429, 500]) {
      await expect(resolveOpenLibraryIsbn("0306406152", async () => response({}, status))).rejects.toMatchObject({ kind: "retryable" });
    }
    await expect(resolveOpenLibraryIsbn("0306406152", async () => { throw new TypeError("offline"); })).rejects.toMatchObject({ kind: "retryable" });
    await expect(resolveOpenLibraryIsbn("0306406152", async () => { throw new DOMException("timeout", "TimeoutError"); })).rejects.toMatchObject({ kind: "retryable" });
    await expect(resolveOpenLibraryIsbn("0306406152", async input => String(input).includes("/isbn/") ? redirect(editionUrl) : new Response("not json"))).rejects.toThrow(/JSON|invalid/);
    await expect(resolveOpenLibraryIsbn("0306406152", async input => String(input).includes("/isbn/") ? redirect(editionUrl) : new Response("x".repeat(1_000_001)))).rejects.toThrow(/size limit/);
    let calls = 0;
    await expect(resolveOpenLibraryIsbn("0306406152", async () => { calls++; return redirect("/books/OL42M.json"); })).rejects.toThrow(/redirect/i);
    expect(calls).toBeLessThanOrEqual(3);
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

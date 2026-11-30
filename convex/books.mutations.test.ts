import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import schema from "./schema";
import { api, internal } from "./_generated/api";

declare global { interface ImportMeta { glob(pattern: string): Record<string, () => Promise<any>> } }
const modules = Object.fromEntries(Object.entries(import.meta.glob("./**/*.{ts,js}"))
  .filter(([path]) => !path.includes(".test.") && !path.endsWith("/vitest.config.ts"))) as Record<string, () => Promise<any>>;
const selected = (id: string, provider = "openlibrary") => ({ provider, id, summary: `Provider summary ${id}` });
async function fixture() {
  const t = convexTest(schema, modules);
  await t.mutation(internal.runtime.setLibraryMode, { mode: "demo" });
  return t;
}

test("provider identity opens one item while distinct records and manual records may share a title", async () => {
  const t = await fixture();
  const source = selected("/works/OL1W");
  const first = await t.mutation(api.books.create, { title: "Shared title", author: "One", retryKey: "provider-add-one", source });
  const retry = await t.mutation(api.books.create, { title: "Different text", author: "Different", retryKey: "provider-add-two", source });
  expect(first).toMatchObject({ created: true });
  expect(retry).toEqual({ id: first.id, created: false });
  const otherProviderRecord = await t.mutation(api.books.create, { title: "Shared title", author: "Two", retryKey: "provider-add-three", source: selected("/works/OL2W") });
  const manual = await t.mutation(api.books.create, { title: "Shared title", author: "Manual", retryKey: "manual-add", source: { provider: "manual", id: "", summary: "" } });
  expect(new Set([first.id, otherProviderRecord.id, manual.id]).size).toBe(3);
  expect((await t.query(api.books.activityFor, { id: first.id, paginationOpts: { numItems: 50, cursor: null } })).page).toHaveLength(1);
});

test("same intent is idempotent only for the same payload and cannot recreate a deleted item", async () => {
  const t = await fixture();
  const args = { title: "Retryable", author: "Author", retryKey: "stable-intent", source: selected("/works/OL3W") };
  const first = await t.mutation(api.books.create, args);
  expect(await t.mutation(api.books.create, args)).toEqual({ id: first.id, created: false });
  await expect(t.mutation(api.books.create, { ...args, title: "Changed title" })).rejects.toThrow("different submission");
  await t.mutation(api.books.remove, { id: first.id });
  await expect(t.mutation(api.books.create, args)).rejects.toThrow("deleted");
  expect((await t.query(api.books.list, { paginationOpts: { numItems: 20, cursor: null } })).page).toHaveLength(0);
});

test("concurrent adds for the same selected record converge on one item and one add event", async () => {
  const t = await fixture();
  const source = selected("/works/OL4W");
  const [left, right] = await Promise.all([
    t.mutation(api.books.create, { title: "Concurrent", author: "A", retryKey: "concurrent-a", source }),
    t.mutation(api.books.create, { title: "Concurrent", author: "B", retryKey: "concurrent-b", source }),
  ]);
  expect(left.id).toBe(right.id);
  const events = (await t.query(api.books.activityFor, { id: left.id, paginationOpts: { numItems: 50, cursor: null } })).page;
  expect(events).toHaveLength(1);
  expect(events[0]?.meaning).toBe("item_added");
});

test("public Books operations fail closed without initialized target policy", async () => {
  const t = convexTest(schema, modules);
  await expect(t.query(api.books.list, { paginationOpts: { numItems: 20, cursor: null } })).rejects.toThrow("policy is not configured");
  await expect(t.mutation(api.books.resetDemo, { confirmation: "RESET_FICTIONAL_BOOKS_DEMO" })).rejects.toThrow("policy is not configured");
});

test("failed item and history transaction rolls back completely", async () => {
  const t = await fixture();
  await expect(t.mutation(internal.books.createThenFailForTest, {})).rejects.toThrow("Injected test failure");
  expect((await t.query(api.books.list, { paginationOpts: { numItems: 20, cursor: null } })).page).toHaveLength(0);
});

test("provider matches and title or author search find records behind the first gallery page", async () => {
  const t = await fixture();
  const first = await t.mutation(api.books.create, { title: "Saffron Meridian", author: "Iris Quill", retryKey: "older", source: selected("/works/OL99W") });
  for (let n = 0; n < 105; n++) await t.mutation(api.books.create, { title: `Later item ${n}`, author: "Other", retryKey: `later-${n}`, source: { provider: "manual", id: "", summary: "" } });
  expect(await t.query(api.books.providerMatches, { records: [{ provider: "openlibrary", id: "/works/OL99W" }, { provider: "openlibrary", id: "/works/OL100W" }] })).toEqual([{ provider: "openlibrary", id: "/works/OL99W", itemId: first.id }]);
  expect(await t.query(api.books.search, { text: "Saffron", category: "books" })).toContain(first.id);
  expect(await t.query(api.books.search, { text: "Iris", category: "books" })).toContain(first.id);
  expect(await t.query(api.books.search, { text: "Unfindable" })).toEqual([]);
});

test("stale book corrections fail, while deliberate read intents apply once each", async () => {
  const t = await fixture();
  const { id } = await t.mutation(api.books.create, { title: "Draft", author: "Author", retryKey: "draft", source: { provider: "manual", id: "", summary: "" } });
  await t.mutation(api.books.saveDetails, { id, expectedRevision: 0, title: "Fresh" });
  await expect(t.mutation(api.books.saveDetails, { id, expectedRevision: 0, title: "Stale" })).rejects.toThrow("changed");
  await t.mutation(api.books.saveNote, { id, note: "Fresh note", expectedNote: "" });
  await expect(t.mutation(api.books.saveNote, { id, note: "Stale note", expectedNote: "" })).rejects.toThrow("changed");
  await t.mutation(api.books.savePage, { id, page: 8, expectedPage: null });
  await expect(t.mutation(api.books.savePage, { id, page: 3, expectedPage: null })).rejects.toThrow("changed");
  await t.mutation(api.books.saveCount, { id, consumptionCount: 0, expectedCount: null });
  await t.mutation(api.books.logRead, { id, intentId: "read-one" });
  await t.mutation(api.books.logRead, { id, intentId: "read-one" });
  await t.mutation(api.books.logRead, { id, intentId: "read-two" });
  await expect(t.mutation(api.books.saveCount, { id, consumptionCount: 5, expectedCount: 0 })).rejects.toThrow("changed");
  expect(await t.query(api.books.get, { id })).toMatchObject({ title: "Fresh", note: "Fresh note", page: 8, consumptionCount: 2 });
  expect((await t.query(api.books.activityFor, { id, paginationOpts: { numItems: 50, cursor: null } })).page.filter(row => row.meaning === "read_logged")).toHaveLength(2);
});

test("demo reset uses its server pointer and cannot delete a public reserved-intent lookalike", async () => {
  const t = await fixture();
  await expect(t.mutation(api.books.create, { title: "Spoof", author: "A", retryKey: "demo-moon-sail-v1", source: { provider: "manual", id: "", summary: "" } })).rejects.toThrow("source identity");
  const personal = await t.mutation(api.books.create, { title: "Keep", author: "A", retryKey: "keep", source: { provider: "manual", id: "", summary: "" } });
  await t.mutation(api.books.resetDemo, { confirmation: "RESET_FICTIONAL_BOOKS_DEMO" });
  await t.mutation(api.books.resetDemo, { confirmation: "RESET_FICTIONAL_BOOKS_DEMO" });
  expect((await t.query(api.books.get, { id: personal.id }))?.title).toBe("Keep");
  expect((await t.query(api.books.list, { paginationOpts: { numItems: 20, cursor: null } })).page).toHaveLength(2);
});

test("a picked cover URL is stored as-is, replaces uploaded covers and rejects unsafe URLs", async () => {
  const t = await fixture();
  const { id } = await t.mutation(api.books.create, { title: "URL cover", author: "A", retryKey: "url-cover", source: { provider: "manual", id: "", summary: "" } });
  await t.mutation(api.books.setRemoteCover, { id, url: "https://example.test/c.jpg" });
  expect(await t.query(api.books.get, { id })).toMatchObject({ coverMode: "provider", coverState: "ready", coverUrl: "https://example.test/c.jpg", coverThumbUrl: "https://example.test/c.jpg" });
  await expect(t.mutation(api.books.setRemoteCover, { id, url: "http://example.test/c.jpg" })).rejects.toThrow();
});

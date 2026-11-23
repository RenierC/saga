import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import schema from "./schema";
import { api, internal } from "./_generated/api";

declare global { interface ImportMeta { glob(pattern: string): Record<string, () => Promise<any>> } }
const modules = Object.fromEntries(Object.entries(import.meta.glob("./**/*.{ts,js}"))
  .filter(([path]) => !path.includes(".test.") && !path.endsWith("/vitest.config.ts"))) as Record<string, () => Promise<any>>;

test("demo reset is fail-closed and bound to immutable deployment-local mode", async () => {
  const t = convexTest(schema, modules);
  await expect(t.mutation(api.books.resetDemo, { confirmation: "RESET_FICTIONAL_BOOKS_DEMO" })).rejects.toThrow("policy is not configured");

  await t.mutation(internal.runtime.setLibraryMode, { mode: "personal" });
  await expect(t.mutation(api.books.resetDemo, { confirmation: "RESET_FICTIONAL_BOOKS_DEMO" })).rejects.toThrow("unavailable for this library");
  await expect(t.mutation(internal.runtime.setLibraryMode, { mode: "demo" })).rejects.toThrow("different library mode");
  expect(await t.query(api.books.list, { paginationOpts: { numItems: 20, cursor: null } })).toMatchObject({ page: [] });

  const demo = convexTest(schema, modules);
  await demo.mutation(internal.runtime.setLibraryMode, { mode: "demo" });
  await demo.mutation(api.books.resetDemo, { confirmation: "RESET_FICTIONAL_BOOKS_DEMO" });
  expect(await demo.query(api.books.list, { paginationOpts: { numItems: 20, cursor: null } })).toMatchObject({ page: [expect.objectContaining({ title: "Moon-Sail Chronicles" })] });
});

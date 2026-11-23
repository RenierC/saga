import { convexTest } from "convex-test";
import { makeFunctionReference } from "convex/server";
import { expect, test } from "vitest";
import schema from "./schema";
import { api, internal } from "./_generated/api";

declare global { interface ImportMeta { glob(pattern: string): Record<string, () => Promise<any>> } }
const modules = Object.fromEntries(Object.entries(import.meta.glob("./**/*.{ts,js}")).filter(([path]) => !path.includes(".test.") && !path.endsWith("/vitest.config.ts"))) as Record<string, () => Promise<any>>;
const tracking = makeFunctionReference<"query", {id: any}, any>("animeTracking:tracking");
const command = makeFunctionReference<"mutation", {id: any, command: any}, any>("animeTracking:command");
async function fixture() { const t = convexTest(schema, modules); await t.mutation(internal.runtime.setLibraryMode, { mode: "demo" }); const { id } = await t.mutation(api.anime.create, { title: "Anime", year: null, totalEpisodes: 12, intentId: "create" }); return { t, id }; }
const cmd = (type: string, actionId: string, expectedRevision: number, extra = {}) => ({ type, actionId, expectedRevision, ...extra });

test("unknown and zero counts, repeatable completion, correction and latest completion Undo", async () => {
  const {t,id} = await fixture();
  expect(await t.query(tracking,{id})).toMatchObject({tracked:false, completionCount:null, explicitCompletionCount:0});
  await t.mutation(command,{id,command:cmd("log_completion","log1",0,{occurredAt:null})});
  await t.mutation(command,{id,command:cmd("log_completion","log2",1)});
  expect(await t.query(tracking,{id})).toMatchObject({completionCount:null, explicitCompletionCount:2, activeRun:{endedAt:null}, frontier:0});
  await expect(t.mutation(command,{id,command:cmd("correct_count","too-low",2,{value:1})})).rejects.toThrow("less than logged");
  await t.mutation(command,{id,command:cmd("correct_count","count",2,{value:4})});
  await t.mutation(command,{id,command:cmd("undo","undo-log",3,{targetActionId:"log2"})});
  expect(await t.query(tracking,{id})).toMatchObject({completionCount:3, explicitCompletionCount:1});
  await t.mutation(command,{id,command:cmd("undo","undo-count",4,{targetActionId:"count"})});
  expect(await t.query(tracking,{id})).toMatchObject({completionCount:null, explicitCompletionCount:1});
  await t.mutation(command,{id,command:cmd("undo","undo-first",5,{targetActionId:"log1"})});
  await t.mutation(command,{id,command:cmd("correct_count","zero",6,{value:0})});
  expect(await t.query(tracking,{id})).toMatchObject({completionCount:0, explicitCompletionCount:0});
});

test("new viewing preserves sparse marks, can undo early, and rejects stale undo", async () => {
  const {t,id}=await fixture();
  await t.mutation(command,{id,command:cmd("mark_only","sparse",0,{episode:4})});
  const original=(await t.query(tracking,{id})).activeRun.id;
  await t.mutation(command,{id,command:cmd("start_new_run","new",1)});
  expect(await t.query(tracking,{id})).toMatchObject({marks:[],activeRun:{sequence:2}});
  await t.mutation(command,{id,command:cmd("undo","restore",2,{targetActionId:"new"})});
  expect(await t.query(tracking,{id})).toMatchObject({marks:[{from:4,to:4}],activeRun:{id:original}});
  await t.mutation(command,{id,command:cmd("start_new_run","new2",3)});
  await t.mutation(command,{id,command:cmd("mark_next","mark",4)});
  await expect(t.mutation(command,{id,command:cmd("undo","late",5,{targetActionId:"new2"})})).rejects.toThrow("cannot be undone safely");
  expect(await t.query(tracking,{id})).toMatchObject({frontier:1});
});

test("stable action retry, stale writes, date precision and mark undo", async () => {
  const {t,id}=await fixture(); const mark=cmd("mark_through","mark",0,{episode:4});
  expect(await t.mutation(command,{id,command:mark})).toEqual({revision:1,replayed:false});
  expect(await t.mutation(command,{id,command:mark})).toEqual({revision:1,replayed:true});
  await expect(t.mutation(command,{id,command:cmd("mark_next","stale",0)})).rejects.toThrow("Tracking changed");
  await t.mutation(command,{id,command:cmd("undo","undo",1,{targetActionId:"mark"})});
  await t.mutation(command,{id,command:cmd("log_completion","dated",2,{occurredAt:"2024-01-02T03:04:05.120Z"})});
  const state=await t.query(tracking,{id}); expect(state.marks).toEqual([]); expect(state.actions.find((a:any)=>a.actionId==="dated").occurredAt).toBe("2024-01-02T03:04:05.120Z");
});

test("permanent deletion batches tracking, runs and history without allowing a submission retry to resurrect", async () => {
  const {t,id}=await fixture();
  for (let revision=0; revision<12; revision++) await t.mutation(command,{id,command:cmd("mark_next",`mark-${revision}`,revision)});
  await t.mutation(command,{id,command:cmd("start_new_run","new",12)});
  await t.mutation(api.anime.remove,{id});
  for (let batch=0;batch<4;batch++) await t.mutation(internal.anime.cleanupDeletedAnime,{id});
  expect(await t.query(tracking,{id})).toBeNull();
  const leftovers=await t.run(async ctx => ({actions:await ctx.db.query("animeActions").withIndex("by_item_revision",q=>q.eq("itemId",id)).take(20),runs:await ctx.db.query("animeRuns").withIndex("by_item_sequence",q=>q.eq("itemId",id)).take(20),events:await ctx.db.query("activity").withIndex("by_item_recorded",q=>q.eq("itemId",id)).take(20)}));
  expect(leftovers).toEqual({actions:[],runs:[],events:[]});
  await expect(t.mutation(api.anime.create,{title:"Anime",year:null,totalEpisodes:12,intentId:"create"})).rejects.toThrow("deleted");
});


test("accepted episode retry survives a later total correction while new out-of-range writes fail", async () => {
  const {t,id}=await fixture(); const saved=cmd("mark_only","saved",0,{episode:10});
  await t.mutation(command,{id,command:saved});
  await t.run(async ctx => { await ctx.db.patch(id,{totalEpisodes:6}); });
  expect(await t.mutation(command,{id,command:saved})).toEqual({revision:1,replayed:true});
  await expect(t.mutation(command,{id,command:cmd("mark_only","new",1,{episode:10})})).rejects.toThrow("outside the valid range");
  expect(await t.query(tracking,{id})).toMatchObject({revision:1,marks:[{from:10,to:10}]});
});

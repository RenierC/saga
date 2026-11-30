import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import schema from "./schema";
import { api, internal } from "./_generated/api";

declare global { interface ImportMeta { glob(pattern: string): Record<string, () => Promise<any>> } }
const modules = Object.fromEntries(Object.entries(import.meta.glob("./**/*.{ts,js}"))
  .filter(([path]) => !path.includes(".test.") && !path.endsWith("/vitest.config.ts"))) as Record<string, () => Promise<any>>;
const games = (api as any).games; const internals = (internal as any).games;
async function fixture() { const t=convexTest(schema,modules); await t.mutation(internal.runtime.setLibraryMode,{mode:"demo"}); return t; }
const page={numItems:50,cursor:null};

test("Steam identity resolves concurrent adds, exact retries, and same-title distinct records",async()=>{
  const t=await fixture(); const args={intentId:"steam-selected",title:"Shared Game",year:2020,provider:{id:"12345",canonicalUrl:"https://store.steampowered.com/app/12345/",posterUrl:"https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/12345/header.jpg",platform:"windows",description:"Store text",genres:["Action"]}};
  const [first,second]=await Promise.all([t.mutation(games.create,args),t.mutation(games.create,{...args,intentId:"steam-concurrent"})]);
  expect(first.created).toBe(true);expect(second.id).toBe(first.id);expect(await t.mutation(games.create,args)).toEqual({id:first.id,created:false});
  expect(await t.query(games.providerMatches,{ids:["12345","12346"]})).toEqual([{id:"12345",itemId:first.id}]);
  const distinct=await t.mutation(games.create,{intentId:"manual-same-title",title:"Shared Game"});expect(distinct.id).not.toBe(first.id);
  expect(await t.query(games.get,{id:String(first.id)})).toMatchObject({source:{provider:"steam",id:"12345",canonicalUrl:"https://store.steampowered.com/app/12345/"},details:{platform:"windows",description:"Store text"},consumptionCount:0});
  await expect(t.mutation(games.create,{...args,title:"Changed"})).rejects.toThrow("different submission");
});

test("RAWG legacy provenance is retained and deduplicated without Steam eligibility",async()=>{
  const t=await fixture();const args={intentId:"rawg-import",title:"Legacy RAWG",year:2016,provider:{source:"rawg" as const,id:"3498",canonicalUrl:"https://rawg.io/games/3498"}};
  const [first,concurrent]=await Promise.all([t.mutation(games.create,args),t.mutation(games.create,{...args,intentId:"rawg-race"})]);const retry=await t.mutation(games.create,{...args,intentId:"rawg-retry"});
  expect(first.id).toBe(concurrent.id);expect([first.created,concurrent.created].filter(Boolean)).toHaveLength(1);expect(retry).toEqual({id:first.id,created:false});
  expect(await t.query(games.get,{id:String(first.id)})).toMatchObject({source:{provider:"rawg",id:"3498",canonicalUrl:"https://rawg.io/games/3498"},sourceKey:"rawg:3498",coverUrl:null});
  expect(await t.query(internals.enrichmentTarget,{id:first.id})).toBeNull();expect(await t.query(games.providerMatches,{ids:["3498"]})).toEqual([]);
  await expect(t.mutation(games.create,{intentId:"rawg-invalid",title:"Wrong",provider:{source:"rawg",id:"3498",canonicalUrl:"https://store.steampowered.com/app/3498/"}})).rejects.toThrow("RAWG identity");
});

test("play intents are atomic and distinct; correction preserves zero, fractional hours and unknown count",async()=>{
  const t=await fixture(); const {id}=await t.mutation(games.create,{intentId:"tracking-create",title:"Tracking"});
  await t.mutation(games.updateTracking,{id,intentId:"hours-zero",field:"playtime",value:0,expected:null});
  await t.mutation(games.updateTracking,{id,intentId:"hours-fraction",field:"playtime",value:1.25,expected:0});
  await t.mutation(games.updateTracking,{id,intentId:"playstation",field:"playedOn",value:"PlayStation",expected:null});
  await t.mutation(games.logPlay,{id,intentId:"play-intent-one"});await t.mutation(games.logPlay,{id,intentId:"play-intent-one"});
  await Promise.all([t.mutation(games.logPlay,{id,intentId:"play-intent-two"}),t.mutation(games.logPlay,{id,intentId:"play-intent-three"})]);
  expect(await t.query(games.get,{id:String(id)})).toMatchObject({consumptionCount:3,details:{playtime:1.25,playedOn:"PlayStation"}});
  await t.mutation(games.correctCount,{id,intentId:"count-zero",value:0,expected:3});expect(await t.query(games.get,{id:String(id)})).toMatchObject({consumptionCount:0});
  await t.mutation(games.correctCount,{id,intentId:"count-unknown",value:null,expected:0});await expect(t.mutation(games.logPlay,{id,intentId:"unknown-increment"})).rejects.toThrow("unknown");
  const history=await t.query(games.activityFor,{id,paginationOpts:page});expect(history.page.filter((row:any)=>row.meaning==="game_play_logged")).toHaveLength(3);expect(history.page.every((row:any)=>row.occurredAt===null)).toBe(true);
});

test("details require checked revision, retain user clears and protect changed artwork",async()=>{
  const t=await fixture();const {id}=await t.mutation(games.create,{intentId:"enrichment-create",title:"Clear test",year:2020,provider:{id:"12346",canonicalUrl:"https://store.steampowered.com/app/12346/",platform:"windows",description:"Store synopsis",genres:["Puzzle"]}});
  await t.mutation(games.editDetails,{id,intentId:"clear-details",expectedRevision:0,title:"Clear test",year:null,details:{platform:null,description:null,genres:[]}});
  const target=await t.query(internals.enrichmentTarget,{id});expect(target).toEqual({providerId:"12346",revision:1,coverRevision:0});
  expect(await t.mutation(internals.applyEnrichment,{id,providerId:"12346",revision:1,coverRevision:0,details:{platform:"windows",description:"Must not return",genres:["Puzzle"],descriptionChecked:true,genresChecked:true,steamPortraitChecked:true},year:2020,posterUrl:"https://cdn.akamai.steamstatic.com/store_item_assets/steam/apps/12346/library_600x900.jpg"})).toBe(true);
  const item=await t.query(games.get,{id:String(id)});expect(item).toMatchObject({year:null,yearCleared:true,details:{platform:null,description:null,genres:[],providerCleared:["platform","description","genres"]},coverUrl:"https://cdn.akamai.steamstatic.com/store_item_assets/steam/apps/12346/library_600x900.jpg"});
  await expect(t.mutation(games.editDetails,{id,intentId:"stale-edit",expectedRevision:0,title:"Stale",year:null,details:{}})).rejects.toThrow("changed");
  await t.mutation(games.setArtwork,{id,intentId:"remove-art",expectedRevision:0,choice:{kind:"removed"}});
  await t.mutation(internals.applyEnrichment,{id,providerId:"12346",revision:1,coverRevision:0,details:{platform:"xbox",description:"x",genres:[],descriptionChecked:true,genresChecked:true,steamPortraitChecked:true},year:2022,posterUrl:"https://cdn.akamai.steamstatic.com/store_item_assets/steam/apps/12346/library_600x900.jpg"});
  expect(await t.query(games.get,{id:String(id)})).toMatchObject({coverMode:"removed",coverUrl:null});
});

test("a title-only edit leaves untouched Steam year and reference blanks eligible for enrichment", async () => {
  const t = await fixture();
  const { id } = await t.mutation(api.games.create, { intentId: "sparse-add", title: "Sparse game", provider: { id: "12348", canonicalUrl: "https://store.steampowered.com/app/12348/", genres: [] } });
  await t.mutation(games.editDetails, { id, intentId: "title-only", expectedRevision: 0, title: "Renamed game", details: {} });
  expect(await t.mutation(internal.games.applyEnrichment, { id, providerId: "12348", revision: 1, coverRevision: 0, year: 2022, posterUrl: null, details: { platform: "linux", description: "Steam synopsis", genres: ["Puzzle"], descriptionChecked: true, genresChecked: true } })).toBe(true);
  expect(await t.query(api.games.get, { id })).toMatchObject({ title: "Renamed game", year: 2022, details: { platform: "linux", description: "Steam synopsis", genres: ["Puzzle"] } });
});

test("permanent removal keeps a tombstone against add retry resurrection",async()=>{
  const t=await fixture();const args={intentId:"remove-add",title:"Gone",provider:{id:"12347",canonicalUrl:"https://store.steampowered.com/app/12347/"}};const {id}=await t.mutation(games.create,args);
  await t.mutation(games.remove,{id,intentId:"remove-game"});await expect(t.mutation(games.create,args)).rejects.toThrow("deleted");
  expect(await t.query(games.get,{id:String(id)})).toBeNull();expect(await t.query(games.providerMatches,{ids:["12347"]})).toEqual([]);expect((await t.query(games.activityFor,{id,paginationOpts:page})).page).toEqual([]);
});

test("indexed Games Find reaches a selected record beyond the first gallery page",async()=>{
  const t=await fixture();for(let i=0;i<60;i++)await t.mutation(games.create,{intentId:`bulk-${i}`,title:i===0?"Far Hidden Quest":`Other title ${i}`});
  const result=await t.query(games.search,{text:"Far Hidden Quest"});expect(result).toHaveLength(1);expect(result[0].title).toBe("Far Hidden Quest");
});

test("the first logged play moves a queued game to Active",async()=>{
  const t=await fixture(); const {id}=await t.mutation(games.create,{intentId:"first-play-create",title:"First play"});
  await t.mutation(games.logPlay,{id,intentId:"first-play"});
  expect((await t.run(ctx=>ctx.db.get("items",id)))?.status).toBe("in_progress");
});

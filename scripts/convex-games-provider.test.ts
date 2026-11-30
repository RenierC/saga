import { describe, expect, test } from "bun:test";
import { createSteamProvider } from "../convex/gameProvider";

const ok=(value:unknown)=>new Response(JSON.stringify(value),{status:200,headers:{"content-type":"application/json"}});
const details=(id:number,extra:Record<string,unknown>={})=>({[String(id)]:{success:true,data:{type:"game",steam_appid:id,name:"Fixture Game",header_image:"https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/12345/header.jpg",release_date:{date:"10 Oct, 2020"},platforms:{windows:true,mac:false,linux:true},short_description:"A <b>short</b> store summary.",genres:[{description:"Action"}],...extra}}});

// Search also probes for vertical art; these tests only care about the store lookups, so report it absent.
const searchProvider=(fetcher:(url:string)=>Promise<Response>)=>createSteamProvider(url=>url.includes("library_600x900")?Promise.resolve(new Response(null,{status:404})):fetcher(url));

describe("bounded Steam adapter",()=>{
  test("retains selected app identity, canonical Store URL and normalized facts",async()=>{
    const urls:string[]=[];const provider=searchProvider(async url=>{urls.push(url);return url.includes("storesearch")?ok({items:[{id:12345,name:"Fixture Game",type:"app"}]}):ok(details(12345))});
    const [row]=await provider.search("Fixture Game");expect(row).toMatchObject({id:"12345",title:"Fixture Game",year:2020,canonicalUrl:"https://store.steampowered.com/app/12345/",platform:"windows, linux",description:"A short store summary.",genres:["Action"]});expect(urls).toHaveLength(2);expect(urls[0]).toContain("term=Fixture+Game");
  });
  test("separates confirmed empty outcomes from HTTP, malformed and wrong-ID failures",async()=>{
    const empty=createSteamProvider(async()=>ok({items:[]}));expect(await empty.search("no result")).toEqual([]);
    const notFound=createSteamProvider(async()=>ok({"12345":{success:false}}));expect(await notFound.getById("12345")).toBeNull();
    await expect(createSteamProvider(async()=>new Response("down",{status:503})).search("x")).rejects.toThrow("HTTP 503");
    await expect(createSteamProvider(async()=>ok({items:[{id:12345,name:"x",type:"app"}]})).search("x")).rejects.toThrow("invalid game details");
    await expect(createSteamProvider(async()=>ok(details(12345,{steam_appid:99999}))).getById("12345")).rejects.toThrow("identity");
    await expect(createSteamProvider(async()=>{throw new Error("offline")}).getById("12345")).rejects.toThrow("offline");
  });
  test("bounds search candidates and validates app ID and portrait request",async()=>{
    let candidateCalls=0;const provider=searchProvider(async url=>{if(url.includes("storesearch"))return ok({items:Array.from({length:30},(_,n)=>({id:12345+n,name:`Game ${n}`,type:"app"}))});candidateCalls++;return ok(details(Number(new URL(url).searchParams.get("appids"))))});
    await provider.search("bounded");expect(candidateCalls).toBeLessThanOrEqual(8);await expect(provider.getById("../../bad")).rejects.toThrow("Invalid Steam app ID");
    let range="";const portrait=createSteamProvider(async(url,init)=>{expect(url).toBe("https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/12345/library_600x900.jpg");range=new Headers(init?.headers).get("Range")??"";return new Response(new Uint8Array([0xff,0xd8,0xff,0xc0,0,7,8,1,44,0,200,1,17,0]),{headers:{"content-type":"image/jpeg"}})});
    expect(await portrait.fetchPortrait("12345")).toEqual({url:"https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/12345/library_600x900.jpg"});expect(range).toBe("bytes=0-65535");
  });
  test("ignores non-app Store results without losing adjacent game candidates",async()=>{
    const fetchedIds:string[]=[];const provider=searchProvider(async url=>{if(url.includes("storesearch"))return ok({items:[...Array.from({length:12},(_,n)=>({id:90+n,name:`Bundle ${n}`,type:"bundle"})),{id:12345,name:"Game",type:"app"}]});const id=new URL(url).searchParams.get("appids")!;fetchedIds.push(id);return ok(details(Number(id))) });
    expect((await provider.search("game")).map(row=>row.id)).toEqual(["12345"]);expect(fetchedIds).toEqual(["12345"]);
  });
  test("skips a confirmed same-ID non-game detail and keeps the following game result",async()=>{
    const fetchedIds:string[]=[];const provider=searchProvider(async url=>{
      if(url.includes("storesearch"))return ok({items:[{id:1206340,name:"Hades Original Soundtrack",type:"app"},{id:12345,name:"Fixture Game",type:"app"}]});
      const id=Number(new URL(url).searchParams.get("appids"));fetchedIds.push(String(id));
      return id===1206340?ok({[String(id)]:{success:true,data:{type:"music",steam_appid:id,name:"Hades Original Soundtrack"}}}):ok(details(id));
    });
    expect((await provider.search("Hades")).map(row=>row.id)).toEqual(["12345"]);expect(fetchedIds).toEqual(["1206340","12345"]);
    expect(await createSteamProvider(async()=>ok({"1206340":{success:true,data:{type:"music",steam_appid:1206340,name:"Hades Original Soundtrack"}}})).getById("1206340")).toBeNull();
    await expect(createSteamProvider(async()=>ok({"1206340":{success:true,data:{type:"music",steam_appid:99999,name:"Wrong ID"}}})).getById("1206340")).rejects.toThrow("identity");
  });
  test("enforces streamed response byte limits even when content length is absent",async()=>{
    const oversized=new Response(new ReadableStream({start(controller){controller.enqueue(new Uint8Array(1_000_001));controller.close()}}));
    await expect(createSteamProvider(async()=>oversized).search("oversized")).rejects.toThrow("size limit");
  });
  test("search uses vertical art when Steam has it and falls back to the header otherwise",async()=>{
    const jpeg=new Uint8Array([0xff,0xd8,0xff,0xc0,0,7,8,3,132,2,88,1,17,0]);
    const withArt=createSteamProvider(async url=>url.includes("storesearch")?ok({items:[{id:12345,name:"Fixture Game",type:"app"}]}):url.includes("library_600x900")?new Response(jpeg,{headers:{"content-type":"image/jpeg"}}):ok(details(12345)));
    expect((await withArt.search("Fixture"))[0].posterUrl).toBe("https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/12345/library_600x900.jpg");
    const without=searchProvider(async url=>url.includes("storesearch")?ok({items:[{id:12345,name:"Fixture Game",type:"app"}]}):ok(details(12345)));
    expect((await without.search("Fixture"))[0].posterUrl).toContain("header.jpg");
  });
  test("confirmed portrait absence is distinct from retryable errors and landscape fallback",async()=>{
    const absent=createSteamProvider(async()=>new Response(null,{status:404}));expect(await absent.fetchPortrait("12345")).toBeNull();
    const failed=createSteamProvider(async()=>new Response(null,{status:503}));await expect(failed.fetchPortrait("12345")).rejects.toThrow("503");
    const landscape=createSteamProvider(async()=>new Response(new Uint8Array([0xff,0xd8,0xff,0xc0,0,7,8,1,44,1,144,1,17,0]),{headers:{"content-type":"image/jpeg"}}));expect(await landscape.fetchPortrait("12345")).toBeNull();
  });
});

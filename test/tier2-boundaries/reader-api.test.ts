import { expect, test } from "bun:test";
import { withRenderApi, fetchApi } from "../../client/src/services/ssr-api";
import { readerLayout, readerMomentCount, readerNavigation, readerSystem, startReaderDocument, visitPolicy } from "../../client/src/services/reader-api";
import { renderPlan } from "../../client/src/services/render-plan";
import { readerPath } from "../../shared/reader";
import { getDynamicFriendApplyInfo } from "../../client/src/utils/site-sections";

const url = "https://site.example";
const request = (path: string, init: RequestInit = {}) => new Request(url + path,init);
const snapshot = (title: string) => ({
  version:1,
  layout:{site:{title},music:{},profile:{},announcement:{},footer:{},anime:[]},
  system:{registrationEnabled:false,live2dGuestEnabled:false},
  navigation:[{slug:"reading",title,body:"private",icon:"test"},{slug:"draft",title:"not published",draft:1}],
  momentCount:0,
});
const pieces = (req: Request) => Promise.all([
  readerLayout(req),readerNavigation(req),readerMomentCount(req),readerSystem(req),
]);

test("document planning distinguishes export endpoints from regular slugs and retains partial visits", () => {
  for (const path of ["/","/archive/","/page/4/","/moments/3/","/posts/rss.xml","/news.xml","/administration/"]) {
    expect(renderPlan(request(path))).toBe("reader");
    expect(renderPlan(request(path,{headers:{"X-Requested-With":"swup"}}))).toBe("partial");
  }
  for (const path of ["/rss.xml","/atom.xml","/llms-full.txt?offset=10","/llms.txt","/moments/rss.xml","/moments/rss.xml/"]) {
    expect(renderPlan(request(path))).toBe("export");
  }
  for (const path of ["/admin","/admin/","/admin/ai/","/admin/write/moment/new/"]) expect(renderPlan(request(path))).toBe("admin");
  for (const path of ["/api/posts","/robots.txt","/sitemap-index.xml","/sitemap-1.xml"]) expect(renderPlan(request(path))).toBe("passthrough");
  for (const method of ["HEAD","POST","OPTIONS"]) expect(renderPlan(request("/",{method}))).toBe("partial");
  expect(readerPath(undefined,false)).toBe("/config/reader");
  expect(readerPath("anime",true)).toBe("/config/reader?section=anime&stats=1");
});

test("overlapping renders reuse one reader call per document and forward credentials only to content", async () => {
  await Promise.all(["first","second","third"].map(async title => {
    const origin = "https://" + title + ".example";
    const calls: { url:string; cookie:string|null; auth:string|null; ip:string|null }[] = [];
    const api = { async fetch(url: string, init: RequestInit) {
      const h = new Headers(init.headers);
      calls.push({ url, cookie:h.get("Cookie"),auth:h.get("Authorization"),ip:h.get("CF-Connecting-IP") });
      await new Promise(done => setTimeout(done,title === "second" ? 1 : 4));
      return Response.json({success:true,data:snapshot(title)});
    }};
    await withRenderApi({SHIRINE_SERVER:api},origin,async () => {
      const req = new Request(origin+"/anime/?section=site", { headers:{
        cookie:"session="+title, authorization:"Bearer "+title, "CF-Connecting-IP":"192.0.2.1",
      }});
      startReaderDocument(req,true);
      startReaderDocument(req,true);
      const [[layout,nav,count,system],other] = await Promise.all([pieces(req),pieces(req)]);
      expect(layout).toBe(other[0]);
      expect(layout).toEqual(snapshot(title).layout);
      expect(nav).toEqual([{slug:"reading",title,icon:"test"}]);
      expect(count).toBe(0);
      expect(system).toEqual(snapshot(title).system);
      expect(calls).toEqual([{url:origin+"/api/config/reader?section=anime&stats=1",cookie:null,auth:null,ip:null}]);
      await fetchApi("/posts",req);
      expect(calls.at(-1)).toEqual({url:origin+"/api/posts",cookie:"session="+title,auth:"Bearer "+title,ip:"192.0.2.1"});
      const next = new Request(req);
      startReaderDocument(next,false);
      await readerLayout(next);
      expect(calls.at(-1)?.url).toBe(origin+"/api/config/reader?section=anime");
      expect(calls).toHaveLength(3);
    });
  }));
});

test("an older, partial or unavailable backend falls back once per resource within the same time budget", async () => {
  const base = snapshot("invalid");
  for (const previous of [null,404,503,{}, {...base,version:2}, {...base,momentCount:-1},
    {...base,layout:{...base.layout,anime:undefined}}, {...base,layout:{...base.layout,anime:{}}},
    {...base,layout:{...base.layout,anime:null}}, {...base,layout:{...base.layout,profile:[]}},
    {...snapshot("invalid"),layout:{site:{}}},{...snapshot("invalid"),system:{}}, {...snapshot("invalid"),navigation:null}]) {
    const calls: string[] = [];
    const signals = new Set<AbortSignal | null | undefined>();
    const api = { async fetch(input:string,init:RequestInit) {
      calls.push(input);
      signals.add(init.signal);
      if (input.startsWith(url+"/api/config/reader")) {
        if (previous === null) return new Response("bad JSON");
        if (typeof previous === "number") return new Response(null,{status:previous});
        return Response.json({success:true,data:previous});
      }
      if (input.includes("/pages?")) return Response.json({success:true,data:[
        {slug:"valid",title:"survives",content:"hidden"},{slug:"hidden",title:"draft",status:"draft"},null,
      ]});
      if (input.includes("/moments?")) return Response.json({success:true,data:[{id:1},{id:2,draft:true}]});
      if (input.includes("/config/system")) return Response.json({success:true,config:{registrationEnabled:false}});
      if (input.includes("/config/site")) return Response.json({success:true,data:{site:{title:"working"}}});
      throw new Error("unknown route");
    }};
    await withRenderApi({API:api},url,async()=>{
      const req = request("/anime/");
      startReaderDocument(req,true);
      const reads = await Promise.all([pieces(req),pieces(req)]);
      expect(reads[0]).toEqual([{site:{title:"working"}},[{slug:"valid",title:"survives",icon:null}],1,{registrationEnabled:false}]);
      expect(reads[1]).toEqual(reads[0]);
      expect(calls).toHaveLength(5);
      expect(calls).toContain(url+"/api/config/site?view=layout&section=anime");
      expect(signals.size).toBe(1);
      expect([...signals][0]).toBeInstanceOf(AbortSignal);
    });
  }
});

test("friend applications require an object and ignore malformed text fields in legacy responses", async () => {
  const info = { name:"Shirine",url,avatar:"/avatar.webp",desc:"Hello" };
  const base = snapshot("friends");
  for (const value of [info, [], null, "bad"]) {
    const calls: string[] = [];
    const api = { async fetch(input:string) {
      calls.push(input);
      if (input.includes("/config/reader")) return Response.json({success:true,data:{
        ...base,layout:{...base.layout,friendApplyInfo:value},
      }});
      return Response.json({success:true,data:{site:{title:42,site:false},name:info.name,
        profile:{avatar:info.avatar,bio:info.desc},avatar:{},bio:[] }});
    }};
    await withRenderApi({API:api},url,async()=>{
      const req = request("/friends/");
      startReaderDocument(req,false);
      expect(await getDynamicFriendApplyInfo(req)).toEqual(info);
      expect(calls[0]).toBe(url+"/api/config/reader?section=friendApplyInfo");
      expect(calls).toHaveLength(value === info ? 1 : 2);
    });
  }
});

test("a partial navigation reads just its layout and failed sections remain independent", async () => {
  const calls: string[] = [];
  const api = {async fetch(input:string) {
    calls.push(input);
    if (input.includes("/config/site?")) return Response.json({success:true,data:{site:{title:"works"}}});
    return new Response(null,{status:503});
  }};
  await withRenderApi({API:api},url,async()=>{
    const req = request("/skills/",{headers:{"X-Requested-With":"swup"}});
    await Promise.all([readerLayout(req),readerLayout(req)]);
    expect(calls).toEqual([url+"/api/config/site?view=layout&section=skills"]);
    const next = request("/");
    startReaderDocument(next,true);
    expect(await pieces(next)).toEqual([{site:{title:"works"}},[],undefined,null]);
  });
});

test("partial navigation shares the layout fetch with policy without inheriting another visit or accepting string flags", async () => {
  const calls: string[] = [];
  let policy: unknown;
  const api = { async fetch(input: string, init: RequestInit) {
    calls.push(input);
    expect(new Headers(init.headers).has("cookie")).toBe(false);
    return Response.json({ success:true, data:{site:{title:"Shirine"}}, policy });
  } };
  await withRenderApi({ API:api }, url, async () => {
    const path = "/posts/demo/";
    for (const flags of [
      { readingCountsEnabled:true, registrationEnabled:false },
      { readingCountsEnabled:false, registrationEnabled:true },
      { readingCountsEnabled:"true", registrationEnabled:"false" }, undefined,
    ]) {
      policy = flags;
      calls.length = 0;
      const req = request(path, { headers: { "X-Requested-With":"swup", cookie:"private=session" } });
      const [layout, switches] = await Promise.all([readerLayout(req), visitPolicy(req)]);
      expect(layout).toEqual({site:{title:"Shirine"}});
      expect(switches.readingCountsEnabled === true).toBe(flags?.readingCountsEnabled === true);
      expect(switches.registrationEnabled).toBe(typeof flags?.registrationEnabled === "boolean" ? flags.registrationEnabled : undefined);
      expect(calls).toEqual([url+"/api/config/site?view=layout"]);
    }
  });
});

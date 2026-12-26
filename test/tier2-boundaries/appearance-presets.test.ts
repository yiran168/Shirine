import { test, expect, beforeEach, afterEach } from "bun:test";
import { createTestEnv } from "../helpers/test-env";
import { appearanceFields, appearanceLimit, validAppearance, type Appearance } from "../../shared/appearance-presets";
import { defaultLayout, readLayout, validLayout, orderWidgets, sidebarOrders } from "../../shared/reading-layout";
import { defaultCursorEffect } from "../../shared/cursor-effect";
import { writeAppearance } from "../../server/src/core/config/appearance";

let env: ReturnType<typeof createTestEnv>;
let cookie:string;
const path="/api/config/appearance";
const settings: Appearance={readingLayout:defaultLayout(),themeHue:285,liquidGlassMode:"liquid",topAppBarAlign:"left",cursorEffect:{style:"stars",intensity:30,enabled:true}};
const initial:Appearance={readingLayout:defaultLayout(),themeHue:240,liquidGlassMode:"none",topAppBarAlign:"center",cursorEffect:defaultCursorEffect()};
const get=(Cookie=cookie)=>env.requestJson(path,{headers:{Cookie}});
const save=(body:unknown,Cookie=cookie,url=path)=>env.requestJson(url,{method:"PUT",headers:{Cookie,"Content-Type":"application/json"},body:JSON.stringify(body)});
const publish=(body:unknown)=>save(body,cookie,"/api/config/site");
const preset={name:"夜色",action:"save",settings};
beforeEach(async()=>{env=createTestEnv();cookie=(await env.createSuperadmin()).cookie;});
afterEach(()=>env.close());

test("appearance presets only retain the allowed controls, never secrets, other administrators or public values",async()=>{
  const other=(await env.createSuperadmin("other")).cookie;
  const reader=(await env.createUser("reader")).cookie;
  expect((await get(reader)).status).toBe(403);
  expect((await save(preset,reader)).status).toBe(403);
  expect((await get("")).status).toBe(401);
  const extra={...settings,aiApiKey:"unrelated",publicR2Url:"https://hidden.example"};
  expect(appearanceFields(extra)).toEqual(settings);
  expect(validAppearance(extra)).toBe(false);
  expect((await save({...preset,settings:extra})).status).toBe(400);
  const saved=(await save(preset)).data.presets;
  expect(saved[0]).toMatchObject({name:preset.name,settings});
  expect((await get()).data).toMatchObject({presets:saved,previous:null});
  expect((await get(other)).data.presets).toEqual([]);
  expect((await save({action:"remove",id:saved[0].id},other)).data.presets).toEqual([]);
  expect((await get()).data.presets).toEqual(saved);
  for(const endpoint of ["site","system","site?view=layout"]) {
    expect(JSON.stringify((await env.requestJson("/api/config/"+endpoint)).data)).not.toContain(preset.name);
  }
  expect((await save({action:"remove",id:saved[0].id})).data.presets).toEqual([]);
});

test("names and capacity are bounded and concurrent inserts do not erase each other",async()=>{
  for(const name of [" ","\t","https://example.com","a".repeat(33)]) expect((await save({...preset,name})).status).toBe(400);
  const results=await Promise.all([save(preset),save({...preset,name:"午后"})]);
  expect(results.map(r=>r.status)).toEqual([200,200]);
  expect((await save({...preset,name:" 夜色 "})).status).toBe(409);
  for(let i=2;i<appearanceLimit;i++)expect((await save({...preset,name:String(i)})).status).toBe(200);
  expect((await save({...preset,name:"满了"})).status).toBe(409);
  expect((await get()).data.presets).toHaveLength(appearanceLimit);
});

test("a restore point is atomic with the appearance change and unaffected by unrelated edits or stale writes",async()=>{
  expect((await publish({...settings,previousAppearance:initial})).status).toBe(200);
  expect((await get()).data.previous).toEqual(initial);
  expect((await publish({title:"New title",musicAutoplay:false})).status).toBe(200);
  expect((await publish({previousAppearance:settings,themeHue:settings.themeHue})).status).toBe(200);
  const conflict=await publish({previousAppearance:initial,themeHue:0,title:"Stale title"});
  expect(conflict.status).toBe(409);
  expect(conflict.data.current).toEqual(settings);
  expect(await writeAppearance(env.db,"stale","{}",settings,initial)).toBe(false);
  expect((await get()).data.previous).toEqual(initial);
  expect((await publish({...initial,previousAppearance:settings})).status).toBe(200);
  expect((await get()).data.previous).toEqual(settings);
  const publicSite=(await env.requestJson("/api/config/site")).data.data;
  expect(publicSite.title).toBe("New title");
  expect(publicSite.site.themeColor.hue).toBe(240);
  expect(publicSite.site.liquidGlassMode).toBe("none");
  expect(publicSite.site.topAppBar.contentAlign).toBe("center");
  expect(publicSite.site.cursorEffect).toEqual(initial.cursorEffect);
  expect(publicSite.music.autoplay).toBe(false);
  expect((await publish({domain:"site",config:{themeColor:{hue:0}}})).status).toBe(200);
  expect((await get()).data.previous).toEqual(initial);
  expect((await publish({site:{liquidGlassMode:"crystal"}})).status).toBe(200);
  expect((await get()).data.previous).toEqual({...initial,themeHue:0});
});

test("layout presets round-trip, remain compatible with the old four fields and restore defaults",async()=>{
  const {readingLayout:_,...legacy}=initial;
  expect(validAppearance(legacy)).toBe(true);
  expect((await save({...preset,name:"旧版",settings:legacy})).status).toBe(200);
  expect((await get()).data.presets[0].settings).toEqual(initial);
  const layout={gap:8,radius:0,opacity:76,primary:[...sidebarOrders.primary].reverse(),secondary:["calendar","toc","stats"]};
  expect(validLayout(layout)).toBe(true);
  expect((await save({...preset,settings:{...legacy,readingLayout:layout}})).status).toBe(200);
  expect((await get()).data.presets[0].settings.readingLayout).toEqual(layout);
  expect((await publish({readingLayout:layout,previousAppearance:legacy})).status).toBe(200);
  const read=async()=> (await env.requestJson("/api/config/site?view=layout")).data.data.site.readingLayout;
  expect(await read()).toEqual(layout);
  for(const body of [{themeHue:1},{site:{readingLayout:defaultLayout()}},{domain:"site",config:{readingLayout:defaultLayout()}}]){
    expect((await publish({...body,previousAppearance:legacy})).status).toBe(409);
    expect(await read()).toEqual(layout);
  }
  expect((await get()).data.previous).toEqual(initial);
  expect((await publish(initial)).status).toBe(200);
  expect(await read()).toEqual(defaultLayout());
  expect((await get()).data.previous).toEqual({...initial,readingLayout:layout});
});

test("invalid styles, extra fields and broken widget lists cannot be saved in any config form",async()=>{
  const bad=[null,[],{},...[
    {gap:0},{gap:25},{gap:10.5},{radius:-1},{radius:33},{opacity:49},{opacity:101},
    {opacity:"1%;background:url(foo)"},{primary:[]},{secondary:["toc","toc","stats"]},
    {secondary:["stats","calendar","profile"]},{secondary:"stats"},{privateToken:"opaque"},
  ].map(input=>({...defaultLayout(),...input}))];
  for (const layout of bad) {
    expect(validLayout(layout)).toBe(false);
    expect(readLayout(layout)).toEqual(defaultLayout());
    expect((await save({...preset,settings:{...settings,readingLayout:layout}})).status).toBe(400);
    for(const body of [{readingLayout:layout},{site:{readingLayout:layout}},{domain:"site",config:{readingLayout:layout}}]){
      expect((await publish({...body,title:"Should not persist"})).status).toBe(400);
    }
  }
  expect((await get()).data.previous).toBeNull();
  expect((await env.requestJson("/api/config/site")).data.data.title).not.toBe("Should not persist");
});

test("sidebar positions retain their sticky behavior and page rules even when music is disabled",()=>{
  const original=[
    {type:"profile",slot:"top"},{type:"announcement",slot:"top",pages:["home"]},
    {type:"categories",slot:"sticky"},{type:"tags",slot:"sticky"},
  ] as const;
  const result=orderWidgets(original,["tags","music","categories","announcement","profile"]);
  expect(result.map(w=>w.type)).toEqual(["tags","categories","announcement","profile"]);
  expect(result.map(w=>w.slot)).toEqual(["top","top","sticky","sticky"]);
  expect(result[2]).toEqual({type:"announcement",pages:["home"],slot:"sticky"});
  expect(orderWidgets(original,null)).toEqual(original);
  expect(readLayout({...defaultLayout(),gap:24,radius:32,opacity:100}).gap).toBe(24);
});

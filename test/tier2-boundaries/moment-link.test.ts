import { expect, test } from "bun:test";
import { TestEnvironment } from "../helpers/test-env";
import { legacyMoment, momentLink, momentShareImage, momentSummary } from "../../client/src/utils/moment-link";
import { highlighted, searchItem, searchOptions, searchPage } from "../../client/src/utils/search-results";

test("Share metadata is text only and never publishes a signed object link",()=>{
  expect(momentShareImage("/images/moments/photo-1.webp")).toBe("/images/moments/photo-1.webp");
  for(const src of ["/api/blob/hidden?sig=x","https://images.example.org/pictures.jpg","//example.com/hero.avif","/images/../secret.webp"])
    expect(momentShareImage(src)).toBe("/assets/images/demo-avatar.webp");
  expect(momentSummary("出游\n::: login\nhidden\n:::\n![图片](/api/blob/private.webp?sig=hidden)\n[来源](https://someone.invalid/link)")).not.toMatch(/hidden|api|invalid|https|private/);
  expect(momentSummary("老街的傍晚")).toBe("老街的傍晚");
  const audio = ':audio-reader[山间小调]{src="/api/blob/audio/track.wav?sig=private"}';
  expect(momentSummary(audio.slice(0, 40))).toBe("♫ 山间小调");
  expect(momentSummary(audio + "\n::: login\n:audio-reader[不可见]{src=\"/api/blob/hidden\"}\n:::")).toBe("♫ 山间小调");
  expect(legacyMoment("#discussion-moment:61-comment-73")).toEqual({id:61,fragment:"#discussion-moment:61-comment-73"});
  expect(legacyMoment("#moment-42")).toEqual({id:42,fragment:""});
  for(const value of ["#moment-41x", "#moment-0", "#moment-9007199254740992", "#moment-12/else", "#moment-%27", "#discussion-moment:3-comment-1x"]) expect(legacyMoment(value)).toBeUndefined();
  expect(momentLink(61)).toBe("/moments/61/");
});

test("search highlighting keeps regex punctuation, case and markup literal",()=>{
  expect(highlighted("ＡBC. <a> abc. AbC.","abc.")).toEqual(["ＡBC. <a> ","abc."," ","AbC.",""]);
  for(const q of ["$"+"{…}","*+","[a]","?","()","(.*)+","\\", "🙂"])expect(highlighted(q,q)).toEqual(["",q,""]);
  expect(searchPage("a+b&language=#",3)).toBe("/search/?q=a%2Bb%26language%3D%23&page=3");
});

test("result links keep selected filters and show distant matches without splitting emoji",()=>{
  const opts=searchOptions(new URLSearchParams({category:"行走 + 照片",tag:"夏&风",sort:"oldest",skip:"1"}));
  const page=new URL(searchPage("红茶",2,{...opts,lang:"zh_CN"}),"https://example.org/");
  expect(Object.fromEntries(page.searchParams)).toEqual({q:"红茶",tag:"夏&风",category:"行走 + 照片",sort:"oldest",page:"2",lang:"zh_CN"});
  expect(searchPage("红茶",1,searchOptions(new URLSearchParams("sort=other&tag=%2Fapi%2Fblob%2Flink&lang=invalid")))).toBe("/search/?q=%E7%BA%A2%E8%8C%B6");
  const result=searchItem({title:"Intro",slug:"intro",description:"🙂".repeat(230)+"红茶"+"树".repeat(350)} as any,"红茶");
  expect(result.excerpt).toContain("红茶");
  expect(result.excerpt.length).toBeLessThan(214);
  expect(result.excerpt).not.toMatch(/[\uD800-\uDFFF]/u);
});

test("individual moments fetch only published content even for management sessions",async()=>{
  const env=new TestEnvironment();
  try {
    const headers={Cookie:(await env.createSuperadmin()).cookie,"Content-Type":"application/json"};
    const create=async(body:object)=>(await env.requestJson("/api/moments",{method:"POST",headers,body:JSON.stringify(body)})).data.data.id;
    const id=await create({content:"At the shore",category:"trips",tags:["summer"],commentPolicy:"login_required",images:["/images/shore.webp"]});
    const hidden=await create({content:"new private moment",draft:1});
    const item=await env.requestJson("/api/moments/"+id);
    expect(item.status).toBe(200);
    expect(item.headers.get("Cache-Control")).toContain("no-store");
    expect(item.data.data).toMatchObject({id,content:"At the shore",interaction:{policy:"login_required"},category:"trips",tags:["summer"],images:[{src:"/images/shore.webp",alt:""}]});
    expect((await env.requestJson("/api/moments/"+id,{headers})).data.data.editToken).toBeUndefined();
    for (const invalid of [hidden, "01", "0", "3?draft=1&public=0", "2wrong"]) {
      const result=await env.requestJson("/api/moments/"+invalid,{headers});
      expect(result.status).toBe(404);
      expect(JSON.stringify(result.data)).not.toContain("private moment");
    }
    const feed=await env.requestJson("/api/moments?feed=1&initial=1",{headers});
    expect(feed.data.data.map((e:any)=>e.id)).toEqual([id]);
    expect(Object.keys(feed.data.data[0]).sort()).toEqual(["content","createdAt","id"]);
    expect((await env.requestJson("/api/moments/"+id,{method:"PUT",headers,body:JSON.stringify({draft:true})})).status).toBe(200);
    expect((await env.requestJson("/api/moments/"+id)).status).toBe(404);
  }finally {env.close()}
});


test("the RSS data endpoint already omits signed URLs and hidden text before page rendering",async()=>{
  const env=new TestEnvironment();
  try{
    const content="Summer & 雨\n::: login\nqa-note-private\n:::\n![photo](/api/blob/uploads/qa-note.webp)\n[info](https://external.example/doc)";
    env.d1.sqlite.query("INSERT INTO moments(content) VALUES(?)").run(content);
    const result=await env.requestJson("/api/moments?feed=1&initial=1");
    expect(result.status).toBe(200);
    expect(result.data.data[0].content).toContain("Summer & 雨");
    expect(JSON.stringify(result.data)).not.toMatch(/signature=|qa-note|external\.example|\/api\/blob/);
    expect(JSON.stringify(result.data.data[0].content).length).toBeLessThan(200);
  }finally{env.close();}
});

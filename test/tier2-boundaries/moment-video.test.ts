import { test, beforeEach, afterEach, expect } from "bun:test";
import { TestEnvironment } from "../helpers/test-env";
import { momentVideo, storedVideo, videoFrame, suggestedVideo } from "../../shared/moment-video";
import { mediaReferences } from "../../server/src/core/media-references";

let env: TestEnvironment, manager: string;
beforeEach(async()=>{ env=new TestEnvironment(); manager=(await env.createSuperadmin()).cookie; });
afterEach(()=>env.close());
const api=(path:string,method="GET",data?:object,Cookie=manager)=>env.requestJson("/api/"+path,{
  method,headers:{ Cookie,"Content-Type":"application/json" },body:data?JSON.stringify(data):undefined
});
const url="https://www.bilibili.com/video/BV1fK4y1s7Qf/?p=3";
const video={url:url+"&source=preview",title:"Weekend",cover:"/assets/cover.webp"};
const yt="https://youtu.be/5gIf0_xpFPI";
test("canonical embeds and links can only be produced by supported IDs",()=>{
  expect(suggestedVideo("hello\n\n"+video.url)).toBe(url);
  expect(momentVideo(video)).toMatchObject({url,title:"Weekend",page:3,provider:"bilibili"});
  expect(videoFrame(momentVideo(video)!)).toStartWith("https://player.bilibili.com/player.html?bvid=BV1fK4y1s7Qf&page=3&");
  expect(videoFrame(momentVideo({url:yt})!)).toStartWith("https://www.youtube-nocookie.com/embed/5gIf0_xpFPI?");
  for (const item of [{url:"https://example.test/embed"}, {...video,cover:"//unaccepted"}, {...video,cover:"data:image/svg"}, {...video,title:"a".repeat(121)}, {url:url+"bad"}, {provider:"youtube",id:"no-url"}]) expect(momentVideo(item)).toBeNull();
  expect(storedVideo("not-json")).toBeNull();
});
test("cover changes participate in draft restore and conflict checks, text and pictures are preserved",async()=>{
  const pictures=[{src:"/other.webp",alt:"Meadow"}];
  const draft={content:"Keep this text",photos:["/other.webp"],captions:["Meadow"],videoUrl:video.url,videoTitle:video.title,videoCover:video.cover};
  const path="admin/editor/draft/moment-new";
  expect((await api(path,"PUT",{version:"",document:draft})).status).toBe(200);
  expect((await api(path)).data.draft.document).toMatchObject({...draft,videoUrl:url});
  expect((await api("moments","POST",{content:"invalid", video:{url:"https://example.com/"}})).status).toBe(400);
  const created=await api("moments","POST",{content:"Text",images:pictures,video});
  expect(created.status).toBe(200);
  const id=created.data.data.id;
  const before=(await api("moments")).data.data[0];
  expect(before.video.url).toBe(url);
  const route="moments/"+id;
  expect((await api(route,"PUT",{video:{url:yt},editToken:before.editToken})).status).toBe(200);
  expect((await api(route,"PUT",{video:null,editToken:before.editToken})).status).toBe(409);
  expect((await api(route,"PUT",{tags:["tag"]})).status).toBe(200);
  expect((await api("moments","GET",undefined,"")).data.data[0]).toMatchObject({images:pictures,video:{provider:"youtube"},content:"Text"});
  expect((await api(route,"PUT",{video:null})).data.data.video).toBeNull();
});
test("poster references are tracked and receive normal draft and publication checks",async()=>{
  const form=new FormData();
  form.set("file",Bun.file(new URL("../../client/public/assets/avatars/serie-thumb.webp",import.meta.url)),"image.webp");
  form.set("storage","r2");
  const upload=await env.requestJson("/api/upload",{method:"POST",headers:{Cookie:manager},body:form});
  const {url:cover,key}=upload.data;
  const added=await api("moments","POST",{content:"A short video",draft:true,video:{url,cover}});
  const path="moments/"+added.data.data.id;
  expect((await env.requestMedia(cover)).status).toBe(403);
  const refs=await mediaReferences(env.env,"http://localhost/api/upload",key);
  expect(JSON.stringify(refs)).toContain("moment");
  expect((await api(path,"PUT",{draft:false})).status).toBe(200);
  const guest=(await api("moments","GET",undefined,"")).data.data[0];
  expect(guest.video.cover).toContain("signature=");
  expect((await env.requestMedia(guest.video.cover)).status).toBe(200);
  expect((await api(path,"PUT",{draft:true})).status).toBe(200);
  expect((await env.requestMedia(guest.video.cover)).status).toBe(403);
});

test("multiple placements, accessibility labels, draft ordering and legacy conflict safeguards",async()=>{
  const media=[{...video,after:1},{url:yt,after:2,title:"Second"}];
  const photos=[{src:"/1.webp",alt:"One"},{src:"/2.webp",alt:"Two"}];
  const created=await api("moments","POST",{content:"Order",images:photos,videos:media});
  expect(created.status).toBe(200);
  const path="moments/"+created.data.data.id;
  const view=(await api(path,"GET",undefined,"")).data.data;
  expect(view.images).toEqual(photos);
  expect(view.videos.map((v:any)=>[v.provider,v.after])).toEqual([["bilibili",1],["youtube",2]]);
  expect(view.video.title).toBe(video.title);
  expect((await api(path,"PUT",{video:null})).status).toBe(409);
  const work={content:"Order",photos:photos.map(v=>v.src),captions:photos.map(v=>v.alt),videos:media};
  const shelf="admin/editor/draft/moment-new";
  expect((await api(shelf,"PUT",{version:"",document:work})).status).toBe(200);
  expect((await api(shelf)).data.draft.document.videos[1]).toMatchObject({after:2,title:"Second"});
  for(const bad of [[{...video,after:-1}],[{...video,after:3}],[{url:"https://example.com/",after:1}],
      [...media].reverse(),Array(7).fill(media[0])]) {
    expect((await api(path,"PUT",{videos:bad})).status).toBe(400);
  }
  expect((await api(path,"PUT",{images:[photos[0]]})).data.data.videos[1].after).toBe(1);
  expect((await api(path,"PUT",{videos:[]})).data.data.video).toBeNull();
});

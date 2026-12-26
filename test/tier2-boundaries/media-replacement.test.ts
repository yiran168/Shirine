import { afterEach, beforeEach, expect, test } from "bun:test";
import { TestEnvironment } from "../helpers/test-env";
import { planReplacement } from "../../server/src/core/media-replacement";

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6wS8AAAAASUVORK5CYII=", "base64");
let env:TestEnvironment;
let cookie:string;
const path="/api/upload/replacement";
const original="uploads/shared.png", src="/api/blob/"+original;
const list=(Cookie=cookie)=>env.requestJson(path+"?key="+encodeURIComponent(original),{headers:{Cookie}});
const one=(sql:string)=>env.d1.sqlite.query(sql).get() as any;
const change=(ref:unknown,Cookie=cookie,bytes=png)=>{
  const body=new FormData();
  body.set("file",new File([bytes],"after.png",{type:"image/png"}));
  body.set("original",original);
  body.set("reference",JSON.stringify(ref));
  body.set("storage","r2");
  return env.requestJson(path,{method:"POST",headers:{Cookie},body});
};
beforeEach(async()=>{
  env=new TestEnvironment();
  env.d1.sqlite.exec("PRAGMA foreign_keys=ON");
  cookie=(await env.createSuperadmin()).cookie;
  await env.storage.put(original,png,{httpMetadata:{contentType:"image/png"}});
});
afterEach(()=>env.close());

test("a private album can replace both cover and photo while a public article keeps the old file",async()=>{
  await env.createPost({image:src,content:"unchanged"});
  await env.createAlbum({cover:src,permissionType:"login_required",photos:[{url:src,title:"山色"}]});
  const report=await list();
  expect(report.status).toBe(200);
  expect(report.data.total).toBe(2);
  const album=report.data.targets.find((item:any)=>item.kind==="album");
  expect(album).toMatchObject({restricted:true,occurrences:2});
  const saved=await change(album);
  expect(saved.status).toBe(200);
  const url=saved.data.url.split("?")[0];
  expect(saved.data.url).toContain("signature=");
  expect(url).toStartWith("/api/blob/uploads/");
  expect(url).not.toContain("?");
  expect(one("SELECT cover FROM albums").cover).toBe(url);
  expect(one("SELECT url,title FROM album_photos")).toMatchObject({url,title:"山色"});
  expect(one("SELECT image FROM posts").image).toBe(src);
  expect(await env.storage.get(original)).toBeTruthy();
  expect((await env.request(saved.data.url)).status).toBe(401);
  expect((await change(album)).status).toBe(409);
});

test("signed and plain references update together without touching offsite copies, old keys or revisions",async()=>{
  const originalText="Notes ![image]("+src+"?expires=33&signature="+"a".repeat(64)+") "+src+".other https://other.example"+src;
  await env.createPost({image:src,content:originalText});
  const ref=(await list()).data.targets[0];
  expect(ref.occurrences).toBe(2);
  const res=await change(ref);
  expect(res.status).toBe(200);
  const current=one("SELECT image,content FROM posts");
  expect(current.image).toBe(res.data.url.split("?")[0]);
  expect(current.content).toBe("Notes ![image]("+current.image+") "+src+".other https://other.example"+src);
  expect(one("SELECT image,content FROM post_revisions")).toMatchObject({image:src,content:originalText});
  expect(one("SELECT body FROM post_public_text").body).toContain("notes");
  const history=(await list()).data.targets[0];
  expect(history.kind).toBe("revision");
  expect(history.revision).toBeUndefined();
  expect((await change(history)).status).toBe(409);
});

test("manager only, current versions and matching permissions at commit",async()=>{
  const reader=await env.createUser("reader");
  await env.createPost({image:src});
  const ref=(await list()).data.targets[0];
  expect((await list(reader.cookie)).status).toBe(403);
  expect((await change(ref,reader.cookie)).status).toBe(403);
  expect((await change({...ref,kind:"__proto__"})).status).toBe(409);
  const plan=await planReplacement(env.env,"https://shirine.example/api/upload",original,ref);
  expect(plan).toBeTruthy();
  env.d1.sqlite.exec("UPDATE posts SET permission_type='login_required'");
  expect((await change(ref)).status).toBe(409);
  const manager=one("SELECT id,username,role,session_version AS sessionVersion FROM users WHERE role='superadmin'");
  expect(await plan!.commit(manager,"uploads/new.png")).toBe(false);
  expect(one("SELECT image FROM posts").image).toBe(src);
  expect(one("SELECT count(*) n FROM post_revisions").n).toBe(0);
});

test("new copies for separate references, including profile, page and moment, do not share keys",async()=>{
  env.d1.sqlite.query("INSERT INTO site_configs(key,value) VALUES('profile',?)").run(JSON.stringify({avatar:src}));
  env.d1.sqlite.query("INSERT INTO moments(content,images) VALUES('rain',?)").run(JSON.stringify([src]));
  env.d1.sqlite.query("INSERT INTO pages(title,slug,content) VALUES('about','about',?)").run("![image]("+src+")");
  const {targets}= (await list()).data;
  expect(targets).toHaveLength(3);
  const urls=new Set<string>();
  for (const ref of targets) {
    const response=await change(ref);
    expect(response.status).toBe(200);
    urls.add(response.data.url);
  }
  expect(urls.size).toBe(3);
  expect((await list()).data.total).toBe(0);
});


test("an image at the limit still fits in a replacement form, over-limit files never replace it",async()=>{
  await env.createPost({image:src});
  const ref=(await list()).data.targets[0];
  const bytes=Buffer.alloc(10*1024*1024+1);
  png.copy(bytes);
  const tooLarge=await change(ref,cookie,bytes);
  expect(tooLarge.data.code).toBe("UPLOAD_SIZE");
  expect(one("SELECT image FROM posts").image).toBe(src);
  const saved=await change(ref,cookie,bytes.subarray(0,-1));
  expect(saved.status).toBe(200);
  expect(one("SELECT image FROM posts").image).not.toBe(src);
});


test("ambiguous legacy photos stay visible but read-only in the replacement list",async()=>{
  const album=await env.createAlbum({photos:[{url:src}]});
  env.d1.sqlite.query("INSERT INTO album_photos(album_id,url) VALUES(?,?)")
    .run(album.id,src+"?expires=12&signature="+"b".repeat(64));
  const report=(await list()).data;
  expect(report.total).toBe(1);
  expect(report.targets[0].revision).toBeUndefined();
  expect((await change(report.targets[0])).status).toBe(409);
  expect(one("SELECT count(*) n FROM album_photos").n).toBe(2);
});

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

const grouped = (refs:unknown[],storage="r2",Cookie=cookie) => {
  const body = new FormData();
  body.set("file",new File([png],"after.png",{type:"image/png"}));
  body.set("original",original);
  body.set("references",JSON.stringify(refs));
  body.set("storage",storage);
  return env.requestJson(path,{method:"POST",headers:{Cookie},body});
};

test("multi-page selections skip history and use per-target versions, even when the set stays the same",async()=>{
  for (let i=0; i<10; i++) await env.createPost({image:src,slug:"batch-"+i,content:i===0?"::: login\n"+src+"\n:::":"hello"});
  const first=(await list()).data;
  const second=(await env.requestJson(path+"?key="+encodeURIComponent(original)+"&page=2",{headers:{Cookie:cookie}})).data;
  expect(first.total).toBe(10);
  expect(first.snapshot).toBe(second.snapshot);
  expect(first.targets[0].restricted).toBe(true);
  expect(second.targets).toHaveLength(2);
  const refs=[first.targets[0],...second.targets];
  env.d1.sqlite.query("UPDATE posts SET title='edits' WHERE id=?").run(refs[1].id);
  const res=await grouped(refs);
  expect(res.status).toBe(200);
  expect(res.data.results.map((item:any)=>item.status)).toEqual(["updated","changed","updated"]);
  expect(JSON.stringify(res.data)).not.toContain("uploads/");
  expect(one("SELECT count(DISTINCT image) n FROM posts").n).toBe(3);
  expect(one("SELECT count(*) n FROM post_revisions").n).toBe(2);
  expect(one("SELECT image FROM posts WHERE title='edits'").image).toBe(src);
  expect((await list()).data.snapshot).not.toBe(first.snapshot);
  expect((await grouped(refs)).data.results.every((r:any)=>r.status==="changed")).toBe(true);
  expect(one("SELECT count(*) n FROM post_revisions").n).toBe(2);
  expect((await env.storage.list()).objects.length).toBe(3);
});

test("malformed, duplicate, over-budget or unauthorized batches are rejected before any write",async()=>{
  await env.createPost({image:src});
  const ref=(await list()).data.targets[0];
  for (const refs of [[],[ref,ref],[ref,null],[ref,{...ref,kind:"revision"}],[ref,{...ref,kind:"site",id:"secret"}],
    [...Array(5)].map((_,i)=>({...ref,id:String(i+1)}))]) expect((await grouped(refs)).status).toBe(400);
  const reader = await env.createUser("reader");
  expect((await grouped([ref],"r2",reader.cookie)).status).toBe(403);
  expect((await grouped([ref],"")).status).toBe(400);
  expect(one("SELECT image FROM posts").image).toBe(src);
  expect((await env.storage.list()).objects.length).toBe(1);
});

test("R2 to S3 partial failures retry only pending references, with no shared object or endpoint leak",async()=>{
  const channel = { id:"photos",name:"S3",provider:"custom",endpoint:"https://s3.storage.example",
    bucket:"blog-photos",region:"us-east-1",pathStyle:true,enabled:true,accessKeyId:"TEST_ACCESS_KEY",secretAccessKey:"TEST_SECRET_KEY" };
  const config=await env.requestJson("/api/storage",{method:"PUT",headers:{Cookie:cookie,"Content-Type":"application/json"},
    body:JSON.stringify({channel,defaultId:"r2"})});
  expect(config.status).toBe(200);
  await env.createPost({image:src});
  await env.createAlbum({cover:src,permissionType:"points_required",photos:[{url:src}]});
  const refs=(await list()).data.targets;
  const fetcher=globalThis.fetch;
  const transfers:string[]=[];
  globalThis.fetch=(async(input:RequestInfo|URL)=>{
    const req=input as Request;
    const address=new URL(req.url);
    expect(address.hostname).toBe("s3.storage.example");
    expect(req.method).toBe("PUT");
    expect(req.headers.get("Authorization")).toContain("AWS4-HMAC-SHA256");
    expect(Buffer.from(await req.arrayBuffer())).toEqual(png);
    transfers.push(address.pathname);
    return new Response(null,{status:transfers.length===2 ? 503 : 200});
  }) as typeof fetch;
  try {
    const res=await grouped(refs,"photos");
    expect(res.data.results.map((item:any)=>item.status)).toEqual(["updated","failed"]);
    expect(JSON.stringify(res.data)).not.toContain("s3.storage.example");
    expect(one("SELECT image FROM posts").image).toBe(src);
    const album=one("SELECT cover FROM albums").cover;
    expect(album).toStartWith("/api/blob/_storage/photos/");
    expect(one("SELECT url FROM album_photos").url).toBe(album);
    expect((await grouped([refs[1]],"photos")).data.results[0].status).toBe("updated");
    expect(one("SELECT image FROM posts").image).not.toBe(album);
    expect(one("SELECT count(*) n FROM storage_media").n).toBe(2);
    expect(new Set(transfers).size).toBe(3);
    expect(await env.storage.get(original)).toBeTruthy();
  } finally {globalThis.fetch=fetcher;}
});

test("a change during S3 transfer or a revoked session rolls back the new object without touching the source",async()=>{
  const channel={id:"archive",name:"Archive",provider:"custom",endpoint:"https://store.example",bucket:"blog-photos",
    region:"us-east-1",pathStyle:true,enabled:true,accessKeyId:"TEST_ACCESS_KEY",secretAccessKey:"TEST_SECRET_KEY"};
  expect((await env.requestJson("/api/storage",{method:"PUT",headers:{Cookie:cookie,"Content-Type":"application/json"},
    body:JSON.stringify({channel,defaultId:"r2"})})).status).toBe(200);
  await env.createPost({image:src,content:"original public note",slug:"batch-1"});
  await env.createPost({image:src,content:"second public note",slug:"batch-2"});
  const refs=(await list()).data.targets;
  expect(refs).toHaveLength(2);
  const prior=globalThis.fetch;
  const created:string[]=[],removed:string[]=[];
  globalThis.fetch=(async(input:RequestInfo|URL)=>{
    const req=input as Request;
    const url=new URL(req.url);
    if(url.hostname!=="store.example") throw new Error("unexpected destination");
    if(req.method==="DELETE") removed.push(url.pathname);
    else if(req.method==="PUT") {
      created.push(url.pathname);
      if (created.length===1) {
        env.d1.sqlite.query("UPDATE posts SET permission_type='login_required' WHERE id=?").run(Number(refs[0].id));
      } else {
        env.d1.sqlite.exec("UPDATE users SET session_version=session_version+1 WHERE role='superadmin'");
      }
    } else throw new Error("unexpected method");
    return new Response(null,{status:200});
  }) as typeof fetch;
  try {
    const response=await grouped(refs,"archive");
    expect(response.data.results.map((r:any)=>r.status)).toEqual(["changed","changed"]);
    expect(created).toHaveLength(2);
    expect(removed).toEqual(created);
    expect(one("SELECT count(*) n FROM storage_media").n).toBe(0);
    expect(one("SELECT count(*) n FROM post_revisions").n).toBe(0);
    expect(one("SELECT count(*) n FROM posts WHERE image='"+src+"'").n).toBe(2);
    expect(await env.storage.get(original)).toBeTruthy();
    expect((await grouped(refs,"archive")).status).toBe(401);
    expect(created).toHaveLength(2);
  } finally {globalThis.fetch=prior;}
});

test("a fresh, separately authorized key for each public, member, points and login-block reference",async()=>{
  await env.createPost({image:src,slug:"open"});
  await env.createPost({image:src,slug:"signin",permissionType:"login_required"});
  await env.createAlbum({cover:src,photos:[{url:src}],permissionType:"points_required",requiredPoints:5});
  await env.createPost({slug:"part",content:"Public\n\n::: login\n![]("+src+")\n:::"});
  const refs=(await list()).data.targets;
  expect(refs.filter((ref:any)=>ref.restricted)).toHaveLength(3);
  expect((await grouped(refs)).data.results.map((r:any)=>r.status)).toEqual(Array(4).fill("updated"));
  const open=one("SELECT image FROM posts WHERE slug='open'").image;
  const signin=one("SELECT image FROM posts WHERE slug='signin'").image;
  const paid=one("SELECT cover FROM albums").cover;
  const part=one("SELECT content FROM posts WHERE slug='part'").content.match(/!\[\]\(([^)]+)\)/)[1];
  expect(new Set([open,signin,paid,part]).size).toBe(4);
  expect((await env.requestMedia(open)).status).toBe(200);
  for(const path of [signin,paid,part]) expect((await env.requestMedia(path)).status).toBe(401);
  const member=(await env.createUser("member")).cookie;
  for(const path of [signin,part]) expect((await env.requestMedia(path,{headers:{Cookie:member}})).status).toBe(200);
  expect((await env.requestMedia(paid,{headers:{Cookie:member}})).status).toBe(403);
  expect((await env.requestMedia(src)).status).not.toBe(200);
  expect(one("SELECT count(*) n FROM post_revisions").n).toBe(3);
  expect(await env.storage.get(original)).toBeTruthy();
});

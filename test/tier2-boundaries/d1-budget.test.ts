import { afterEach, beforeEach, expect, test } from "bun:test";
import { TestEnvironment } from "../helpers/test-env";
import { seedPresetData, PRESET_PAGES } from "../../server/src/db/seed";
import { PRESET_ALBUMS, PRESET_FRIENDS, PRESET_MOMENTS, PRESET_POSTS } from "../../server/src/db/seed-data";
import { ensureD1Schema } from "../../server/src/db/migrate";

let env:TestEnvironment;
beforeEach(()=>{env=new TestEnvironment();});
afterEach(()=>env.close());
const one=(sql:string)=>env.d1.sqlite.query(sql).get() as any;

test("preset initialization and additive migrations fit a free invocation and preserve existing edits",async()=>{
  const owner=await env.createSuperadmin();
  let calls=0;
  const db=env.env.DB;
  const prepare=db.prepare.bind(db), batch=db.batch.bind(db);
  db.batch=(async(list:D1PreparedStatement[])=>{calls++;return batch(list);}) as typeof db.batch;
  db.prepare=(query:string)=>{
    const stmt=prepare(query);
    for(const key of ["first","all","raw","run"] as const) {
      const fn=stmt[key].bind(stmt);
      (stmt as any)[key]=(...args:any[])=>{calls++;return (fn as any)(...args);};
    }
    return stmt;
  };
  const counts={posts:PRESET_POSTS.length,albums:PRESET_ALBUMS.length,
    photos:PRESET_ALBUMS.reduce((sum,a)=>sum+a.photos.length,0),pages:PRESET_PAGES.length,
    friends:PRESET_FRIENDS.length,moments:PRESET_MOMENTS.length};
  expect(await seedPresetData(env.db,false,db)).toEqual(counts);
  expect(calls).toBeLessThanOrEqual(5);
  expect(one("SELECT uid FROM posts").uid).toBe(owner.id);
  expect(one("SELECT COUNT(*) n FROM post_public_text").n).toBeGreaterThan(0);
  expect(one("SELECT COUNT(*) n FROM album_photos").n).toEqual(counts.photos);
  env.d1.sqlite.exec("UPDATE posts SET title='owner-edit'; DELETE FROM album_photos; INSERT INTO pages(slug,title,content) VALUES ('skills','archive','legacy');");
  calls=0;
  expect(Object.values(await seedPresetData(env.db,false,db)).every(n=>n===0)).toBe(true);
  expect(calls).toBeLessThanOrEqual(5);
  expect(one("SELECT title FROM posts").title).toBe("owner-edit");
  expect(one("SELECT COUNT(*) n FROM album_photos").n).toBe(0);
  expect(one("SELECT content FROM pages WHERE slug='skills'").content).toBe("legacy");
  expect(await seedPresetData(env.db,true,db)).toEqual(counts);
  expect(one("SELECT COUNT(*) n FROM album_photos").n).toEqual(counts.photos);
});

test("oversized UTF-8 content is rejected before it can partially change the site",async()=>{
  const owner=await env.createSuperadmin();
  const send=(route:string,data:object,method="POST")=>env.requestJson("/api/"+route,{
    method,headers:{Cookie:owner.cookie,"Content-Type":"application/json"},body:JSON.stringify(data)
  });
  const text="图".repeat(670000);
  for (const [url,body] of [
    ["posts",{title:"big",content:text}],
    ["moments",{content:text}],
    ["pages",{slug:"large",title:"large",content:text}],
    ["albums",{title:"large",photos:[{url:"/a",description:text}]}],
  ] as const) {
    const response=await send(url,body);
    expect(response.status).toBe(413);
    expect(response.data.code).toBe("CONTENT_TOO_LARGE");
    expect(one("SELECT COUNT(*) n FROM "+url).n).toBe(0);
  }
  const post=await env.createPost({title:"before",content:"old"});
  env.d1.sqlite.query("UPDATE posts SET description=? WHERE id=?").run("图".repeat(400000),post.id);
  expect((await send("posts/"+post.id,{content:"文".repeat(300000)},"PUT")).status).toBe(413);
  expect(one("SELECT content FROM posts").content).toBe("old");
  expect(one("SELECT COUNT(*) n FROM post_revisions").n).toBe(0);
});

test("only managers see database usage from D1 metadata in the detailed overview",async()=>{
  const owner=await env.createSuperadmin();
  const staff=await env.createUser("assistant");
  env.d1.sqlite.query("UPDATE users SET role='admin', workspace_access='read' WHERE id=?").run(staff.id);
  const read=async(cookie:string)=>(await env.requestJson("/api/admin/stats?activity=1",{headers:{Cookie:cookie}})).data.overview;
  expect((await read(owner.cookie)).databaseBytes).toBeGreaterThan(0);
  expect(await read(staff.cookie)).not.toHaveProperty("databaseBytes");
  expect((await env.requestJson("/api/admin/stats?activity=1")).status).toBe(401);
});

test("an old moment table is upgraded once without loss and unrelated errors are surfaced",async()=>{
  env.d1.sqlite.exec("INSERT INTO moments(content) VALUES ('early post'); ALTER TABLE moments DROP COLUMN category;");
  await ensureD1Schema(env.env.DB);
  expect(one("SELECT content,category FROM moments")).toEqual({content:"early post",category:""});
  await ensureD1Schema(env.env.DB);
  env.d1.sqlite.exec("UPDATE moments SET category='Test'");
  await ensureD1Schema(env.env.DB);
  expect(one("SELECT category FROM moments").category).toBe("Test");
  await expect(ensureD1Schema({...env.env.DB,batch:async()=>{throw new Error("unavailable")},prepare:env.env.DB.prepare.bind(env.env.DB)} as D1Database))
    .rejects.toThrow("unavailable");
});

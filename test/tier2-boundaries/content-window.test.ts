import { afterEach, beforeEach, expect, test } from "bun:test";
import { TestEnvironment } from "../helpers/test-env";
import { collectWindows } from "../../client/src/utils/content-window";

let env:TestEnvironment;
beforeEach(()=>{env=new TestEnvironment();});
afterEach(()=>env.close());

async function list(path:string,cookie="") {
  const calls:number[]=[];
  const result=await collectWindows(async offset=>{
    calls.push(offset);
    const response=await env.requestJson(path+(path.includes("?")?"&":"?")+"offset="+offset,{headers:{Cookie:cookie}});
    expect(response.status).toBe(200);
    return response.data;
  });
  if (!result) throw new Error("incomplete list");
  return {calls,rows:result.data};
}

test("moments keep the first render short and page all published records, including older likes and categories",async()=>{
  const admin=await env.createSuperadmin();
  const db=env.d1.sqlite;
  for(let i=1;i<=217;i++) {
    db.query("INSERT INTO moments(content,category,draft,created_at) VALUES(?,?,?,?)").run("Entry "+i,"cat"+i,i===199?1:0,100);
  }
  db.exec("INSERT INTO discussion_threads(key,moment_id) VALUES('moment:3',3); INSERT INTO discussion_comments(thread_key,guest_name,content) VALUES ('moment:3','Guest','Hello')");
  db.exec(`UPDATE moments SET tags='["tail", " tail ", null]' WHERE id=3;
    UPDATE moments SET tags='["secret"]' WHERE draft=1;
    UPDATE moments SET tags='invalid' WHERE id=4`);
  const initial=(await env.requestJson("/api/moments?public=1&initial=1",{headers:{Cookie:admin.cookie}})).data;
  expect(initial.nextOffset).toBe(10);
  expect(initial.data).toHaveLength(10);
  expect(initial.filters.total).toBe(216);
  expect(initial.filters.categories).toContain("cat3");
  expect(initial.filters.categories).not.toContain("cat199");
  expect(initial.filters.tags).toEqual(["tail"]);
  expect((await env.requestJson("/api/moments?public=1&offset=10")).data.filters).toBeUndefined();
  const {rows,calls}=await list("/api/moments?public=1",admin.cookie);
  expect(calls).toEqual([0,100,200]);
  expect(rows).toHaveLength(216);
  expect(rows.some(m=>m.draft || m.editToken)).toBe(false);
  expect(rows[0].id).toBe(217);
  expect(rows.at(-3)).toMatchObject({id:3,category:"cat3",interaction:{comments:1}});
  expect((await list("/api/moments",admin.cookie)).rows).toHaveLength(217);
  expect(env.peakD1Queries).toBeLessThan(15);
});

test("UTF-8 response budgets keep big bodies separate, omit managed pages and keep legal metadata",async()=>{
  const admin=await env.createSuperadmin();
  const db=env.d1.sqlite;
  const big="花".repeat(460000);
  for(let n=1;n<=3;n++) {
    db.query("INSERT INTO pages(slug,title,content) VALUES (?,?,?)").run("page-"+n,"Page",big);
    db.query("INSERT INTO posts(slug,title,content) VALUES (?,?,?)").run("post-"+n,"Post",big);
    db.query("INSERT INTO moments(content) VALUES (?)").run(big+n);
  }
  db.exec("INSERT INTO pages(slug,title,content) VALUES('skills','Skills','old')");
  for (const path of ["/api/pages","/api/posts?window=1","/api/moments"]) {
    const {calls,rows}=await list(path,admin.cookie);
    expect(calls).toEqual([0,1,2]);
    expect(rows).toHaveLength(3);
    expect(rows.every(item=>item.content.startsWith("花"))).toBe(true);
  }
  const brief=await list("/api/posts?window=1&view=metadata",admin.cookie);
  expect(brief.calls).toEqual([0]);
  expect(brief.rows.every(item=>item.content==="")).toBe(true);
  db.exec("UPDATE posts SET draft=1 WHERE id=2");
  expect((await list("/api/posts?public=1&window=1&view=metadata",admin.cookie)).rows).toHaveLength(2);
});

test("album windows preserve counts, earlier purchases and hidden albums in the correct view",async()=>{
  const admin=await env.createSuperadmin();
  const reader=await env.createUser("collector");
  const db=env.d1.sqlite;
  for (let id=1;id<=224;id++) {
    db.query("INSERT INTO albums(title,cover,permission_type,created_at) VALUES(?,?,'points_required',1)").run("Trip "+id,"/api/blob/uploads/"+id+".jpg");
  }
  db.exec("UPDATE albums SET hidden=1 WHERE id=10; UPDATE albums SET draft=1 WHERE id=9; INSERT INTO album_photos(album_id,url) VALUES (2,'sample.jpg')");
  db.query("INSERT INTO album_unlocks(user_id,album_id,points_spent) VALUES(?,2,1)").run(reader.id);
  const {calls,rows}=await list("/api/albums",reader.cookie);
  expect(calls).toEqual([0,200]);
  expect(rows).toHaveLength(222);
  expect(rows.at(-2)).toMatchObject({id:2,photoCount:1,isPurchased:true,isUnlocked:true});
  expect((await list("/api/albums?public=1",admin.cookie)).rows).toHaveLength(222);
  expect((await list("/api/albums",admin.cookie)).rows).toHaveLength(224);
  expect(env.peakD1Queries).toBeLessThan(16);
});

test("post windows retain older purchases and mark working copies only in the dashboard",async()=>{
  const admin=await env.createSuperadmin();
  const reader=await env.createUser("collector");
  const db=env.d1.sqlite;
  db.exec(`WITH RECURSIVE i(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM i WHERE n<503)
    INSERT INTO posts(slug,title,content,permission_type,created_at)
      SELECT 'post-'||n,'Post','body','points_required',1 FROM i`);
  db.query("INSERT INTO post_unlocks(user_id,post_id,points_spent) VALUES(?,2,1),(?,501,1)").run(reader.id,reader.id);
  db.query("INSERT INTO editor_drafts(user_id,slot,post_id,version,document) VALUES(?,?,2,'v',?)")
    .run(admin.id,"post:2",JSON.stringify({content:"unpublished"}));
  const path="/api/posts?window=1&view=metadata";
  const {calls,rows}=await list(path,reader.cookie);
  expect(calls).toEqual([0,500]);
  expect(rows.filter(item=>item.isPurchased && item.isUnlocked).map(item=>item.id)).toEqual([501,2]);
  expect(rows.at(-1)).toMatchObject({id:1,isPurchased:false,isUnlocked:false});
  const edits=(await list(path,admin.cookie)).rows.filter(item=>item.unpublishedChanges);
  expect(edits.map(item=>item.id)).toEqual([2]);
  const publicList=(await list(path+"&public=1",admin.cookie)).rows;
  expect(publicList.some(item=>"unpublishedChanges" in item || "commentCount" in item)).toBe(false);
  expect(env.peakD1Queries).toBeLessThan(16);
});

test("clients handle old APIs but reject stalled windows, cancellation and partial metadata",async()=>{
  const sample=[{id:9},{id:8}];
  const first={success:true,data:sample,legal:{terms:7},nextOffset:2};
  const merged=await collectWindows(async offset=>offset ? {success:true,data:[{id:7}]} : first);
  expect(merged?.data.map(row=>row.id)).toEqual([9,8,7]);
  expect(merged?.legal).toEqual(first.legal);
  expect(await collectWindows(async()=>first)).toBeNull();
  expect(await collectWindows(async()=>first,1)).toMatchObject(first);
  expect(await collectWindows(async()=>first,2)).toBeNull();
  expect(await collectWindows(async offset=>offset ? null : first)).toBeNull();
  expect(await collectWindows(async()=>({...first,nextOffset:-1}))).toBeNull();
  expect((await collectWindows(async()=>({success:true,data:sample})))?.data).toEqual(sample);
});

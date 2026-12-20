import { afterEach, beforeEach, expect, test } from "bun:test";
import { TestEnvironment } from "../helpers/test-env";
import { siteDay, dayStart, dayDate, weekStart, calendarSpan, writingDay, orderWriting } from "../../shared/writing-calendar";

let env: TestEnvironment, manager: string;
const today = siteDay();
const request = (url:string, Cookie=manager, body?:unknown) => env.requestJson("/api/"+url,{
  headers:{Cookie,"Content-Type":"application/json"},method:body?"PUT":"GET",body:body?JSON.stringify(body):undefined
});
const calendar=async()=> (await request("admin/writing-calendar")).data.data;
beforeEach(async()=>{
  env = new TestEnvironment();
  manager=(await env.createSuperadmin()).cookie;
  const insert=env.d1.sqlite.query("INSERT INTO posts(slug,title,content,created_at,updated_at,draft) VALUES(?,?,?,?,?,?)");
  insert.run("previous","Old","Never fetch this text",dayStart(today)-1,dayStart(today)+3,0);
  insert.run("today","New","Today text",dayStart(today),dayStart(today)+2,0);
  insert.run("pending","Pending","Draft",dayStart(today)-1,dayStart(today)+4,1);
  env.d1.sqlite.query("INSERT INTO moments(content,created_at,updated_at,draft) VALUES(?,?,?,1)").run("old draft",dayStart(today)-4,dayStart(today)-4);
});
afterEach(()=>env.close());

test("Shanghai day boundaries match overview, exclude drafts, no content in the summary",async()=>{
  const day=siteDay(Date.parse("2026-08-31T16:00:00.000Z"));
  expect(dayDate(day).toISOString().slice(0,10)).toBe("2026-09-01");
  expect(dayDate(weekStart(day)).getUTCDay()).toBe(1);
  const result=await calendar();
  expect(result.week).toBe(weekStart(today));
  expect(result.start).toBe(result.week+7-calendarSpan);
  expect(JSON.stringify(result)).not.toContain("Never fetch");
  expect(result.counts).toHaveLength(3);
  const list=(await request("posts?view=metadata")).data.data;
  const chart=(await request("admin/stats?activity=1")).data.overview.activity;
  for(const entry of result.counts) {
    expect(list.filter((row:any)=>writingDay(row,entry))).toHaveLength(entry.total);
    if (entry.measure==="published") expect(chart).toContainEqual({day:entry.day,kind:entry.kind,total:entry.total});
  }
  expect(list.find((row:any)=>writingDay(row,{day:today,measure:"updated"})).slug).toBe("previous");
});
test("draft release sets the first publication once and never counts as an edit on the same day",async()=>{
  for(const path of ["posts/3","moments/1"]) expect((await request(path,manager,{draft:false})).status).toBe(200);
  const result=await calendar();
  expect(result.counts).toContainEqual({kind:"posts",measure:"published",total:2,day:today});
  expect(result.counts).toContainEqual({kind:"moments",measure:"published",total:1,day:today});
  expect(result.counts.filter((row:any)=>row.measure==="updated")).toEqual([{kind:"posts",measure:"updated",total:1,day:today}]);
  for (const draft of [true,false]) expect((await request("posts/1",manager,{draft})).status).toBe(200);
  expect((await calendar()).counts).toContainEqual({kind:"posts",measure:"published",total:1,day:today-1});
});
test("only staff read aggregates; a bounded 12-week range and valid week are required",async()=>{
  const reader=await env.createUser();
  const url="admin/writing-calendar";
  expect((await request(url,"")).status).toBe(401);
  expect((await request(url,reader.cookie)).status).toBe(403);
  env.d1.sqlite.query("UPDATE users SET role='admin',workspace_access='read' WHERE id=?").run(reader.id);
  expect((await request(url,reader.cookie)).status).toBe(200);
  for (const value of ["bad","0",weekStart(today)+1,weekStart(today)+7]) expect((await request(url+"?week="+value)).status).toBe(400);
  expect((await request(url+"?week="+(weekStart(today)-calendarSpan))).data.data.counts).toEqual([]);
});
test("sort comments without counting deleted comments and without sending staff totals to readers",async()=>{
  env.d1.sqlite.exec("INSERT INTO discussion_threads(key,post_id) VALUES ('post:1',1); INSERT INTO discussion_comments(thread_key,content,deleted) VALUES ('post:1','ok',0),('post:1','deleted',1)");
  const data=(await request("posts?view=metadata")).data.data;
  const sorted=orderWriting<any>(data,"comments");
  expect(sorted[0]).toMatchObject({id:1,commentCount:1});
  expect((await request("posts?view=metadata","")).data.data.every((p:any)=>!("commentCount" in p))).toBe(true);
  expect(orderWriting([{id:1,interaction:{comments:1}},{id:2,interaction:{comments:6}}],"comments")[0].id).toBe(2);
  expect(orderWriting(sorted.filter(p=>!p.draft),"updatedAt")[0].id).toBe(1);
});

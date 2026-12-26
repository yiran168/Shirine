import { afterEach, beforeEach, expect, test } from "bun:test";
import { TestEnvironment, type CreatedUser } from "../helpers/test-env";
import { dayStart, siteDay } from "../../shared/writing-calendar";

const desk = "/api/admin/performance", discussions = "/api/discussions/";
let env: TestEnvironment, owner: CreatedUser, reader: CreatedUser, member: CreatedUser, post: string;
beforeEach(async () => {
  env = new TestEnvironment();
  owner = await env.createSuperadmin();
  member = await env.createUser("member");
  reader = await env.createUser("desk");
  env.d1.sqlite.query("UPDATE users SET role='admin', workspace_access='read' WHERE id=?").run(reader.id);
  post = "post:" + (await env.createPost({title: "West Lake"})).id;
  env.d1.sqlite.exec("INSERT INTO moments (content) VALUES ('Message https://private.example/abc'),('Other')");
});
afterEach(() => env.close());
const call = (url: string,user?: CreatedUser,body?: object,method=body ? "POST" : "GET") => env.requestJson(url,{
  method,headers:{"Content-Type":"application/json", Cookie:user?.cookie ?? ""},body:body && JSON.stringify(body),
});
const toggle = (enabled: boolean, user = owner) => call(desk,user,{enabled},"PUT");
const read = (key: string, user?: CreatedUser) => call(discussions + key + "/read",user,{});
const rows = async (search = "") => (await call(desk + search,reader)).data.data;
const total = () => env.d1.sqlite.query("SELECT target,total FROM content_reads ORDER BY target").all();

test("opt-in totals are independent of discussion data and restricted to accessible publications", async () => {
  expect((await call(desk)).status).toBe(401);
  expect((await call(desk,member)).status).toBe(403);
  expect((await toggle(true,reader)).status).toBe(403);
  expect((await call(desk+"?range=8",reader)).status).toBe(400);
  expect((await call(desk+"?order=no",reader)).status).toBe(400);
  expect((await rows()).active).toBe(false);
  await read(post);
  expect(total()).toEqual([]);
  expect((await toggle(true)).status).toBe(200);
  expect((await call("/api/config/system")).data.data.readingCountsEnabled).toBe(true);
  await read(post,owner);
  await read(post,reader);
  const draft = await env.createPost({draft:1});
  const locked = await env.createPost({permissionType:"login_required"});
  const album = await env.createAlbum({permissionType:"points_required", requiredPoints:12});
  await read("post:"+draft.id,member);
  await read("post:"+locked.id);
  await read("album:"+album.id,member);
  await read("moment:55");
  expect(total()).toEqual([]);
  await read("post:"+locked.id,member);
  await read("moment:1");
  await read("moment:1",member);
  expect(total()).toEqual([{target:"moment:1",total:2},{target:"post:"+locked.id,total:1}]);
  const data = await rows("?order=reads");
  expect(data.rows[0]).toMatchObject({target:"moment:1",title:"Message",reads:2});
  expect((await toggle(false)).status).toBe(200);
  expect(total()).toEqual([]);
  expect((await rows("?order=reads")).order).toEqual("comments");
});

test("rankings use local calendar days, omit drafts and deleted comments, and follow the reply queue", async () => {
  const album = await env.createAlbum({title:"Photos"});
  const comment = (await call(discussions+post,member,{content:"Nice"})).data.id;
  await call(discussions+"moment:1",member,{content:"Hello"});
  await call(discussions+"moment:2",member,{content:"World"});
  await call(discussions+"album:"+album.id+"/reaction",member,{liked:true},"PUT");
  env.d1.sqlite.exec("UPDATE discussion_comments SET deleted=1 WHERE thread_key='moment:2'");
  env.d1.sqlite.query("UPDATE discussion_comments SET created_at=? WHERE thread_key='moment:1'").run(dayStart(siteDay()-6)-1);
  const short = await rows("?order=likes");
  expect(short.rows).toHaveLength(2);
  expect(short.rows[0]).toMatchObject({title:"Photos",likes:1,reads:null});
  expect(short.rows[1]).toMatchObject({title:"West Lake",comments:1,unanswered:1});
  expect((await rows("?range=30")).rows).toHaveLength(3);
  await call(discussions+"moderation/reply/"+post,owner,{content:"Welcome",parentId:comment,expectedAuthor:owner.id});
  expect((await rows()).rows[0]).toMatchObject({title:"West Lake",comments:2,unanswered:0});
  env.d1.sqlite.exec("UPDATE posts SET draft=1");
  expect((await rows()).rows).toHaveLength(1);
});

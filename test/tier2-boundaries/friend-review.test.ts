import { afterEach, beforeEach, expect, test } from "bun:test";
import { TestEnvironment } from "../helpers/test-env";
let env: TestEnvironment, admin: string, owner: string, other: string;
beforeEach(async () => {
  env = new TestEnvironment();
  admin = (await env.createSuperadmin()).cookie;
  owner = (await env.createUser("friendowner")).cookie;
  other = (await env.createUser("different")).cookie;
});
afterEach(()=>env.close());
const request = (path: string, Cookie="", data?: object, method=data?"PUT":"GET") => env.requestJson("/api/friends"+path,{
  method, headers:{ Cookie,"Content-Type":"application/json" },body:data?JSON.stringify(data):undefined,
});
const site = {name:"Test site",url:"https://site.example",avatar:"https://site.example/avatar.png",desc:"A test site"};
const apply = (who:string,body:object=site) => request("/apply",who,body,"POST");
const decision = { status:"returned", reviewVersion:0, reason:"头像地址已失效 · private" };

test("only the applicant and managers can read the reason, resubmission reuses one record and requires fresh review",async()=>{
  const id = (await apply(owner,{...site,accepted:1,uid:1,applicantId:1})).data.data.id;
  expect((await request("/"+id,other,decision)).status).toBe(403);
  expect((await request("/"+id,admin,{...decision,reason:" "})).status).toBe(400);
  expect((await request("/"+id,admin,decision)).status).toBe(200);
  for(const who of ["",owner,other]) expect((await request("",who)).data.data).toEqual([]);
  expect((await request("?view=public",admin)).data.data).toEqual([]);
  expect((await request("/mine")).status).toBe(401);
  expect((await request("/mine",other)).data.data).toEqual([]);
  expect((await request("/mine",owner)).data.data[0]).toMatchObject({id,status:"returned",returnReason:decision.reason});
  const fixed = {...site,avatar:"https://site.example/new.webp",reviewVersion:1,accepted:1,status:"approved"};
  const path = "/"+id+"/resubmit";
  expect((await request(path,other,fixed)).status).toBe(409);
  expect((await request(path,owner,{...fixed,reviewVersion:0})).status).toBe(409);
  expect((await request(path,owner,fixed)).data.data).toMatchObject({id,status:"pending",reviewVersion:2,returnReason:""});
  expect((await request(path,owner,fixed)).status).toBe(409);
  expect((await request("")).data.data).toHaveLength(0);
  expect((await request("/"+id,admin,{status:"approved",reviewVersion:0})).status).toBe(409);
  expect((await request("/"+id,admin,{status:"approved",reviewVersion:2})).status).toBe(200);
  const list = (await request("")).data.data;
  expect(list).toHaveLength(1);
  expect(list[0]).toMatchObject({id,status:"approved",avatar:fixed.avatar});
  expect(JSON.stringify(list)).not.toMatch(/returnReason|applicantId|reviewVersion|private/);
  expect((await request("/"+id,admin,{...decision,reviewVersion:3})).status).toBe(409);
});

test("guest requests and legacy or admin-created links never acquire ownership, URL duplicates are rejected",async()=>{
  const guest = (await apply("",{...site,applicantId:1})).data.data;
  expect((await request("/"+guest.id,admin,decision)).status).toBe(409);
  expect((await apply(owner,{...site,url:"https://SITE.example/#again"})).status).toBe(409);
  expect((await apply(owner,{...site,url:"https://name:pwd@example.com/"})).status).toBe(400);
  expect((await apply(owner,{...site,url:"https://other.example",owner:100})).status).toBe(409);
  expect((await request("",admin,{...site,url:"https://second.example",accepted:0},"POST")).status).toBe(200);
  expect((await request("/mine",admin)).data.data).toHaveLength(0);
  const pending = (await request("",admin)).data.data;
  expect(pending).toHaveLength(2);
  expect(pending.every((f:any)=>!f.canReturn)).toBe(true);
});

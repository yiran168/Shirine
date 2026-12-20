import { afterEach, beforeEach, expect, test } from "bun:test";
import { TestEnvironment } from "../helpers/test-env";
import { emptyLegal, legalHrefs } from "../../shared/legal-pages";

let env: TestEnvironment, admin: string, editor: string;
beforeEach(async()=>{
  env = new TestEnvironment();
  admin = (await env.createSuperadmin()).cookie;
  const user = await env.createUser();
  editor = user.cookie;
  env.d1.sqlite.query("UPDATE users SET role='admin',workspace_access='edit' WHERE id=?").run(user.id);
  for(const slug of ["terms","privacy","privacidad","draft","devices","invalid/slug"]) {
    env.d1.sqlite.query("INSERT INTO pages(slug,title,content,draft) VALUES(?,?,?,?)").run(slug,slug,"Page "+slug,slug==="draft"?1:0);
  }
});
afterEach(()=>env.close());
const request = (route: string, Cookie="", data?: object, method=data?"PUT":"GET") => env.requestJson("/api/"+route, {
  method, headers:{Cookie,"Content-Type":"application/json"}, body:data?JSON.stringify(data):undefined,
});
const links = async () => (await request("config/system")).data.data.legalLinks;
const assign = (settings: ReturnType<typeof emptyLegal>, previous=emptyLegal(), user=admin) =>
  request("config/legal-pages",user,{settings,previous});

test("only managers can bind published pages, with the same canonical URLs for registration and footer",async()=>{
  const settings = emptyLegal();
  settings.pages.default.terms=1;
  settings.pages.default.privacy=2;
  settings.pages.en.privacy=3;
  expect((await assign(settings,emptyLegal(),editor)).status).toBe(403);
  expect((await assign(settings)).status).toBe(200);
  expect((await request("config/system",admin,{key:"legalPages",value:{}})).status).toBe(400);
  expect(legalHrefs(await links(),"zh_CN").map(v=>v.href)).toEqual(["/pages/terms/?lang=zh_CN","/pages/privacy/?lang=zh_CN"]);
  expect(legalHrefs(await links(),"en").map(v=>v.href)).toEqual(["/pages/terms/?lang=en","/pages/privacidad/?lang=en"]);
  expect((await request("pages?view=navigation")).data.data.map((p:any)=>p.slug)).not.toContain("terms");
  expect((await request("pages",editor)).data.legal).toBeUndefined();
  expect((await request("pages",admin)).data.legal).toEqual(settings);
  expect((await assign({...settings,inMenu:true})).status).toBe(409);
  expect((await assign({...settings,inMenu:true},settings)).status).toBe(200);
  expect((await request("pages?view=navigation")).data.data.map((p:any)=>p.slug)).toContain("terms");
});
test("slug changes follow the page ID. Withdrawn pages have no unresolvable public link", async () => {
  const settings = emptyLegal();
  settings.pages.default.terms = 1;
  settings.pages.en.terms = 2;
  expect((await assign(settings)).status).toBe(200);
  expect((await request("pages/1",editor,{slug:"terms-new"})).status).toBe(200);
  expect((await links()).default.terms).toBe("terms-new");
  expect((await request("pages/2",editor,{draft:true})).status).toBe(409);
  expect((await request("pages/2",editor,{draft:true,confirmLegalPage:2})).status).toBe(200);
  expect(legalHrefs(await links(),"en")).toEqual([{kind:"terms",href:"/pages/terms-new/?lang=en"}]);
  expect((await request("pages/1",admin,undefined,"DELETE")).status).toBe(409);
  expect((await request("pages/1?confirmLegalPage=1",admin,undefined,"DELETE")).status).toBe(200);
  expect(legalHrefs(await links(),"en")).toEqual([]);
});
test("reject missing, draft, system, invalid-path and malformed values",async()=>{
  for(const id of [4,5,6,999,-1,0.1,NaN]){
    const settings=emptyLegal();
    settings.pages.default.terms=id;
    expect((await assign(settings)).status).toBe(400);
  }
  expect(legalHrefs({default:{terms:"//outside.example",privacy:".."}},"ja")).toEqual([]);
});

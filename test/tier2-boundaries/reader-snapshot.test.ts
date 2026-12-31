import { afterEach, beforeEach, expect, test } from "bun:test";
import { TestEnvironment } from "../helpers/test-env";
import { emptyLegal } from "../../shared/legal-pages";
import { collectionKeys } from "../../shared/site-sections";
import { layoutKeys, readerPath } from "../../shared/reader";
import { verifyMediaSignature } from "../../server/src/core/media-access";
import { systemStatement } from "../../server/src/core/config/public-system";

let env: TestEnvironment;
beforeEach(() => { env = new TestEnvironment(); });
afterEach(() => env.close());

const origin = "https://blog.example";
const get = (path: string, cookie = "") => env.requestJson(origin + "/api" + path, { headers: { cookie } });
function put(table: "site" | "system", key: string, value: unknown) {
  const stmt = table === "site" ? "INSERT OR REPLACE INTO site_configs(key,value) VALUES(?,?)"
    : "INSERT OR REPLACE INTO system_configs(key,value) VALUES(?,?)";
  env.d1.sqlite.query(stmt).run(key, JSON.stringify(value));
}

test("the public reader uses one D1 batch, includes only the current section and skips unused counts", async () => {
  const calls: string[] = [];
  const db = env.env.DB;
  const prepare = db.prepare.bind(db);
  db.prepare = statement => { calls.push(statement); return prepare(statement); };
  env.d1.sqlite.exec("INSERT INTO moments(content,draft) VALUES('visible',0),('private-moment',1)");
  for (const section of [undefined, ...collectionKeys, "friendApplyInfo"] as const) {
    for (const stats of [true, false]) {
      calls.length = 0;
      const { status, headers, data } = await get(readerPath(section, stats));
      expect(status).toBe(200);
      expect(headers.get("cache-control")).toContain("private, no-store");
      expect(env.peakD1Queries).toBe(1);
      expect(calls).toHaveLength(stats ? 4 : 3);
      expect(calls.some(sql => sql.includes("FROM moments"))).toBe(stats);
      expect(data.data.version).toBe(1);
      expect(Object.keys(data.data.layout).sort()).toEqual([...layoutKeys, ...(section ? [section] : [])].sort());
      expect(data.data.momentCount).toBe(stats ? 1 : undefined);
      expect(data.data.layout.site.site).toBe(origin);
      expect(data.data.layout.site.publicR2Url).toBeUndefined();
      expect(JSON.stringify(data)).not.toContain("private-moment");
    }
  }
  for (const param of ["stats=anything", "section=site", "section=publicR2Url", "section=__proto__", "section="]) {
    expect((await get("/config/reader?" + param)).status).toBe(400);
  }
});

test("reader projections match the individual interfaces for menu, legal links, display and registration", async () => {
  const q = env.d1.sqlite;
  const legal = emptyLegal();
  legal.pages.default.terms = 1;
  legal.pages.en.privacy = 2;
  legal.pages.ja.privacy = 3;
  legal.pages.zh_TW.terms = 4;
  for (const [id, slug] of ["terms","privacy","empty","draft","skills","projects","devices","about","中文"].entries()) {
    q.query("INSERT INTO pages(id,slug,title,content,draft,created_at) VALUES(?,?,?,?,?,?)")
      .run(id+1,slug,slug,slug === "empty" ? "   " : "private-page-body",slug === "draft" ? 1 : 0,42);
  }
  put("site", "site", { title: "Site title", liquidGlassMode: "liquid" });
  put("site", "announcement", "Legacy notice");
  put("site", "anime", [{ name:"Custom" }]);
  put("site", "music", { tracks:[{ title:"test", lyrics:"private-lyrics" }] });
  put("system", "registration", { enabled:false });
  put("system", "turnstile", { enabled:true, commentsEnabled:false, siteKey:"site", secretKey:"private-turnstile" });
  put("system", "reading_counts_v1", true);
  put("system", "ai_config", { apiKey:"private-model-key" });
  put("system", "live2d", { guestEnable:false, quotes:["hello"], models:[{path:"private-custom-model"}] });
  q.exec("INSERT INTO moments(content,draft) VALUES('test',0),('draft',1)");
  const owner = await env.createSuperadmin();
  for (const view of ["system","reader"] as const) {
    const rows = (await systemStatement(env.env.DB,view).all()).results;
    expect(JSON.stringify(rows)).not.toContain("private-");
  }
  for (const inMenu of [false,true]) {
    put("system", "legalPages", {...legal,inMenu});
    const { data: { data } } = await get(readerPath("anime",true));
    expect(data.layout).toEqual((await get("/config/site?view=layout&section=anime")).data.data);
    expect(data.system).toEqual((await get("/config/system")).data.data);
    expect(data.navigation).toEqual((await get("/pages?view=navigation")).data.data);
    expect(data.momentCount).toBe((await get("/moments?view=count")).data.total);
    expect(data.layout.music.tracks).toEqual([{title:"test",hasLyrics:true}]);
    expect(data.layout.announcement.content).toBe("Legacy notice");
    expect(data.system.legalLinks).toEqual({ default:{terms:"terms"}, en:{privacy:"privacy"} });
    expect(data.system).toMatchObject({ registrationEnabled:false, live2dGuestEnabled:false,
      readingCountsEnabled:true, liquidGlassMode:"liquid", turnstileEnabled:true, commentTurnstileEnabled:false });
    expect(data.navigation.map((page:any) => page.slug)).toEqual(inMenu
      ? ["中文","about","empty","privacy","terms"] : ["中文","about"]);
    expect(JSON.stringify(data)).not.toContain("private-");
    expect((await get("/config/reader?view=settings&section=anime&stats=1",owner.cookie)).data.data).toEqual(data);
  }
  q.exec("UPDATE pages SET draft=1 WHERE id=1; UPDATE system_configs SET value='broken' WHERE key='registration'");
  const updated = (await get(readerPath(undefined,false))).data.data;
  expect(updated.system.legalLinks).toEqual({en:{privacy:"privacy"}});
  expect(updated.system.registrationEnabled).toBe(false);
});

test("signs layout media from legacy, override and environment storage without public origins or user data", async () => {
  const owner = await env.createSuperadmin();
  const system = "https://system-cdn.example", site = "https://legacy.example", override = "https://preferred.example";
  env.env.MANAGED_R2_ORIGIN = "https://managed.example";
  put("system","publicR2Url",{ url:system });
  for (const [i,base] of [system, site, override, env.env.MANAGED_R2_ORIGIN].entries()) {
    if (i === 1) put("site","site",{publicR2Url:site});
    if (i === 2) put("site","publicR2Url",override);
    if (i === 3) put("site","publicR2Url","");
    const key = "assets/avatar " + i + ".webp";
    put("site","profile",{ avatar:base + "/" + encodeURI(key) });
    for (const cookie of ["",owner.cookie]) for (const path of [readerPath(undefined,true), "/config/site?view=layout"]) {
      const result = await get(path,cookie);
      expect(result.status).toBe(200);
      const output = JSON.stringify(result.data);
      for (const domain of [system,site,override,env.env.MANAGED_R2_ORIGIN]) expect(output).not.toContain(domain);
      const layout = path.includes("view=layout") ? result.data.data : result.data.data.layout;
      const url = new URL(layout.profile.avatar,origin);
      expect(url.origin).toBe(origin);
      expect(url.pathname).toBe("/api/blob/"+encodeURI(key));
      expect(await verifyMediaSignature(key,url,env.env)).toBe(true);
    }
  }
});

test("a partial visit reads the latest public switches together with the layout without loading the full reader", async () => {
  put("system", "ai_config", { apiKey:"private-llm" });
  put("system", "turnstile", { secretKey:"private-verification" });
  put("system", "live2d", { quotes:["private-quote"] });
  put("site", "profile", { avatar:"https://assets.example/cover.webp" });
  const queries: string[] = [];
  const db = env.env.DB;
  const prepare = db.prepare.bind(db);
  db.prepare = statement => { queries.push(statement); return prepare(statement); };
  for (const flag of [false, true, false]) {
    put("system","registration",{enabled:!flag, private:"private-registration"});
    put("system","reading_counts_v1",flag);
    queries.length = 0;
    const { data, status } = await get("/config/site?view=layout&section=skills");
    expect(status).toBe(200);
    expect(queries).toHaveLength(2);
    expect(queries.join(" ")).not.toMatch(/FROM (?:pages|moments|posts|users)|live2d|turnstile/);
    expect(data.policy).toEqual({ readingCountsEnabled:flag, registrationEnabled:!flag });
    expect(Object.keys(data.data).sort()).toEqual([...layoutKeys,"skills"].sort());
    expect(JSON.stringify(data)).not.toContain("private-");
    const full = (await get(readerPath("skills",false))).data.data;
    expect(full.system).toMatchObject(data.policy);
    expect(full.layout).toEqual(data.data);
  }
  env.d1.sqlite.exec("UPDATE system_configs SET value='broken' WHERE key='registration'");
  put("system","reading_counts_v1","true");
  const fallback = await get("/config/site?view=layout");
  expect(fallback.data.policy).toEqual({ registrationEnabled:false, readingCountsEnabled:false });
});

test("an unavailable optional counter does not force a successful empty snapshot", async () => {
  env.d1.sqlite.exec("DROP TABLE moments");
  const failed = await get(readerPath(undefined,true));
  expect(failed.status).toBe(503);
  expect(failed.data).toEqual({success:false,code:"READER_UNAVAILABLE"});
  expect((await get(readerPath(undefined,false))).status).toBe(200);
  expect((await get("/config/system")).status).toBe(200);
  expect((await get("/config/site?view=layout")).status).toBe(200);
});

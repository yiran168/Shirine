import { expect, test } from "bun:test";
import { createMockD1Database, withD1Budget } from "../helpers/d1-mock";
import { checkD1Statement, checkMigration } from "../../scripts/d1-statement-check.mjs";
import { checkBindings, checkWorkerFiles, checkPagesRules, checkCloudflareSizes } from "../../scripts/cloudflare-sizes.mjs";

const MiB = 1024 * 1024;
const modules = ["index.js", "chunks/render.js", "index.js.map"];

test("Worker size uses the combined uncompressed modules, excluding source maps", () => {
  const sizes: Record<string, number> = {
    "index.js": 55 * MiB,
    "chunks/render.js": 9 * MiB,
    "index.js.map": 72 * MiB,
  };
  const check = () => checkCloudflareSizes([], modules, (file: string) => sizes[file]);
  expect(check().workerBytes).toBe(64 * MiB);
  expect(check().modules).toEqual(["index.js", "chunks/render.js"]);
  sizes["chunks/render.js"]++;
  expect(check).toThrow("64 MiB before compression");
});

test("API bundle, environment and Pages routing use Free plan limits",()=>{
  expect(checkWorkerFiles(["index.js","help.wasm","foo.map"],()=>32*MiB).workerBytes).toBe(64*MiB);
  expect(()=>checkWorkerFiles(["index.js"],()=>64*MiB+1)).toThrow("API Worker");
  expect(checkBindings({NAME:"a".repeat(5000)})).toBe(1);
  expect(()=>checkBindings({TOKEN:"私".repeat(1700)})).toThrow("5 KB");
  expect(()=>checkBindings(Object.fromEntries(Array.from({length:65},(_,n)=>["KEY"+n,"x"])))).toThrow("64");
  const routes={include:["/*"],exclude:Array(99).fill("/a")};
  expect(checkPagesRules({routes,headers:"# test\n/*\n  x: value"})).toMatchObject({routeCount:100,headerRules:1});
  expect(()=>checkPagesRules({routes:{include:[],exclude:[]}})).toThrow("include");
  expect(()=>checkPagesRules({routes:{...routes,include:["/a","/b"]}})).toThrow("100 routes");
  expect(()=>checkPagesRules({routes:{...routes,include:["/"+"a".repeat(100)]}})).toThrow("100 characters");
  expect(()=>checkPagesRules({headers:"/a\n  x: abc\n".repeat(101)})).toThrow("100 rules");
  expect(()=>checkPagesRules({headers:"/a\n  x: "+"a".repeat(2000)})).toThrow("2,000 characters");
  expect(()=>checkPagesRules({redirects:"/a /b\n".repeat(2001)})).toThrow("static");
  expect(()=>checkPagesRules({redirects:"/a/:id /b/:id\n".repeat(101)})).toThrow("dynamic");
  expect(()=>checkPagesRules({redirects:"/a /b"+"c".repeat(1000)})).toThrow("1,000");
});

test("D1 SQL guards enforce independent compounds, parameter counts and UTF-8 lengths",()=>{
  const five=Array(5).fill("SELECT 'UNION'").join(" UNION ALL ");
  expect(()=>checkD1Statement("WITH x AS ("+five+"), y AS ("+five+") SELECT * FROM x UNION SELECT * FROM y")).not.toThrow();
  expect(()=>checkD1Statement(five+" EXCEPT SELECT 1")).toThrow("five SELECT");
  expect(()=>checkD1Statement("SELECT 1",Array(101).fill(0))).toThrow("100 bound");
  expect(()=>checkD1Statement("SELECT ?",["雨".repeat(666667)])).toThrow("2,000,000 bytes");
  expect(()=>checkD1Statement("SELECT '"+ "雨".repeat(34000)+"'")).toThrow("100,000 bytes");
  expect(checkMigration("SELECT ';'; -- ;\n SELECT 'hello';")).toBe(2);
});

test("a D1 trigger counts as a single statement, with nested cases and SQL strings",()=>{
  const sql="-- schema\nCREATE TRIGGER clear AFTER DELETE ON items BEGIN UPDATE keys SET v=CASE WHEN 1 THEN 'END;' ELSE '' END; DELETE FROM notes; END; -- OK";
  expect(checkMigration(sql)).toBe(1);
  expect(checkMigration("BEGIN; "+sql+"\nCOMMIT;")).toBe(3);
  expect(()=>checkMigration(sql.replace("END; DELETE","END; /*"+" ".repeat(100000)+"*/ DELETE"))).toThrow("100,000 bytes");
});

test("D1 request budgets apply to executions and isolate concurrent requests, including batches", async()=>{
  const d1=createMockD1Database();
  try {
    const stmt=d1.prepare("SELECT ? as n").bind(42);
    const run=(count:number)=>withD1Budget(async()=>{
      await d1.batch(Array(75).fill(stmt));
      for (let i=0; i<count; i++) await stmt.first();
    });
    await Promise.all([run(49),run(49)]);
    await expect(run(50)).rejects.toThrow("51");
    const columns=d1.sqlite.query("SELECT name, (SELECT COUNT(*) FROM pragma_table_info(m.name)) as n FROM sqlite_schema m WHERE type='table'").all() as {name:string;n:number}[];
    expect(columns.length).toBeGreaterThan(15);
    expect(columns.filter(col=>col.n>100)).toEqual([]);
  } finally { d1.close(); }
});

test("Pages applies its file limit to each static asset and counts static files separately", () => {
  const files = Array.from({ length: 20_000 }, (_, i) => "asset-" + i);
  const result = checkCloudflareSizes(files, ["index.js"], (file: string) =>
    file === "index.js" ? 57 * MiB : file === "asset-7" ? 25 * MiB : 1);
  expect(result.maxFile).toBe("asset-7");
  expect(result.total).toBe(25 * MiB + 19_999);
  expect(result.workerBytes).toBe(57 * MiB);
  expect(() => checkCloudflareSizes([...files, "extra"], [], () => 1)).toThrow("20,000");
  expect(() => checkCloudflareSizes(["large.mp3"], [], () => 25 * MiB + 1))
    .toThrow("25 MiB: large.mp3");
});

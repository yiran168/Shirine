import { afterEach, beforeEach, expect, test } from "bun:test";
import { TestEnvironment } from "../helpers/test-env";
import { saveStorageConfig } from "../../server/src/core/storage";
import { releaseInfo } from "../../shared/deployment";
import { stampPagesConfig, buildRecord } from "../../scripts/release-info";

let env: TestEnvironment;
const originalFetch = globalThis.fetch;
beforeEach(() => { env = new TestEnvironment(); });
afterEach(() => { globalThis.fetch = originalFetch; env.close(); });
const call = (cookie = "") => env.requestJson("/api/admin/deployment", {headers:{Cookie:cookie}});

test("only the site owner can read the deployment check and no storage credentials cross the API", async () => {
  const owner = await env.createSuperadmin();
  const staff = await env.createUser("staff");
  expect((await call()).status).toBe(401);
  expect((await call(staff.cookie)).status).toBe(403);
  env.d1.sqlite.exec("UPDATE users SET role='admin',workspace_access='manage' WHERE username='staff'");
  expect((await call(staff.cookie)).status).toBe(403);
  const sha = "a".repeat(40);
  env.env.SHIRINE_RELEASE = JSON.stringify({commit:sha,builtAt:23000,workerBytes:121,token:"private-value"});
  const reply = await call(owner.cookie);
  expect(reply.headers.get("cache-control")).toContain("no-store");
  expect(reply.data.data).toMatchObject({server:{commit:sha,workerBytes:121},r2:"ok",s3:"missing",database:"ok"});
  expect(JSON.stringify(reply.data)).not.toContain("private-value");
  env.env.STORAGE = undefined;
  env.d1.sqlite.exec("DROP TABLE post_reviews");
  expect((await call(owner.cookie)).data.data).toMatchObject({r2:"missing",database:"failed"});
});

test("read-only check tests the selected S3 destination once without exposing names, paths or errors", async () => {
  const owner = await env.createSuperadmin();
  const channel = { id:"photos", name:"secret-name",provider:"custom", endpoint:"https://s3.storage.example",
    bucket:"private-bucket",region:"us-east-1",pathStyle:true,enabled:true,accessKeyId:"demo",secretAccessKey:"demo-key" };
  await saveStorageConfig(env.env, { defaultId:"r2",channels:[channel] });
  let calls = 0;
  globalThis.fetch = (async (input: Request) => {
    calls++;
    if (input.method !== "GET" || new URL(input.url).searchParams.get("max-keys") !== "1") throw new Error();
    return new Response("<ListBucketResult><IsTruncated>false</IsTruncated></ListBucketResult>");
  }) as any;
  expect((await call(owner.cookie)).data.data.s3).toBe("unchecked");
  expect(calls).toBe(0);
  await saveStorageConfig(env.env, { defaultId:"photos",channels:[channel] });
  const result = (await call(owner.cookie)).data.data;
  expect(result).toMatchObject({s3:"ok",enabled:1,defaultProvider:"s3"});
  expect(calls).toBe(1);
  for (const value of Object.values(channel)) if (typeof value === "string" && value.length>3)
    expect(JSON.stringify(result)).not.toContain(value);
  globalThis.fetch = (async () => { throw new Error("private-bucket"); }) as any;
  const failure = (await call(owner.cookie)).data.data;
  expect(failure.s3).toBe("failed");
  expect(JSON.stringify(failure)).not.toContain("private-bucket");
});

test("release stamping preserves other Wrangler settings and rejects unknown fields or invalid revisions", () => {
  const record = buildRecord(780,{ staticFiles:37,largestBytes:500 });
  const config = 'name="local"\n[[services]]\nbinding="SHIRINE_SERVER"\n';
  for (const template of [config,config+'[vars]\nLANG="en"\n']) {
    const output = stampPagesConfig(stampPagesConfig(template,record),record);
    const parsed = Bun.TOML.parse(output) as any;
    expect(parsed.services[0].binding).toBe("SHIRINE_SERVER");
    expect(releaseInfo(parsed.vars.SHIRINE_RELEASE)).toEqual(record);
    if (template.includes("LANG")) expect(parsed.vars.LANG).toBe("en");
  }
  expect(releaseInfo('{"commit":"secret","builtAt":-9,"workerBytes":"20"}')).toEqual(releaseInfo(null));
});

import { afterEach, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stagePagesRollout } from "../../scripts/pages-rollout.mjs";
import { checkEntryProbes, entryProbes, productionOrigin } from "../../scripts/pages-readiness.mjs";
import { pagesFileLimit } from "../../scripts/cloudflare-sizes.mjs";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function setup() {
  const root = mkdtempSync(join(import.meta.dirname, ".test-pages-"));
  roots.push(root);
  const dist = join(root, "client", "dist");
  const dir = join(dist, "_astro");
  const snapshot = join(root, ".cache", "shirine-pages", "snapshot.json");
  function build(letter: string) {
    if (existsSync(dir)) renameSync(dir, dir + "-" + letter);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dist, "index.html"), "not cached");
    writeFileSync(join(dist, "_worker.js"), "not cached");
    const hash = letter.repeat(8);
    writeFileSync(join(dir, "Series." + hash + ".js"), 'import "./common.shared.js";');
    writeFileSync(join(dir, "common.shared.js"), "export default 42");
    writeFileSync(join(dir, "AuthModal." + hash + ".css"), ".a{color:blue}");
    writeFileSync(join(dir, "font." + hash + ".woff2"), new Uint8Array([0, 1, 255]));
  }
  const publish = (letter: string, staticFiles = 7, project = "shirine") =>
    stagePagesRollout({ root, project, commit: letter.repeat(40), staticFiles });
  build("a");
  expect(publish("a")).toEqual({ retained: 0, reason: "cold start" });
  build("b");
  return { root, snapshot, dir, build, publish };
}

test("old tabs can fetch one previous version without keeping a growing history or exposing Worker code", () => {
  const { dir, snapshot, build, publish } = setup();
  const first = JSON.parse(readFileSync(snapshot, "utf8"));
  expect(first.files).toHaveLength(4);
  expect(first.files.map((file: any) => file.name)).not.toContain("_worker.js");
  const probes = entryProbes(dir);
  expect(publish("b")).toEqual({ retained: 3, previous: "a".repeat(12) });
  expect(probes.map((probe: any) => probe.name).sort()).toEqual(["AuthModal.bbbbbbbb.css", "Series.bbbbbbbb.js"]);
  expect(readdirSync(dir)).toHaveLength(7);
  expect([...readFileSync(join(dir, "font.aaaaaaaa.woff2"))]).toEqual([0, 1, 255]);
  expect(JSON.parse(readFileSync(snapshot, "utf8")).files).toHaveLength(4);
  build("c");
  expect(publish("c").retained).toBe(3);
  expect(readdirSync(dir)).toContain("Series.bbbbbbbb.js");
  expect(readdirSync(dir)).not.toContain("Series.aaaaaaaa.js");
  expect(readdirSync(dir)).toHaveLength(7);
});

test("earlier bundles cannot mask conflicts, spill to another site or exceed the file budget", () => {
  const collision = setup();
  writeFileSync(join(collision.dir, "common.shared.js"), "current");
  expect(collision.publish("b")).toEqual({ retained: 0, reason: "asset collision" });
  expect(readFileSync(join(collision.dir, "common.shared.js"), "utf8")).toBe("current");
  expect(readdirSync(collision.dir)).toHaveLength(4);
  expect(setup().publish("b", 7, "other").retained).toBe(0);
  expect(setup().publish("b", pagesFileLimit - 2).retained).toBe(0);
  expect(setup().publish("b", pagesFileLimit - 3).retained).toBe(3);
});

test("corrupt, out-of-scope, duplicate and incomplete snapshots are discarded as a unit and replaced", () => {
  for (const mutate of [
    (files: any[]) => { files[1].data = "corrupt"; },
    (files: any[]) => { files[0].name = "../escape.abcdef.js"; },
    (files: any[]) => { files[0].name = "theme.abcdef.js.map"; },
    (files: any[]) => { files[0].name = "index.abcdef.html"; },
    (files: any[]) => { files[1].name = files[0].name; },
    (files: any[]) => { files.length = 0; },
    (files: any[]) => {
      const data = Buffer.from('import "./missing.abcdef.js";');
      Object.assign(files[1], { data: data.toString("base64"), digest: createHash("sha256").update(data).digest("hex") });
    },
  ]) {
    const { dir, snapshot, publish } = setup();
    const old = JSON.parse(readFileSync(snapshot, "utf8"));
    mutate(old.files);
    writeFileSync(snapshot, JSON.stringify(old));
    expect(publish("b")).toEqual({ retained: 0, reason: "invalid snapshot" });
    expect(readdirSync(dir)).toHaveLength(4);
    expect(existsSync(join(dir, "..", "escape.abcdef.js"))).toBe(false);
    expect(JSON.parse(readFileSync(snapshot, "utf8")).commit).toEqual("b".repeat(40));
  }
});

test("a fresh build is never copied to the cache with an unversioned or private filename", () => {
  const { dir, publish, snapshot } = setup();
  writeFileSync(join(dir, ".env"), "not cached");
  expect(publish("b")).toEqual({ retained: 0, reason: "snapshot unavailable" });
  expect(readFileSync(snapshot, "utf8")).not.toContain(".env");
});

test("the real project alias comes from the Wrangler URL, never a redirect or an unrelated origin", () => {
  const message = "Complete! https://1234abcd.shirine-6pq.pages.dev\n";
  expect(productionOrigin(message, "shirine")).toBe("https://shirine-6pq.pages.dev");
  expect(productionOrigin(message.replace("-6pq", ""), "shirine")).toBe("https://shirine.pages.dev");
  for (const bad of ["http://1234abcd.shirine.pages.dev", "https://1234abcd.other.pages.dev",
    "https://1234abcd.shirine.pages.dev.example", "https://1234abcd.shirine.pages.dev@other.test",
    "https://1234abcd.shirine.pages.dev/private", "https://shirine.example"]) {
    expect(productionOrigin(bad, "shirine")).toBeUndefined();
  }
});

test("readiness probes include the fingerprinted reader shell but skip the original Vite stylesheet", () => {
  const { dir } = setup();
  const name = "index.31b07a4c1f057d33.css";
  writeFileSync(join(dir, name), ".menu{display:grid}");
  writeFileSync(join(dir, "index.DlnPT4UM.css"), ".menu{display:block}");
  const shell = entryProbes(dir).filter((probe: { name: string }) => probe.name.startsWith("index."));
  expect(shell).toEqual([{ name, bytes: Buffer.from(".menu{display:grid}") }]);
});

test("post-deploy checks verify MIME and exact bytes, retry only missing assets and stop after bounded attempts", async () => {
  const { dir } = setup();
  const bundles = entryProbes(dir);
  const requests: string[] = [];
  const waits: number[] = [];
  const result = await checkEntryProbes("https://shirine.pages.dev", bundles, async (url: string, init: RequestInit) => {
    expect(init).toMatchObject({ redirect: "manual", credentials: "omit" });
    requests.push(url);
    if (url.endsWith(".css")) return new Response(".a{color:blue}", { headers: { "content-type": "text/css" } });
    const body = 'import "./common.shared.js";';
    if (requests.length <= 2) return new Response("", { status: 404 });
    if (requests.length === 3) return new Response(body, { headers: { "content-type": "text/html" } });
    if (requests.length === 4) return new Response("stale", { headers: { "content-type": "text/javascript" } });
    return new Response(body, { headers: { "content-type": "application/javascript; charset=utf-8" } });
  }, async (ms: number) => { waits.push(ms); });
  expect(requests.filter(url => url.endsWith(".css"))).toHaveLength(1);
  expect(waits).toEqual([1500, 3500, 7000]);
  expect(result).toEqual({ checked: 2, attempts: 4, missing: [] });
  const blocked = await checkEntryProbes("https://shirine.pages.dev", bundles,
    async () => { throw Error("offline"); }, async () => {});
  expect(blocked.attempts).toBe(5);
  expect(blocked.missing).toHaveLength(2);
});

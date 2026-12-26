import { expect, test } from "bun:test";
import { adminStyleSubset } from "../../client/admin-styles.mjs";
import { moduleGraph } from "../../scripts/check-admin-bundles.mjs";
import { checkBundleLinks } from "../../scripts/check-bundle-links.mjs";

test("admin size checks follow re-exports and cycles once and exclude deferred preloads", () => {
  const chunks: Record<string, string> = {
    "entry.js": 'import "./a.js";const table=["./deferred.js"];const open=()=>import("./deferred.js");',
    "a.js": 'export * from "./b.js";export const word="测试";',
    "b.js": 'import "./a.js";import("./a.js");export const pick=()=>import(`./language.js`);',
    "deferred.js": 'import "./b.js";',
    "language.js": 'export default "日本語"',
  };
  const graph = moduleGraph((name: string) => chunks[name]);
  const first = graph(["entry.js", "a.js"]);
  expect(first.loaded).toEqual(["entry.js", "a.js", "b.js"]);
  expect(first.bytes).toBe(Buffer.byteLength(chunks["entry.js"] + chunks["a.js"] + chunks["b.js"]));
  expect(first.deferred).toEqual(["deferred.js", "language.js"]);
  const next = graph([...first.loaded, "deferred.js"]);
  expect(next.bytes).toBe(first.bytes + Buffer.byteLength(chunks["deferred.js"]));
  expect(next.deferred).toEqual(["language.js"]);
});

test("admin CSS retains SSR, lazy editors and shared styles once in their original order", () => {
  const root = "project/src/pages/admin/index.astro";
  const entry = "project/src/components/admin/AdminEntry.svelte";
  const main = "project/src/styles/main.css";
  const styles = new Map([
    [main, ".main{margin:0}"], ["gallery", ".gallery{padding:0}"],
    ["form", ".form{display:flex}"], ["theme", ".theme{color:red}"],
  ]);
  const imports = new Map([
    [root, ["theme", main]], [entry, ["editor"]], ["editor", ["form", "theme", entry]],
  ]);
  const ids = [...styles.keys()];
  const original = [...styles.values()].join("");
  const select = (built = original) => adminStyleSubset(ids, styles, imports, built)?.toString();
  expect(select()).toBe(".main{margin:0}.form{display:flex}.theme{color:red}");
  expect(select(original + ".extra{width:0}")).toBeUndefined();
  imports.set(root, ["theme"]);
  expect(select()).toBeUndefined();
  imports.set(root, ["theme", main]);
  imports.delete(entry);
  expect(select()).toBeUndefined();
});

const scan = (contents: Record<string, string>) =>
  checkBundleLinks(new Map(Object.entries(contents)), (source: string) => source);

test("a lazy CSS dependency missing after bundling fails the deployment check", () => {
  const input = {
    "viewer.D4vcx3.js": 'const deps=["_astro/fancybox.Ddo6z-bv.css","_astro/fancybox-custom.BdgECqxE.css"]',
    "fancybox.Ddo6z-bv.css": ".fancybox__container{}",
  };
  expect(() => scan(input)).toThrow("viewer.D4vcx3.js -> fancybox-custom.BdgECqxE.css");
  expect(scan({ ...input, "fancybox-custom.BdgECqxE.css": ".custom{}" })).toBe(2);
});

test("bundle references cover chunks and CSS URLs and ignore other sites and normal routes", () => {
  const input = {
    "index.abc123.js": 'import "./chunk._1234.js"; import(`./menu.12345.js`); const urls=["/guide/", "https://other.example/_astro/test.abcde.js"]',
    "chunk._1234.js": "",
    "menu.12345.js": "",
    "index.abc123.css": 'src:url(/_astro/site-font.K0-_xyz.woff2?#iefix);background:url("./photo.DDDDD.webp")',
    "site-font.K0-_xyz.woff2": "",
    "photo.DDDDD.webp": "",
  };
  expect(scan(input)).toBe(4);
  expect(() => scan({ ...input, "index.abc123.css": 'src:url("/_astro/missing.FFFFF.woff2")' }))
    .toThrow("missing.FFFFF.woff2");
});

import { expect, test } from "bun:test";
import { adminStyleSubset, deferredAdminStyles } from "../../client/admin-styles.mjs";
import { documentModules, moduleGraph } from "../../scripts/check-admin-bundles.mjs";
import { checkBundleLinks } from "../../scripts/check-bundle-links.mjs";

test("the toolbar may only hint modules its initial render will use", () => {
  const chunks: Record<string, string> = {
    "toolbar.js": 'import "./icon.js";const open=()=>import("./editor.js");',
    "icon.js": 'export * from "./offline.js";',
    "offline.js": "export const icons = [];",
    "renderer.js": "export default {};",
    "page.js": "export const page = true;",
  };
  const graph = moduleGraph((name: string) => chunks[name]);
  const page = '<astro-island component-url="/_astro/toolbar.js" renderer-url="/_astro/renderer.js"></astro-island>' +
    '<script type="module" src="/_astro/page.js"></script>';
  const initial = documentModules(graph, page);
  expect(initial.loaded).toEqual(["toolbar.js", "renderer.js", "page.js", "icon.js", "offline.js"]);
  expect(initial.deferred).toEqual(["editor.js"]);
  expect(documentModules(graph, '<link rel="modulepreload" href="/_astro/icon.js">' + page)).toEqual(initial);
  expect(() => documentModules(graph, page + '<link href="/_astro/editor.js" rel="modulepreload">'))
    .toThrow("Preload outside the initial module graph: editor.js");
});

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

test("a new deferred admin panel needs no name list and cannot remove initial island styles", () => {
  const imports = new Map([
    ["entry", ["common"]], ["common", ["entry"]], ["mascot", []], ["dashboard", ["common"]],
    ["newPanel", ["child"]], ["child", ["newPanel"]], ["unrelated", []],
  ]);
  const lazy = new Map([["entry", ["dashboard"]], ["dashboard", ["newPanel"]]]);
  const css = new Map([
    ["common", ["_astro/base.hash.css"]], ["mascot", ["_astro/character.hash.css"]],
    ["dashboard", ["_astro/base.hash.css", "_astro/dash.hash.css"]],
    ["newPanel", ["_astro/new.hash.css", "_astro/character.hash.css", "_astro/not-loaded.hash.css"]],
    ["child", ["_astro/nested.hash.css"]], ["unrelated", ["_astro/other.hash.css"]],
  ]);
  const read = (file: string) => file === "entry"
    ? "_astro/base.hash.css _astro/dash.hash.css _astro/other.hash.css"
    : "_astro/character.hash.css _astro/new.hash.css _astro/nested.hash.css _astro/not-loaded.old.css";
  const plan = deferredAdminStyles({ login: "entry", initial: ["mascot"], imports, lazy, css, read });
  expect([...plan].sort()).toEqual(["_astro/dash.hash.css", "_astro/nested.hash.css", "_astro/new.hash.css"]);
  expect(deferredAdminStyles({ login: "entry", initial: [], imports, lazy, css: new Map(), read }).size).toBe(0);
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

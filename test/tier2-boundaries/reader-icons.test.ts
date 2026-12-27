import { expect, test } from "bun:test";
import { createRequire } from "node:module";
import { join } from "node:path";
import { selectIcons, getIconsSubset, type IconSet } from "../../client/src/utils/icon-subset";
import { extraReaderIcons } from "../../client/src/utils/configured-icons";
import sets from "../../client/src/generated/local-icon-collections";
import workspaceNames from "../../client/src/generated/workspace-icon-manifest.json";
import names from "../../client/src/generated/reader-icon-manifest.json";
import manifest from "../../client/src/generated/icon-manifest.json";

const requireClient = createRequire(join(import.meta.dir, "../../client/package.json"));
const { addCollection, generateIcon } = requireClient("@iconify/svelte/dist/offline-functions");

function render(name: string) {
  return generateIcon({ icon: name })?.body;
}

test("custom profile and navigation icons only contain trusted local data and work with or without aliases", () => {
  expect(extraReaderIcons([
    { icon: "feishu" }, { icon: null }, { icon: "fa6-brands:bilibili" },
    { icon: "https://example.invalid/image" }, { icon: "__proto__" }, { icon: "<svg>" },
  ])).toBeUndefined();
  const page = extraReaderIcons([
    { icon: "simple-icons:rust" }, { icon: "simple-icons:rust " }, { icon: "fa6-solid:eye" },
    { icon: "fa6-solid:toString" }, { icon: "fa6-solid:__proto__" }, { icon: "invalid" },
  ])!;
  expect(page).toHaveLength(2);
  for (const set of page) {
    expect(Object.keys(set.icons)).toHaveLength(1);
    expect(Object.hasOwn(set, "aliases")).toBe(false);
    addCollection(set);
  }
  expect(render("simple-icons:rust")).toContain("<path");
  expect(render("fa6-solid:eye")).toContain("<path");
  const aliases = extraReaderIcons([{ icon: "simple-icons:windows11" }])!;
  for (const set of aliases) addCollection(set);
  expect(render("simple-icons:windows11")).toBe(render("simple-icons:windows"));
  expect(render("simple-icons:windows11")).toBeTruthy();
});

test("the two icon bundles reproduce every offline icon including saved legacy names", () => {
  const initial = selectIcons(sets, names, true);
  const additional = selectIcons(sets, names, false);
  expect(JSON.stringify(initial).length).toBeLessThan(85000);
  expect(names).toContain("material-symbols:home-outline-rounded");
  expect(names).toContain("material-symbols:keyboard-arrow-down");
  const keys = (groups: IconSet[]) => new Set(groups.flatMap(group =>
    [...Object.keys(group.icons), ...Object.keys(group.aliases ?? {})].map(name => group.prefix + ":" + name)));
  const initialKeys = keys(initial);
  const extraKeys = keys(additional);
  for (const name of names) expect(initialKeys.has(name), name).toBe(true);
  expect(initialKeys.has("simple-icons:rust")).toBe(false);
  expect(extraKeys.has("simple-icons:rust")).toBe(true);
  for (const group of initial) addCollection(group);
  for (const name of names) expect(render(name), name).toBeTruthy();
  for (const group of additional) addCollection(group);
  const all = Object.entries(manifest).flatMap(([set, keys]) => keys.map(key => set + ":" + key));
  all.push("simple-icons:java", "material-symbols:push-pin-rounded", "material-symbols:smartphone-rounded");
  for (const name of all) expect(initialKeys.has(name) || extraKeys.has(name), name).toBe(true);
  const actual = all.map(render);
  expect(actual.every(Boolean)).toBe(true);
  for (const group of sets) addCollection(group);
  expect(actual).toEqual(all.map(render));
});

test("alias parents and transformations survive in an isolated icon subset", () => {
  const source: IconSet = {
    prefix: "test", icons: { base: { body: "<path/>" }, other: { body: "<circle/>" } },
    aliases: { one: { parent: "base" }, two: { parent: "one", rotate: 1 } },
  };
  const result = getIconsSubset(source, ["two", "not-in-catalog"]);
  expect(result.icons).toEqual({ base: source.icons.base });
  expect(result.aliases).toEqual(source.aliases);
  expect(Object.keys(result).sort()).toEqual(["aliases", "icons", "prefix"]);
});


test("workspace pages have all toolbar, inbox, and OAuth symbols without visiting the public site", () => {
  const workspace = selectIcons(sets, workspaceNames, true);
  const available = new Set(workspace.flatMap(set =>
    [...Object.keys(set.icons), ...Object.keys(set.aliases ?? {})].map(name => set.prefix + ":" + name)));
  for (const name of ["material-symbols:format-bold-rounded", "material-symbols:send-rounded",
    "material-symbols:auto-awesome-rounded", "fa6-brands:weixin", "fa6-brands:gitlab"]) {
    expect(workspaceNames).toContain(name);
  }
  expect(JSON.stringify(workspace).length).toBeLessThan(35000);
  for (const name of workspaceNames) expect(available.has(name), name).toBe(true);
});

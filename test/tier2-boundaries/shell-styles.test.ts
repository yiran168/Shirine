import { expect, test } from "bun:test";
import { emitShell, readerStyleFilter, remainingStyles, stylePrefix } from "../../client/shell-styles.mjs";

const link = (src: string) => ({ type: "external", src });
const inline = (content: string) => ({ type: "inline", content });
const index = link("_astro/index.main.css");
const icon = link("_astro/IconButton.btn.css");
const button = ".btn{margin:0}";
const drawer = ".drawer.svelte-a{display:grid}\n";
const menu = ".menu.svelte-b{color:#333}\n";

test("reader filters complete duplicates on either side of the shell and keeps lazy-only routes", () => {
  const other = link("_astro/other.main.css");
  const progress = link("_astro/ProgressIndicator.p.css");
  const image = '.logo{background:url("data:image/png;base64,AA==")}';
  const filter = readerStyleFilter((name: string) =>
    name === index.src ? ".a{color:red}\n" + button + image : name === progress.src ? image : button);
  expect(filter([icon, other, index, progress])).toEqual([other, index]);
  expect(filter([progress, icon])).toEqual([progress, icon]);
  const print = { ...index, media: "print" };
  expect(filter([print, icon])).toEqual([print, icon]);
  const conditional = { ...progress, media: "screen" };
  expect(filter([index, conditional])).toEqual([index, conditional]);
});

test("nested selectors, comments, layers and partial matches do not replace component sheets", () => {
  for (const [shared, standalone] of [
    ["@media print{" + button + "}", button], [".outer " + button, button],
    ["/* " + button + " */.b{color:red}", button], [button, button + ".x{padding:1px}"],
    ["@layer app{" + button + "}", "@layer app{" + button + "}"],
  ]) {
    const filter = readerStyleFilter((name: string) => name === index.src ? shared : standalone);
    expect(filter([icon, index])).toEqual([icon, index]);
  }
});

test("extraction respects byte budgets, relative resources, conditions and block order", () => {
  const text = '.hello:before{content:"你好"}';
  const data = ".img{background:url(data:image/png;base64,AA==)}";
  const full = [index, inline(text), inline(data), inline(button)];
  expect(stylePrefix(full, index.src, Buffer.byteLength(text))).toEqual([]);
  expect(stylePrefix(full, index.src, Buffer.byteLength(text) + 1)).toEqual([text]);
  expect(stylePrefix(full, index.src)).toEqual([text, data, button]);
  for (const barrier of [
    icon, { ...inline(button), media: "print" }, inline("@layer base{" + button + "}"),
    inline('@import "./css";' + button), inline('.a{background:url("../image.png")}'),
    inline('.a{background:image-set("test.jpg" 1x)}'), inline("/* dynamic */" + button),
  ]) {
    expect(stylePrefix([index, inline(text), barrier, inline(data)], index.src)).toEqual([text]);
  }
});

test("coalesced Markdown rules retain page CSS and overlapping scopes block extraction", () => {
  const help = ".tip.svelte-c{display:none}\n";
  const code = ".shirine-code pre{font-size:1rem}\n";
  const common = [drawer, menu];
  expect(remainingStyles([inline(drawer), inline(menu), icon], common)).toEqual([icon]);
  expect(remainingStyles([inline(drawer + menu)], common)).toEqual([]);
  expect(remainingStyles([inline(code), inline(help + drawer), inline(menu)], common))
    .toEqual([inline(code + help)]);
  for (const prefix of [".svelte-a{color:red}\n", "body{padding:0}\n", "@page{margin:0}\n"]) {
    expect(remainingStyles([inline(prefix + drawer + menu)], common)).toBeUndefined();
  }
  expect(remainingStyles([inline(help), icon, inline(drawer + menu)], common)).toBeUndefined();
  expect(remainingStyles([inline(help + menu + drawer)], common)).toBeUndefined();
});

test("one incompatible route leaves all public references and assets untouched", () => {
  const home = { styles: [index, inline(drawer)] };
  const manifest = { routes: [home, { styles: [index, icon] }], assets: [] };
  const before = structuredClone(manifest);
  expect(emitShell(manifest, "", "index", button, home, index.src, 512)).toBeUndefined();
  expect(manifest).toEqual(before);
});

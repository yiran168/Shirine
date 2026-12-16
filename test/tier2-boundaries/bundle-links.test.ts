import { expect, test } from "bun:test";
import { checkBundleLinks } from "../../scripts/check-bundle-links.mjs";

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

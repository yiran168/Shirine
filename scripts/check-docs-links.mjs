import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const output = resolve(root, "docs/doc_build");
const site = new URL("https://yiran168.github.io/Shirine/");
const pages = readdirSync(output, { recursive: true })
  .filter(file => file.endsWith(".html"))
  .map(file => file.split(sep).join("/"));
const issues = new Set();
const targets = new Map();
let references = 0;

function check(page, href) {
  if (!href || href.startsWith("#")) return;
  let url;
  try {
    url = new URL(href, new URL(page, site));
  } catch {
    issues.add(`${page}: invalid URL`);
    return;
  }
  // Only check links within this documentation deployment. Provider URLs
  // and development servers are intentionally not contacted by this check.
  if (url.origin !== site.origin) return;
  references++;
  if (!targets.has(url.pathname)) {
    let valid = false;
    if (url.pathname.startsWith(site.pathname)) {
      const relative = decodeURIComponent(url.pathname.slice(site.pathname.length));
      const target = resolve(output, relative);
      if (target === output || target.startsWith(output + sep)) {
        valid = [target, resolve(target, "index.html")].some(path => existsSync(path) && statSync(path).isFile());
      }
    }
    targets.set(url.pathname, valid);
  }
  if (!targets.get(url.pathname)) issues.add(`${page} -> ${url.pathname}`);
}

for (const page of ["index.html", "en/index.html", "guide/index.html", "en/guide/index.html"]) {
  if (!pages.includes(page)) issues.add(`Missing entry point: ${page}`);
}
for (const page of pages) {
  const html = readFileSync(resolve(output, page), "utf8");
  for (const match of html.matchAll(/<(?:a|img)\b[^>]*?\s(?:href|src)=["']([^"']+)["']/gi)) check(page, match[1]);
}
for (const page of ["README.md", "README.zh-CN.md"]) {
  const markdown = readFileSync(resolve(root, page), "utf8");
  for (const match of markdown.matchAll(/https:\/\/yiran168\.github\.io\/Shirine\/[\w./-]*/g)) check(page, match[0]);
}
console.log(`Checked ${references} internal references across ${pages.length} documentation pages and both READMEs.`);
if (issues.size) throw new Error(`Broken documentation links:\n${[...issues].join("\n")}`);

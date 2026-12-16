import { readFileSync } from "node:fs";
import { relative, sep } from "node:path";

// Astro can inline a small stylesheet and remove its file even though Vite's
// lazy preload table still requests it. HTML-only checks never see that URL.
export function checkBundleLinks(files, read = file => readFileSync(file, "utf8")) {
  const targets = new Set(files.keys());
  const missing = new Set();
  let references = 0;
  for (const [name, file] of files) {
    if (!/\.(?:m?js|css)$/.test(name)) continue;
    const code = read(file);
    const links = /["'`(](\.\/|\/?_astro\/)([\w./-]+\.[\w-]{5,}\.(?:m?js|css|png|webp|avif|jpe?g|woff2?|ttf|svg|gif))(?=["'`)?#])/g;
    for (const [, prefix, link] of code.matchAll(links)) {
      const target = prefix === "./" ? name.slice(0, name.lastIndexOf("/") + 1) + link : link;
      references++;
      if (!targets.has(target)) missing.add(`${name} -> ${target}`);
    }
  }
  if (missing.size) throw new Error("Missing assets referenced by client bundles:\n" + [...missing].join("\n"));
  return references;
}

export function checkBuiltBundles(directory, statics) {
  const assets = new Map();
  for (const file of statics) {
    if (!file.startsWith(directory + sep)) continue;
    assets.set(relative(directory, file).split(sep).join("/"), file);
  }
  if (!assets.size) throw new Error("Missing client bundle directory");
  return checkBundleLinks(assets);
}

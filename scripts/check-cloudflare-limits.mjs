import fs from "node:fs";
import path from "node:path";
import { gzipSync, gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { checkCloudflareSizes, checkPagesFiles } from "./cloudflare-sizes.mjs";
import { checkBuiltBundles } from "./check-bundle-links.mjs";
import { packMascotFrame, prepareMascotRenderer } from "../client/mascot-renderer.mjs";
const root=path.resolve(import.meta.dirname,"..");
function files(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(path.join(dir,e.name)):[path.join(dir,e.name)]);}
const dir=path.join(root,"client/dist");
if(!fs.existsSync(dir))throw new Error("Build client/dist before checking Cloudflare limits");
const all=files(dir);
const workerDir=path.join(dir,"_worker.js");
const statics=all.filter(p=>p!==workerDir&&!p.startsWith(workerDir+path.sep));
const workerFiles = fs.statSync(workerDir).isDirectory() ? files(workerDir) : [workerDir];
const { max, maxFile, total, modules, workerBytes } = checkCloudflareSizes(statics, workerFiles);
const bundleReferences = checkBuiltBundles(path.join(dir, "_astro"), statics);
const widget = "pio/l2d-widget.min.js";
const expectedWidget = prepareMascotRenderer(fs.readFileSync(path.join(root, "client/public", widget), "utf8"));
if (fs.readFileSync(path.join(dir, widget), "utf8") !== expectedWidget) {
  throw new Error("Built Live2D renderer does not match the lazy blend version");
}
const template = fs.readFileSync(path.join(root, "client/public/pio/live2d-host.html"), "utf8");
const host = packMascotFrame(template, expectedWidget);
const fingerprint = createHash("sha256").update(host).digest("hex").slice(0, 20);
if (fs.readFileSync(path.join(dir, "pio/packed", "live2d-host-" + fingerprint + ".html"), "utf8") !== host ||
    gzipSync(host).length > 195 * 1024) {
  throw new Error("The versioned Live2D frame changed or exceeded 195 KiB compressed");
}
for (const file of ["NOIR/noir-preview.webp", "mao-preview.webp", "hiyori-preview.webp"]) {
  const preview = fs.readFileSync(path.join(dir, "pio/models", file));
  if (preview.toString("ascii", 8, 12) !== "WEBP" || preview.length < 4096 || preview.length >= 32 * 1024) {
    throw new Error("Expected a lightweight WebP preview for " + file);
  }
}
const rawModel = fs.readFileSync(path.join(dir, "pio/models/NOIR/noir.moc3"));
const hash = createHash("sha256").update(rawModel).digest("hex");
const packed = fs.readFileSync(path.join(dir, "pio/packed", `noir.${hash}.bin`));
if (packed.length >= rawModel.length || !gunzipSync(packed).equals(rawModel)) {
  throw new Error("Bundled Live2D model did not round-trip through gzip");
}
// This directory gets a long browser TTL. A constant filename would leave
// readers on a stale asset after a rollout. Expressive Code uses 5-char hashes.
for (const file of statics) {
  if (!file.startsWith(path.join(dir, "_astro") + path.sep)) continue;
  if (!/\.[\w-]{5,}\.[a-z0-9]+$/i.test(path.basename(file))) {
    throw new Error(`Unversioned asset in immutable directory: ${path.relative(dir, file)}`);
  }
}
const gzip = modules.reduce((sum, file) => sum + gzipSync(fs.readFileSync(file)).length, 0);
const toMiB = bytes => +(bytes / 1024 / 1024).toFixed(2);
console.log(JSON.stringify({
  staticFiles: statics.length,
  workerBytes, largestBytes: max,
  ...checkPagesFiles(dir),
  bundleReferences,
  staticTotalMiB: toMiB(total),
  largestAsset: path.relative(dir, maxFile),
  largestAssetMiB: toMiB(max),
  workerUncompressedMiB: toMiB(workerBytes),
  workerGzipMiB: toMiB(gzip),
}, null, 2));

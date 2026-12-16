import fs from "node:fs";
import path from "node:path";
import { gzipSync, gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { checkBuiltBundles } from "./check-bundle-links.mjs";
import { prepareMascotRenderer } from "../client/mascot-renderer.mjs";
const root=path.resolve(import.meta.dirname,"..");
function files(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(path.join(dir,e.name)):[path.join(dir,e.name)]);}
const dir=path.join(root,"client/dist");
if(!fs.existsSync(dir))throw new Error("Build client/dist before checking Cloudflare limits");
const all=files(dir);
const workerDir=path.join(dir,"_worker.js");
const statics=all.filter(p=>p!==workerDir&&!p.startsWith(workerDir+path.sep));
const bundleReferences = checkBuiltBundles(path.join(dir, "_astro"), statics);
const widget = "pio/l2d-widget.min.js";
const expectedWidget = prepareMascotRenderer(fs.readFileSync(path.join(root, "client/public", widget), "utf8"));
if (fs.readFileSync(path.join(dir, widget), "utf8") !== expectedWidget) {
  throw new Error("Built Live2D renderer does not match the lazy blend version");
}
const preview = fs.readFileSync(path.join(dir, "pio/models/NOIR/noir-preview.webp"));
if (preview.toString("ascii", 8, 12) !== "WEBP" || preview.length >= 32 * 1024) {
  throw new Error("Expected a lightweight WebP preview of the built-in mascot");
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
let max=0,total=0,maxFile="";
for(const p of statics){const size=fs.statSync(p).size;total+=size;if(size>max){max=size;maxFile=path.relative(dir,p);}if(size>25*1024*1024)throw new Error(`Pages asset exceeds 25 MiB: ${p}`);}
if(statics.length>20000)throw new Error(`Pages has ${statics.length} files, exceeding the Free plan 20,000 limit`);
const workerFiles=fs.statSync(workerDir).isDirectory()?files(workerDir):[workerDir];
const gzip=workerFiles.filter(p=>!p.endsWith('.map')).reduce((n,p)=>n+gzipSync(fs.readFileSync(p)).length,0);
if(gzip>3*1024*1024)throw new Error(`Pages Worker compressed modules exceed the Free plan 3 MiB limit: ${gzip} bytes`);
console.log(JSON.stringify({staticFiles:statics.length,bundleReferences,staticTotalMiB:+(total/1024/1024).toFixed(2),largestAsset:maxFile,largestAssetMiB:+(max/1024/1024).toFixed(2),workerGzipMiB:+(gzip/1024/1024).toFixed(2)},null,2));

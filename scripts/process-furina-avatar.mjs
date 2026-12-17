import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "../client/node_modules/sharp/dist/index.mjs";

// The user-provided original is kept in the project. Preserve its artwork and alpha.
const root = path.resolve(import.meta.dirname, "..");
const original = path.join(root, "client/public/assets/images/shirine-owner-original.png");
// Keep the entry artwork self-contained. A remote or relative SVG <image>
// would require another request and would be blocked in stand-alone <img> use.
const entry = path.join(root, "client/public/assets/images/furina-loading.svg");
const svg = await readFile(entry, "utf8");
const portrait = await sharp(original).resize(352, 352).webp({ quality: 70, alphaQuality: 20, effort: 5 }).toBuffer();
const image = /(<image id="st-furina"[^>]*\bhref=")[^"]*"/;
if (!image.test(svg)) throw new Error("Missing portrait in entry artwork");
const embedded = "data:image/webp;base64," + portrait.toString("base64");
const updated = svg.replace(image, (_, head) => head + embedded + '"');
if (updated !== svg) await writeFile(entry, updated);
if (process.argv.includes("--entry-only")) {
  console.log("Updated the embedded entry portrait.", portrait.length, "bytes.");
  process.exit(0);
}
for (const file of [
  "client/public/assets/images/demo-avatar.webp",
  "client/src/assets/images/demo-avatar.webp",
  "client/public/logo/icon.webp",
]) {
  await sharp(original).resize(512, 512).webp({ quality: 95, effort: 6 }).toFile(path.join(root, file));
}
for (const [file, size] of [
  ["docs/docs/public/shirine-logo.png", 512],
  ["docs/docs/public/shirine-icon.png", 128],
]) {
  await sharp(original).resize(size, size).png().toFile(path.join(root, file));
}
console.log("Updated the site owner, repository introduction and documentation portraits.");

import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const assets = fileURLToPath(new URL("./public/assets/", import.meta.url));
const avatar = "images/demo-avatar.webp";

// An explicit list prevents unrelated files in public/ from being included in
// bulk sync. Sizes and URLs come from the actual files shipped by this build.
export function presetMedia() {
  const clips = [
    ["music/url/dazbee.mp3", 241], ["music/url/hitori.mp3", 254],
    ["music/url/xryx.mp3", 246], ["music/url/cl.mp3", 243],
    ["audio/Baka.wav", 1], ["audio/Ciallo.wav", 1], ["audio/Ehe.wav", 1],
    ["audio/Imoi.wav", 2], ["audio/Zako.wav", 4],
  ];
  const pictures = [
    "images/banner/desktop/1.webp", "images/banner/mobile/1.webp", avatar,
    "anime/lkls.webp", "anime/rynh.webp", "anime/laxxx.webp", "anime/tz1.webp", "anime/cmmn.webp",
  ];
  return [...clips, ...pictures.map(key => [key])].map(([key, duration]) => {
    const file = statSync(join(assets, key));
    if (!file.isFile() || !file.size) throw new Error("Missing preset: " + key);
    // Match the content part of the server-generated object name so a repeat
    // sync can skip an exact copy in the selected bucket.
    const fingerprint = createHash("sha1").update(readFileSync(join(assets, key))).digest("hex");
    return { key, size: file.size, url: "/assets/" + key, duration, fingerprint, uploaded: "", isPreset: true };
  });
}

// The Cloudflare adapter serves static images unchanged. Generate real small
// variants once per build and give each a stable, content-specific address.
export function ownerPreviews(enabled) {
  const source = join(assets, avatar);
  const hash = createHash("sha256").update(readFileSync(source)).digest("hex").slice(0, 12);
  const manifest = enabled ? [64, 96, 192, 256, 384].map(width => ({
    width, src: `/assets/images/owner/${hash}-${width}.webp`,
  })) : [];
  return {
    manifest,
    integration: {
      name: "shirine-owner-previews",
      hooks: {
        "astro:build:done": async ({ dir, logger }) => {
          const { default: sharp } = await import("sharp");
          for (const { width, src } of manifest) {
            const dest = join(fileURLToPath(dir), src);
            await mkdir(dirname(dest), { recursive: true });
            await sharp(source).resize(width, width).webp({ quality: 85, effort: 5 }).toFile(dest);
          }
          logger.info(`Built ${manifest.length} responsive profile pictures.`);
        },
      },
    },
  };
}

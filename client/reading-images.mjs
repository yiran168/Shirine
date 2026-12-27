import { createHash } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Generate only from the shipped public banners and music covers. A URL in the database,
// a media proxy path or an arbitrary local path is never a build input.
const root = fileURLToPath(new URL("./src/assets/images/", import.meta.url));
const groups = [
  ["banner/mobile", "banner-mobile", [480, 640, 828, 1080]],
  ["banner/desktop", "banner-desktop", [1280, 1600, 1920]],
  ["music", "music-cover", [64, 128]],
];

export async function readingImages(enabled) {
  const manifest = {};
  const images = new Map();
  if (enabled) {
    const { default: sharp } = await import("sharp");
    for (const [path, group, sizes] of groups) {
      const folder = join(root, path);
      if (!existsSync(folder)) continue;
      for (const file of readdirSync(folder, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
        if (!file.isFile() || !/^[\w-]+\.webp$/i.test(file.name)) continue;
        const image = sharp(join(folder, file.name));
        const { width, pages } = await image.metadata();
        if (!width || pages > 1) continue;
        const candidates = [];
        for (const size of new Set(sizes.map(size => Math.min(width, size)))) {
          const bytes = await image.clone().resize({ width: size, withoutEnlargement: true })
            .webp({ quality: 80, effort: 5 }).toBuffer();
          const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 16);
          const src = `/_astro/${group}-${size}.${hash}.webp`;
          images.set(src, bytes);
          candidates.push({ width: size, src });
        }
        manifest[`/assets/images/${path}/${file.name}`] = candidates;
      }
    }
  }
  return {
    manifest,
    integration: {
      name: "shirine-reading-images",
      hooks: {
        "astro:build:done": async ({ dir, logger }) => {
          for (const [src, bytes] of images) {
            const dest = join(fileURLToPath(dir), src);
            await mkdir(dirname(dest), { recursive: true });
            await writeFile(dest, bytes);
          }
          logger.info(`Built ${images.size} responsive banners and cover thumbnails.`);
        },
      },
    },
  };
}

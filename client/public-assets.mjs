import catalog from "../shared/media-presets.json" with { type: "json" };
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { packMascotFrame, prepareMascotRenderer } from "./mascot-renderer.mjs";

const assets = fileURLToPath(new URL("./public/assets/", import.meta.url));
const avatar = "images/demo-avatar.webp";

// Pages serves .moc3 as an uncompressed binary. Keep the original available
// for custom integrations and browsers without native gzip decompression.
export function packagedMascot(enabled) {
  const renderer = "/pio/l2d-widget.min.js";
  const script = prepareMascotRenderer(readFileSync(new URL("./public" + renderer, import.meta.url), "utf8"));
  const source = readFileSync(new URL("./public/pio/models/NOIR/noir.moc3", import.meta.url));
  const digest = createHash("sha256").update(source).digest("hex");
  const src = `/pio/packed/noir.${digest}.bin`;
  const template = readFileSync(new URL("./public/pio/live2d-host.html", import.meta.url), "utf8");
  const frame = packMascotFrame(template, script);
  const frameHash = createHash("sha256").update(frame).digest("hex").slice(0, 20);
  const host = `/pio/packed/live2d-host-${frameHash}`;
  return {
    src: enabled ? src : "",
    host: enabled ? host : "/pio/live2d-host.html",
    integration: {
      name: "shirine-packed-mascot",
      hooks: {
        "astro:server:setup": ({ server }) => {
          server.middlewares.use((req, res, next) => {
            if (req.method !== "GET" || req.url?.split("?")[0] !== renderer) return next();
            res.setHeader("Content-Type", "text/javascript; charset=utf-8");
            res.end(script);
          });
        },
        "astro:build:done": async ({ dir, logger }) => {
          if (!enabled) return;
          await writeFile(join(fileURLToPath(dir), renderer), script);
          const target = join(fileURLToPath(dir), src);
          const data = gzipSync(source, { level: 9 });
          await mkdir(dirname(target), { recursive: true });
          await writeFile(target, data);
          // Pages resolves extensionless HTML. Leave the legacy host and
          // standalone script in place for cached pages and custom embeds.
          await writeFile(join(fileURLToPath(dir), host + ".html"), frame);
          logger.info(`Compressed default model from ${source.length} to ${data.length} bytes.`);
        },
      },
    },
  };
}

// An explicit list prevents unrelated files in public/ from being included in
// bulk sync. Sizes and URLs come from the actual files shipped by this build.
export function presetMedia() {
  return catalog.map(([key, duration]) => {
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

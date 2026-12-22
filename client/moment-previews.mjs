import { existsSync, readdirSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Only public assets shipped with this build are eligible. Uploaded objects
// always keep their own media access checks and never enter this manifest.
const publicRoot = fileURLToPath(new URL("./public/", import.meta.url));
const images = join(publicRoot, "images", "moments");

// A locked cover must never rely on a filter over the actual photo. Only these
// bundled landscapes can reach the visitor, already defocused at build time.
export async function lockedScenes() {
	const { default: sharp } = await import("sharp");
	const scenes = [];
	for (const index of [1, 2, 3, 4]) {
		const source = join(images, "scenery", `scene-${index}.webp`);
		if (!existsSync(source)) continue;
		const bytes = await sharp(source).rotate().resize(64, 40, { fit: "cover" })
			.blur(3.1).modulate({ saturation: 1.12, brightness: 1.08 })
			.webp({ quality: 82 }).toBuffer();
		scenes.push("data:image/webp;base64," + bytes.toString("base64"));
	}
	return scenes;
}

export function momentPreviews(enabled) {
	const manifest = {};
	if (enabled && existsSync(images)) {
		for (const file of readdirSync(images, { recursive: true }).sort()) {
			const path = file.replaceAll("\\", "/");
			if (!/^[\w/-]+\.webp$/i.test(path)) continue;
			manifest["/images/moments/" + path] = [256, 512].map(width => ({
				width, src: `/images/moment-previews/${width}/${path}`,
			}));
		}
	}
	return {
		manifest,
		integration: {
			name: "shirine-moment-previews",
			hooks: {
				"astro:build:done": async ({ dir, logger }) => {
					const root = fileURLToPath(dir);
					const { default: sharp } = await import("sharp");
					let count = 0;
					for (const [original, previews] of Object.entries(manifest)) {
						// Process one original at a time to bound memory usage in CI.
						const source = sharp(join(publicRoot, original)).rotate();
						await Promise.all(previews.map(async ({ width, src }) => {
							const dest = join(root, src);
							await mkdir(dirname(dest), { recursive: true });
							await source.clone().resize(width, width * 3 / 4, { fit: "cover" })
								.webp({ quality: 80 }).toFile(dest);
							count++;
						}));
					}
					logger.info(`Built ${count} responsive moment previews.`);
				},
			},
		},
	};
}

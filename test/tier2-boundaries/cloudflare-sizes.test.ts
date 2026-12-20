import { expect, test } from "bun:test";
import { checkCloudflareSizes } from "../../scripts/cloudflare-sizes.mjs";

const MiB = 1024 * 1024;
const modules = ["index.js", "chunks/render.js", "index.js.map"];

test("Worker size uses the combined uncompressed modules, excluding source maps", () => {
  const sizes: Record<string, number> = {
    "index.js": 55 * MiB,
    "chunks/render.js": 9 * MiB,
    "index.js.map": 72 * MiB,
  };
  const check = () => checkCloudflareSizes([], modules, (file: string) => sizes[file]);
  expect(check().workerBytes).toBe(64 * MiB);
  expect(check().modules).toEqual(["index.js", "chunks/render.js"]);
  sizes["chunks/render.js"]++;
  expect(check).toThrow("64 MiB before compression");
});

test("Pages applies its file limit to each static asset and counts static files separately", () => {
  const files = Array.from({ length: 20_000 }, (_, i) => "asset-" + i);
  const result = checkCloudflareSizes(files, ["index.js"], (file: string) =>
    file === "index.js" ? 57 * MiB : file === "asset-7" ? 25 * MiB : 1);
  expect(result.maxFile).toBe("asset-7");
  expect(result.total).toBe(25 * MiB + 19_999);
  expect(result.workerBytes).toBe(57 * MiB);
  expect(() => checkCloudflareSizes([...files, "extra"], [], () => 1)).toThrow("20,000");
  expect(() => checkCloudflareSizes(["large.mp3"], [], () => 25 * MiB + 1))
    .toThrow("25 MiB: large.mp3");
});

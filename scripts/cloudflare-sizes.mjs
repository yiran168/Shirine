import { statSync } from "node:fs";

const MiB = 1024 * 1024;

// https://developers.cloudflare.com/pages/platform/limits/
// https://developers.cloudflare.com/changelog/post/2026-09-04-increased-worker-size-limit/
export function checkCloudflareSizes(statics, workerFiles, sizeOf = file => statSync(file).size) {
  if (statics.length > 20_000) {
    throw new Error(`Pages has ${statics.length} files, exceeding the Free plan 20,000 limit`);
  }
  let total = 0, max = 0, maxFile = "";
  for (const file of statics) {
    const size = sizeOf(file);
    if (size > 25 * MiB) throw new Error(`Pages asset exceeds 25 MiB: ${file}`);
    total += size;
    if (size > max) {
      max = size;
      maxFile = file;
    }
  }

  // Maps are debugging data. Sum all executable modules before compression.
  const modules = workerFiles.filter(file => !file.endsWith(".map"));
  const workerBytes = modules.reduce((sum, file) => sum + sizeOf(file), 0);
  if (workerBytes > 64 * MiB) {
    throw new Error(`Pages Worker modules exceed 64 MiB before compression: ${workerBytes} bytes`);
  }
  return { max, maxFile, total, modules, workerBytes };
}

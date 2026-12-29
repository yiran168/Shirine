import path from "node:path";
import { existsSync, readFileSync, statSync } from "node:fs";

const MiB = 1024 * 1024;
export const pagesFileLimit = 20_000;

// https://developers.cloudflare.com/pages/platform/limits/
// https://developers.cloudflare.com/changelog/post/2026-09-04-increased-worker-size-limit/
export function checkCloudflareSizes(statics, workerFiles, sizeOf = file => statSync(file).size) {
  if (statics.length > pagesFileLimit) {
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

  const { modules, workerBytes } = checkWorkerFiles(workerFiles, sizeOf, "Pages Worker");
  return { max, maxFile, total, modules, workerBytes };
}

// https://developers.cloudflare.com/workers/platform/limits/
export function checkWorkerFiles(workerFiles, sizeOf = file => statSync(file).size, label = "API Worker") {
  // Maps are debugging data. Sum all executable modules before compression.
  const modules = workerFiles.filter(file => !file.endsWith(".map"));
  const workerBytes = modules.reduce((sum, file) => sum + sizeOf(file), 0);
  if (workerBytes > 64 * MiB) {
    throw new Error(`${label} modules exceed 64 MiB before compression: ${workerBytes} bytes`);
  }
  return { modules, workerBytes };
}

export function checkBindings(vars) {
  const entries = Object.entries(vars);
  if (entries.length > 64) throw new Error("Worker exceeds 64 environment variables on Free");
  for (const [name,value] of entries) {
    const size = Buffer.byteLength(typeof value === "string" ? value : JSON.stringify(value));
    if (size > 5_000) throw new Error("Worker variable exceeds 5 KB: " + name);
  }
  return entries.length;
}

function rules(source) {
  return source.split(/\r?\n/).filter(line => line.trim() && !line.trimStart().startsWith("#"));
}

// https://developers.cloudflare.com/pages/functions/routing/
// https://developers.cloudflare.com/pages/configuration/redirects/
export function checkPagesRules({routes, headers="", redirects=""}) {
  let routeCount = 0;
  if (routes) {
    if (!Array.isArray(routes.include) || !Array.isArray(routes.exclude) || !routes.include.length)
      throw new Error("Pages _routes.json must include at least one route");
    const paths = [...routes.include, ...routes.exclude];
    if (paths.length > 100 || paths.some(rule => typeof rule !== "string" || rule.length > 100))
      throw new Error("Pages accepts 100 routes total, at most 100 characters per rule");
    routeCount = paths.length;
  }
  const lines = rules(headers);
  const headerRules = lines.filter(line => !/^\s/.test(line)).length;
  if (headerRules > 100 || lines.some(line => line.length > 2_000))
    throw new Error("Pages _headers exceeds 100 rules or 2,000 characters per line");
  let fixed = 0, dynamic = 0;
  for (const line of rules(redirects)) {
    const source = line.trim().split(/\s+/)[0].replace(/^https?:\/\//i, "");
    if (line.length > 1_000) throw new Error("Pages redirect exceeds 1,000 characters");
    if (/[*:]|^\/\//.test(source)) dynamic++;
    else fixed++;
  }
  if (fixed > 2_000 || dynamic > 100)
    throw new Error("Pages accepts 2,000 static redirects and 100 dynamic redirects");
  return { routeCount, headerRules, staticRedirects: fixed, dynamicRedirects: dynamic };
}

export function checkPagesFiles(dir) {
  const read = name => {
    const file = path.join(dir, name);
    return existsSync(file) ? readFileSync(file,"utf8") : "";
  };
  const routes = read("_routes.json");
  return checkPagesRules({routes: routes ? JSON.parse(routes) : undefined, headers: read("_headers"), redirects: read("_redirects")});
}

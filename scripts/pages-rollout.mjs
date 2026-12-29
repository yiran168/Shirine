import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { checkBundleLinks } from "./check-bundle-links.mjs";
import { pagesFileLimit } from "./cloudflare-sizes.mjs";

// One bounded snapshot of a *clean* build. Never copy a release directory,
// a media upload, source maps, HTML, Worker modules or account-specific data.
const asset = /^(?!\.)(?!.*\.\.)[\w.-]+\.[\w-]{5,32}\.(?:m?js|css|woff2?|ttf|png|webp|svg|gif|avif|jpe?g)$/;
const sha = /^[a-f0-9]{40}$/;
const maxFiles = 1200;
const maxBytes = 24 * 1024 * 1024;
const maxJson = 34 * 1024 * 1024;
const hash = bytes => createHash("sha256").update(bytes).digest("hex");

function ensure(ok) {
  if (!ok) throw new Error("Invalid Pages bundle snapshot");
}

function capture(dir, project, commit) {
  const names = readdirSync(dir);
  ensure(names.length && names.length <= maxFiles && sha.test(commit));
  const files = [];
  let total = 0;
  for (const name of names.sort()) {
    ensure(name.length <= 240 && asset.test(name));
    const path = join(dir, name);
    const info = lstatSync(path);
    ensure(info.isFile() && (total += info.size) <= maxBytes);
    const data = readFileSync(path);
    files.push({ name, digest: hash(data), data: data.toString("base64") });
  }
  return { version: 1, project, commit, files };
}

function previous(snapshot, project) {
  const info = lstatSync(snapshot);
  ensure(info.isFile() && info.size <= maxJson);
  const old = JSON.parse(readFileSync(snapshot, "utf8"));
  ensure(old.version === 1 && old.project === project && sha.test(old.commit));
  ensure(Array.isArray(old.files) && old.files.length && old.files.length <= maxFiles);
  const files = new Map();
  let total = 0;
  for (const { name, digest, data } of old.files) {
    ensure(typeof name === "string" && name.length <= 240 && asset.test(name) && !files.has(name));
    ensure(typeof data === "string");
    const bytes = Buffer.from(data, "base64");
    ensure((total += bytes.length) <= maxBytes && hash(bytes) === digest);
    files.set(name, bytes);
  }
  checkBundleLinks(files, bytes => bytes.toString("utf8"));
  return { commit: old.commit, files };
}

export function stagePagesRollout({ root, project, commit, staticFiles }) {
  const dir = join(root, "client", "dist", "_astro");
  const folder = join(root, ".cache", "shirine-pages");
  const snapshot = join(folder, "snapshot.json");
  let fresh, old;
  let reason = "cold start";
  try {
    fresh = capture(dir, project, commit);
    mkdirSync(folder, { recursive: true });
    ensure(lstatSync(folder).isDirectory());
    const info = lstatSync(snapshot, { throwIfNoEntry: false });
    if (info) {
      ensure(info.isFile() && info.nlink === 1);
      try {
        old = previous(snapshot, project);
      } catch {
        reason = "invalid snapshot";
      }
    }
    // actions/cache publishes this single file only after a successful job.
    // Take the snapshot before merging or obsolete files would accumulate.
    writeFileSync(snapshot, JSON.stringify(fresh));
  } catch {
    return { retained: 0, reason: "snapshot unavailable" };
  }
  if (!old) return { retained: 0, reason };
  const current = new Map(fresh.files.map(file => [file.name, file.digest]));
  const extra = [];
  for (const [name, data] of old.files) {
    if (!current.has(name)) extra.push([name, data]);
    else if (current.get(name) !== hash(data)) return { retained: 0, reason: "asset collision" };
  }
  if (staticFiles + extra.length > pagesFileLimit) return { retained: 0, reason: "file budget" };

  // Never overwrite a current build. If a write fails, fail this job rather
  // than shipping a half-copied graph of modules with broken imports.
  for (const [name, data] of extra) writeFileSync(join(dir, name), data, { flag: "wx" });
  return { retained: extra.length, previous: old.commit.slice(0, 12) };
}

// Run only on an isolated backup runner. The application never receives
// credentials for the archive. No restore operation writes to production.
import { S3Client } from "bun";
import { Database } from "bun:sqlite";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

type FileRecord = { slot: string; name: string; bytes: number; hash: string };
type Store = {
  read: (key: string) => Promise<Buffer>;
  write: (key: string, value: Buffer) => Promise<void>;
  list: (prefix: string) => AsyncIterable<string>;
  remove: (key: string) => Promise<void>;
};
type Source = { id: string; client: Store };
type Manifest = { version: 1; created: number; entries: FileRecord[] };
const hash = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const prefix = "shirine-archive/v1/";
function ensure(value: unknown): asserts value {
  if (!value) throw Error("validation");
}
function env(name: string) {
  const value = process.env[name]?.trim();
  ensure(value);
  return value;
}
function store(input: Record<string, string>): Store {
  const endpoint = new URL(input.endpoint);
  ensure(
    endpoint.protocol === "https:" &&
      !endpoint.username &&
      !endpoint.password &&
      !endpoint.search &&
      endpoint.pathname === "/" &&
      input.bucket &&
      input.accessKeyId &&
      input.secretAccessKey,
  );
  const client = new S3Client({
    endpoint: endpoint.origin,
    bucket: input.bucket,
    accessKeyId: input.accessKeyId,
    secretAccessKey: input.secretAccessKey,
    region: input.region || "auto",
  });
  return {
    async read(key) {
      return Buffer.from(await client.file(key).arrayBuffer());
    },
    async write(key, value) {
      await client.write(key, value, { type: "application/octet-stream" });
    },
    async remove(key) {
      await client.delete(key);
    },
    async *list(prefix) {
      let token: string | undefined;
      do {
        const page = await client.list({
          prefix,
          maxKeys: 500,
          ...(token ? { continuationToken: token } : {}),
        });
        for (const row of page.contents || []) {
          ensure(row.key?.startsWith(prefix));
          yield row.key;
        }
        if (!page.isTruncated) break;
        ensure(page.nextContinuationToken && page.nextContinuationToken !== token);
        token = page.nextContinuationToken;
      } while (token);
    },
  };
}
export function archive(key: Buffer, destination: Store) {
  ensure(key.length === 32);
  async function save(path: string, value: Buffer) {
    const iv = randomBytes(12),
      cipher = createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(Buffer.from(path));
    const content = Buffer.concat([cipher.update(value), cipher.final()]);
    await destination.write(path, Buffer.concat([iv, cipher.getAuthTag(), content]));
  }
  async function read(path: string) {
    const data = await destination.read(path);
    const decipher = createDecipheriv("aes-256-gcm", key, data.subarray(0, 12));
    decipher.setAAD(Buffer.from(path));
    decipher.setAuthTag(data.subarray(12, 28));
    return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]);
  }
  async function verify(root: string, manifest: Manifest) {
    ensure(manifest.version === 1 && manifest.entries.length > 0);
    const names = new Set<string>();
    for (const entry of manifest.entries) {
      ensure(/^\d{8}$/.test(entry.slot) && !names.has(entry.name));
      const body = await read(root + entry.slot);
      ensure(body.length === entry.bytes && hash(body) === entry.hash);
      names.add(entry.name);
      if (entry.name === "database.sql") validateDump(body);
    }
    ensure(names.has("database.sql"));
    return names.size;
  }
  async function create(sql: Buffer, sources: Source[]) {
    validateDump(sql);
    const root = prefix + new Date().toISOString().slice(0, 10) + "-" + randomBytes(8).toString("hex") + "/";
    const manifest: Manifest = { version: 1, created: Date.now(), entries: [] };
    async function add(name: string, value: Buffer) {
      const slot = String(manifest.entries.length).padStart(8, "0");
      await save(root + slot, value);
      manifest.entries.push({ name, slot, bytes: value.length, hash: hash(value) });
    }
    await add("database.sql", sql);
    for (const { id, client } of sources) {
      ensure(/^[a-z0-9-]{1,48}$/.test(id));
      for await (const name of client.list("")) {
        if (name.startsWith("_shirine-preview/v1/staging/")) continue;
        await add(id + "/" + name, await client.read(name));
      }
    }
    await verify(root, manifest);
    await save(root + "manifest", Buffer.from(JSON.stringify(manifest)));
    const saved = await read(root + "manifest");
    ensure(saved.toString() === JSON.stringify(manifest));
    return { root, total: manifest.entries.length };
  }
  async function drill(root: string) {
    ensure(root.startsWith(prefix) && /^[0-9]{4}-\d\d-\d\d-[a-f0-9]{16}\/$/.test(root.slice(prefix.length)));
    return verify(root, JSON.parse((await read(root + "manifest")).toString()));
  }
  async function expire(days: number, keep: string) {
    ensure(Number.isInteger(days) && days >= 7 && days <= 3650);
    const manifests = [];
    for await (const path of destination.list(prefix)) {
      if (!/^\d{4}-\d\d-\d\d-[a-f0-9]{16}\/manifest$/.test(path.slice(prefix.length))) continue;
      const root = path.slice(0, -8);
      if (root !== keep) manifests.push(root);
    }
    // Authenticate every manifest and retain another complete archive.
    for (const root of manifests.sort().reverse().slice(1)) {
      const meta: Manifest = JSON.parse((await read(root + "manifest")).toString());
      if (!Number.isFinite(meta.created) || meta.created > Date.now() - days * 86400000) continue;
      for (const file of meta.entries) {
        ensure(/^\d{8}$/.test(file.slot));
        await destination.remove(root + file.slot);
      }
      await destination.remove(root + "manifest");
    }
  }
  return { create, drill, expire };
}

function validateDump(body: Buffer) {
  const db = new Database(":memory:");
  try {
    const sql = body.toString("utf8");
    ensure(sql.trim() && !/^\s*(?:ATTACH|DETACH|VACUUM\s+INTO)\b/im.test(sql));
    db.exec("PRAGMA temp_store=MEMORY; PRAGMA foreign_keys=OFF;");
    db.exec(sql);
    ensure(db.query("PRAGMA integrity_check").values()[0]?.[0] === "ok");
    ensure(!db.query("PRAGMA foreign_key_check").get());
    for (const table of ["posts", "users", "albums", "moments", "system_configs"]) {
      ensure(db.query("SELECT 1 FROM sqlite_master WHERE name=? AND type='table'").get(table));
    }
  } finally {
    db.close();
  }
}

async function api(path: string, payload: object) {
  const account = env("SNAPSHOT_ACCOUNT"),
    id = env("SNAPSHOT_DB");
  ensure(/^[a-f0-9]{32}$/i.test(account) && /^[a-f0-9-]{36}$/i.test(id));
  const r = await fetch(
    "https://api.cloudflare.com/client/v4/accounts/" + account + "/d1/database/" + id + "/" + path,
    {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(90000),
      headers: { authorization: "Bearer " + env("SNAPSHOT_TOKEN"), "content-type": "application/json" },
      body: JSON.stringify(payload),
    },
  );
  ensure(r.ok);
  const data = (await r.json()) as any;
  ensure(data.success);
  return data.result;
}
async function exportSql() {
  let bookmark: string | undefined;
  for (let attempt = 0; attempt < 120; attempt++) {
    const task = await api("export", { output_format: "polling", current_bookmark: bookmark });
    ensure(task.success && task.status !== "error");
    if (task.status === "complete") {
      const url = new URL(task.result.signed_url);
      ensure(url.protocol === "https:" && !url.username && !url.password);
      const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(180000) });
      ensure(response.ok);
      return Buffer.from(await response.arrayBuffer());
    }
    ensure(task.at_bookmark);
    bookmark = task.at_bookmark;
    await Bun.sleep(2000);
  }
  throw Error("timeout");
}
async function main() {
  const dest = JSON.parse(env("SNAPSHOT_DESTINATION"));
  const backup = archive(Buffer.from(env("SNAPSHOT_KEY"), "base64"), store(dest));
  if (process.argv[2] === "drill") {
    const total = await backup.drill(prefix + env("SNAPSHOT_NAME") + "/");
    console.log("Isolated verification passed for %d files.", total);
    return;
  }
  ensure(process.argv[2] === "save");
  const sources = JSON.parse(env("SNAPSHOT_SOURCES")) as Record<string, string>[];
  ensure(sources.length > 0 && new Set(sources.map((s) => s.id)).size === sources.length);
  const clients = sources.map((s) => {
    ensure(s.bucket !== dest.bucket && s.accessKeyId !== dest.accessKeyId);
    return { id: s.id, client: store(s) };
  });
  const result = await backup.create(await exportSql(), clients);
  console.log("Archive verified", result.root.slice(prefix.length, -1), result.total);
  await backup.expire(Number(process.env.SNAPSHOT_DAYS || 30), result.root);
  await api("query", {
    sql: "INSERT OR REPLACE INTO system_configs(key,value) VALUES('snapshot_verified',cast(unixepoch() AS TEXT))",
  });
}
if (import.meta.main)
  main().catch(() => {
    console.error("Archive step failed. Check credentials, resources, retention and integrity.");
    process.exitCode = 1;
  });

import { it, expect, spyOn } from "bun:test";
import { archive } from "../../scripts/snapshot";
import { createTestEnv } from "../helpers/test-env";
import { saveStorageConfig } from "../../server/src/core/storage";

function memory() {
  const files = new Map<string, Buffer>();
  return {
    files,
    async read(k: string) {
      return files.get(k)!;
    },
    async write(k: string, v: Buffer) {
      files.set(k, v);
    },
    async remove(k: string) {
      files.delete(k);
    },
    async *list(p: string) {
      for (const k of files.keys()) if (k.startsWith(p)) yield k;
    },
  };
}
it("restores an archive into isolated SQLite and detects corrupted media and incomplete tables", async () => {
  const source = memory(),
    dest = memory();
  source.files.set("pic.png", Buffer.from("image"));
  source.files.set("audio/song.mp3", Buffer.from("audio"));
  const a = archive(Buffer.alloc(32, 1), dest);
  const sql = Buffer.from(await Bun.file("server/src/db/schema.sql").text());
  const r = await a.create(sql, [{ id: "r2", client: source }]);
  expect(await a.drill(r.root)).toBe(3);
  expect(Array.from(dest.files.keys()).every((k) => !k.includes("pic.png"))).toBe(true);
  expect(dest.files.get(r.root + "00000000")?.includes("CREATE TABLE")).toBe(false);
  await expect(a.create(Buffer.from("CREATE TABLE users(id INTEGER);"), [])).rejects.toThrow();
  await expect(a.expire(1, r.root)).rejects.toThrow();
  expect(source.files.size).toBe(2);
  dest.files.set(r.root + "00000001", Buffer.from("broken"));
  await expect(a.drill(r.root)).rejects.toThrow();
  expect(source.files.get("pic.png")?.toString()).toBe("image");
});
it("a verified S3 mirror keeps the original media gate, rejects direct access and rolls back", async () => {
  const env = createTestEnv();
  const admin = await env.createSuperadmin(),
    reader = await env.createUser();
  const source = "uploads/preview.png",
    path = "/api/blob/" + source;
  await env.storage.put(source, Buffer.from("fixture"));
  await env.createPost({ permissionType: "login_required", image: path });
  await saveStorageConfig(env.env, {
    defaultId: "r2",
    channels: [
      {
        id: "library",
        name: "test",
        bucket: "assets",
        region: "auto",
        endpoint: "https://bucket.example",
        enabled: true,
        provider: "custom",
        pathStyle: true,
        accessKeyId: "local",
        secretAccessKey: "test-only",
      },
    ],
  });
  const send = (action: string, cookie = admin.cookie) =>
    env.requestJson("/api/admin/ops/move", {
      method: "PUT",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ source, action, to: "library" }),
    });
  let content = Buffer.from(""),
    reads = 0;
  const mock = spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const r = input as Request;
    expect(new URL(r.url).hostname).toBe("bucket.example");
    if (r.method === "PUT") {
      content = Buffer.from(await r.arrayBuffer());
      return new Response("");
    }
    if (r.method === "DELETE") {
      content = Buffer.from("");
      return new Response("");
    }
    reads++;
    return new Response(content, {
      headers: { "Content-Length": String(content.length), "Content-Type": "image/png" },
    });
  });
  try {
    expect((await send("copy", reader.cookie)).status).toBe(403);
    expect((await send("copy")).data).toEqual({ success: true });
    expect(content.toString()).toBe("fixture");
    const destination = (
      env.d1.sqlite.query("SELECT destination FROM media_transfers").get() as { destination: string }
    ).destination;
    expect((await env.requestMedia("/api/blob/" + destination)).status).toBe(404);
    content = Buffer.from("altered");
    expect((await send("activate")).status).toBe(400);
    content = Buffer.from("fixture");
    expect((await send("activate")).status).toBe(200);
    const before = reads;
    expect((await env.requestMedia(path)).status).toBe(401);
    expect(reads).toBe(before);
    expect(await (await env.requestMedia(path, { headers: { Cookie: reader.cookie } })).text()).toBe(
      "fixture",
    );
    expect(reads).toBe(before + 1);
    expect((await send("remove")).status).toBe(400);
    expect((await send("revert")).status).toBe(200);
    expect((await send("remove")).status).toBe(200);
    expect(content.length).toBe(0);
    expect(await (await env.requestMedia(path, { headers: { Cookie: reader.cookie } })).text()).toBe(
      "fixture",
    );
    expect(reads).toBe(before + 1);
  } finally {
    mock.mockRestore();
    env.close();
  }
});

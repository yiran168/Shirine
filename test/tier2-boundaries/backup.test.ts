import { afterEach, beforeEach, expect, test } from "bun:test";
import { TestEnvironment } from "../helpers/test-env";
import { archiveKinds, type ArchiveRecord, type Assessment } from "../../shared/content-backup";

let source: TestEnvironment, target: TestEnvironment, author: string, manager: string;
const path = "/api/admin/editions/backup";
beforeEach(async () => {
  source = new TestEnvironment();
  target = new TestEnvironment();
  for (const e of [source, target]) e.d1.sqlite.exec("PRAGMA foreign_keys=ON");
  author = (await source.createSuperadmin()).cookie;
  manager = (await target.createSuperadmin("restore_manager")).cookie;
  source.env.MANAGED_R2_ORIGIN = "https://origin.example.com";
  source.d1.sqlite
    .exec(`INSERT INTO posts(id,title,slug,content,image,permission_type,encrypted,password,password_hint) VALUES
    (1,'保密','locked','hello ![img](https://origin.example.com/protected/item.jpg)','/api/blob/cover.jpg','password',1,'secret-for-test','do-not-back-up'),
    (3,'Shared','public','Hello','','public',0,'','');
    UPDATE posts SET created_at=1512345678,updated_at=1612345678,published_at=1512345679 WHERE id=1;
    INSERT INTO discussion_threads(key,policy,post_id) VALUES('post:3','login_required',3);
    INSERT INTO discussion_comments(thread_key,user_id,content) VALUES('post:3',1,'private-test-comment');
    INSERT INTO moments(content,category,images) VALUES('测试动态','日常','[{"src":"/api/blob/cat.png","alt":"猫"}]');
    INSERT INTO albums(title,slug,permission_type,required_points) VALUES('图集','gallery','points_required',5);
    INSERT INTO album_photos(album_id,url,sort_order) VALUES(1,'/api/blob/final.png',2),(1,'/api/blob/first.png',0);
    UPDATE album_photos SET created_at=1543219876;
    INSERT INTO pages(title,slug,content) VALUES('About','about','page body');
    INSERT INTO series(title,summary,version) VALUES ('教育','教程','v');
    INSERT INTO series_posts(series_id,post_id,position) VALUES(1,1,1),(1,3,0);`);
});
afterEach(() => {
  source.close();
  target.close();
});
const exportRows = async (kind: string, cookie = author, after?: number) =>
  source.requestJson(path + "?kind=" + kind + (after ? "&after=" + after : ""), { headers: { Cookie: cookie } });
const command = (action: string, data: object, cookie = manager) =>
  target.requestJson(path + "/" + action, {
    method: "POST",
    headers: { Cookie: cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ version: 1, ...data }),
  });
const review = async (items: ArchiveRecord[]) =>
  (await command("preview", { records: items })).data.data.items as Assessment[];
const get = (sql: string) => target.d1.sqlite.query(sql).get() as any;

test("archive round trip retains visibility, sorted photos, post IDs, comment policies and series without credentials", async () => {
  const records: ArchiveRecord[] = [];
  for (const kind of archiveKinds) {
    const r = await exportRows(kind);
    expect(r.status).toBe(200);
    expect(r.headers.get("Cache-Control")).toContain("no-store");
    expect(r.headers.get("content-type")).toContain("application/vnd.shirine.archive");
    records.push(...r.data.data.records);
  }
  const raw = JSON.stringify(records);
  for (const s of [
    "origin.example.com",
    "?expires=",
    "secret-for-test",
    "do-not-back-up",
    "private-test-comment",
    "password_hash",
    "JWT_SECRET",
  ])
    expect(raw).not.toContain(s);
  expect(raw).toContain("/api/blob/protected/item.jpg");
  expect(records).toHaveLength(6);
  const items = await review(records);
  expect(items.map(row => row.status)).toEqual(["protected", "ready", "ready", "ready", "ready", "missing"]);
  expect(get("SELECT count(*) n FROM posts").n).toBe(0);
  for (const [i, item] of records.entries()) {
    const ticket = items[i].ticket;
    if (i === 0) expect((await command("restore", { item, ticket })).data.data.status).toBe("protected");
    const r = await command("restore", { item, ticket, password: "new access code" });
    expect(r.status).toBe(200);
    expect(r.data.data.status).toBe("restored");
    expect((await command("restore", { item, ticket })).data.data.status).toBe("existing");
  }
  for (const table of ["posts", "moments", "albums", "pages"])
    expect(get("SELECT count(*) n FROM " + table + " WHERE draft!=1").n).toBe(0);
  expect(get("SELECT created_at,updated_at,published_at FROM posts WHERE id=1")).toEqual({
    created_at: 1512345678,
    updated_at: 1612345678,
    published_at: 1512345679,
  });
  expect(get("SELECT created_at=published_at same FROM posts WHERE id=3").same).toBe(1);
  expect(get("SELECT created_at FROM album_photos LIMIT 1").created_at).toBe(1543219876);
  expect(get("SELECT password,encrypted FROM posts WHERE id=1")).toEqual({
    password: "new access code",
    encrypted: 1,
  });
  expect(get("SELECT password FROM posts WHERE id=3").password).toBe("");
  expect(get("SELECT required_points n FROM albums").n).toBe(5);
  expect(get("SELECT policy FROM discussion_threads WHERE post_id=3").policy).toBe("login_required");
  expect(get("SELECT url FROM album_photos ORDER BY sort_order LIMIT 1").url).toBe("/api/blob/first.png");
  expect(get("SELECT post_id FROM series_posts ORDER BY position LIMIT 1").post_id).toBe(3);
  expect(get("SELECT count(*) n FROM change_journal WHERE action='import'").n).toBe(6);
  expect(get("SELECT count(*) n FROM publication_events").n).toBe(0);
  expect((await target.request("/api/posts/1")).status).toBe(404);
});
test("restore tickets are scoped to the manager and exact preview, reject changed rows and skip concurrent conflicts", async () => {
  const viewer = await source.createUser("viewer");
  expect((await exportRows("post", viewer.cookie)).status).toBe(403);
  expect((await exportRows("users")).status).toBe(400);
  const item = (await exportRows("post")).data.data.records[1];
  const other = await target.createSuperadmin("newmanager");
  const user = await target.createUser();
  expect((await command("preview", { records: [item] }, user.cookie)).status).toBe(403);
  const [{ ticket }] = await review([item]);
  expect((await command("restore", { item })).status).toBe(409);
  expect((await command("restore", { item, ticket }, other.cookie)).status).toBe(409);
  expect(
    (await command("restore", { item: { ...item, record: { ...item.record, content: "different" } }, ticket }))
      .status,
  ).toBe(409);
  expect(
    (
      await review([
        { ...item, record: { ...item.record, uid: 1 } },
        { ...item, record: { ...item.record, permission_type: "bad" } },
      ])
    ).map(r => r.status),
  ).toEqual(["invalid", "invalid"]);
  await target.createPost({ slug: "public", title: "Existing" });
  expect((await command("restore", { item, ticket })).data.data.status).toBe("occupied");
  expect(get("SELECT title FROM posts").title).toBe("Existing");
  expect(get("SELECT count(*) n FROM posts").n).toBe(1);
});
test("a restored alias cannot shadow a current address or historical article link", async () => {
  const item = (await exportRows("post")).data.data.records[1];
  await target.createPost({ slug: "other" });
  target.d1.sqlite.exec("UPDATE posts SET alias='/posts/public/'");
  expect((await review([item]))[0].status).toBe("occupied");
  target.d1.sqlite.exec("UPDATE posts SET alias=null");
  expect((await review([item]))[0].status).toBe("occupied");
  const copy = { ...item, record: { ...item.record, slug: "backup", alias: "/posts/other/" } };
  expect((await review([copy]))[0].status).toBe("occupied");
});
test("media conflicts are skipped at preview, during restore and inside the write transaction", async () => {
  const album = (await exportRows("album")).data.data.records[0];
  await target.createPost({ image: "/api/blob/first.png.webp" });
  const [{ ticket }] = await review([album]);
  expect(ticket).toBeTruthy();
  await target.createPost({ image: "/api/blob/first.png?expires=1" });
  expect((await review([album]))[0]).toMatchObject({ status: "review" });
  expect((await command("restore", { item: album, ticket })).data.data.status).toBe("review");
  const { restoreRecord, archiveCheck } = await import("../../server/src/core/archive");
  const guard = await archiveCheck(target.env, "https://example.com/");
  expect(await restoreRecord(target.env.DB, 1, album, "", guard(album))).toBe("changed");
  for (const table of ["albums", "album_photos", "discussion_threads", "change_journal"])
    expect(get("SELECT count(*) n FROM " + table).n).toBe(0);
  target.d1.sqlite.exec("UPDATE posts SET draft=1");
  expect((await command("restore", { item: album, ticket })).data.data.status).toBe("restored");
  expect(get("SELECT count(*) n FROM album_photos").n).toBe(2);
});
test("dates are optional in early files but validated when present", async () => {
  const item = (await exportRows("moment")).data.data.records[0];
  expect((await review([{ ...item, record: { ...item.record, updated_at: "bad" } }]))[0].status).toBe("invalid");
  for (const field of ["published_at", "updated_at", "created_at"]) delete item.record[field];
  const [{ ticket }] = await review([item]);
  expect((await command("restore", { item, ticket })).data.data.status).toBe("restored");
  expect(get("SELECT created_at FROM moments").created_at).toBeGreaterThan(0);
});
test("export paginates by source id, excludes trashed rows and preserves atomic album imports", async () => {
  for (let i = 0; i < 7; i++) await source.createPost();
  await source.request("/api/posts/3", { method: "DELETE", headers: { Cookie: author } });
  const first = (await exportRows("post")).data.data;
  const rest = (await exportRows("post", author, first.after)).data.data;
  expect(first.records.length).toBe(6);
  expect(rest.after).toBeNull();
  expect([...first.records, ...rest.records].map(i => i.id)).toEqual([1, 4, 5, 6, 7, 8, 9, 10]);
  const album = (await exportRows("album")).data.data.records[0];
  const [{ ticket }] = await review([album]);
  target.d1.sqlite.exec(
    "CREATE TRIGGER fail_test BEFORE INSERT ON album_photos BEGIN SELECT raise(abort,'failure');END",
  );
  expect((await command("restore", { item: album, ticket })).status).toBe(409);
  for (const table of ["albums", "album_photos", "discussion_threads", "change_journal"])
    expect(get("SELECT count(*) n FROM " + table).n).toBe(0);
});

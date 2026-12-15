import { afterEach, beforeEach, expect, test } from "bun:test";
import { TestEnvironment } from "../helpers/test-env";

let env: TestEnvironment;
let cookie: string;
beforeEach(async () => {
  env = new TestEnvironment();
  cookie = (await env.createSuperadmin()).cookie;
});
afterEach(() => env.close());

const kinds = ["post", "moment", "album"] as const;
type Kind = typeof kinds[number];

function publish(kind: Kind, slug: string, fields: Record<string, unknown> = {}) {
  const record = kind === "album"
    ? { slug, title: slug, photos: [`https://images.example.com/${slug}-1.jpg`, `https://images.example.com/${slug}-2.jpg`] }
    : kind === "post" ? { slug, title: slug, content: slug } : { content: slug };
  return env.requestJson(`/api/${kind}s`, {
    method: "POST",
    headers: { Cookie: cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ ...record, ...fields }),
  });
}

for (const kind of ["post", "album"] as const) {
  test(`${kind} rejects malformed access changes and preserves an omitted password and an explicit zero cost`, async () => {
    const create = await publish(kind, "protected", {
      permissionType: "points_required", requiredPoints: 0, password: "kept", passwordHint: "Old",
    });
    expect(create.data.success).toBe(true);
    const url = `/api/${kind}s/${create.data.data.id}`;
    const edit = (fields: object) => env.requestJson(url, {
      method: "PUT", headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify(fields),
    });
    for (const fields of [
      { requiredPoints: -1 }, { requiredPoints: 1.5 }, { requiredPoints: "12oops" }, { requiredPoints: "" },
      { requiredPoints: Number.MAX_SAFE_INTEGER + 1 }, { permissionType: "other" }, { password: 123 },
      { password: "a".repeat(129) },
    ]) {
      expect((await publish(kind, "invalid", fields)).status).toBe(400);
      expect((await edit(fields)).status).toBe(400);
    }
    const update = await edit({ title: "New title", permissionType: "points_required", requiredPoints: 0, encrypted: 1 });
    expect(update.status).toBe(200);
    const detail = (await env.requestJson(url)).data.data;
    expect(detail).toMatchObject({ title: "New title", requiresPassword: true, requiredPoints: 0,
      permissionType: "points_required", isUnlocked: false, passwordHint: "Old" });
    const verify = await env.requestJson(url + "/password/verify", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: "kept" }),
    });
    expect(verify.data.success).toBe(true);
    expect(verify.data.isUnlocked).toBe(false);
    expect((await edit({ permissionType: "public", password: "", encrypted: 0 })).status).toBe(200);
    const opened = (await env.requestJson(url)).data.data;
    expect(opened.requiresPassword).toBe(false);
    expect(opened.passwordHint).toBeUndefined();
    expect(opened.isUnlocked).toBe(true);
  });
}

test("post metadata and detail agree before and after password rotation without exposing the full post", async () => {
  const create = await publish("post", "returning", {
    permissionType: "points_required", requiredPoints: 10, password: "old",
    content: "Protected full text", hideHomeContent: 1,
  });
  const id = create.data.data.id;
  const url = "/api/posts/" + id;
  const account = await env.createUser("post-reader", "sample-password", 100);
  const headers = { Cookie: account.cookie, "Content-Type": "application/json" };
  const verify = async (password: string, extra = "") => {
    const result = await env.request(url + "/password/verify", {
      method: "POST", headers: { ...headers, Cookie: account.cookie + extra }, body: JSON.stringify({ password }),
    });
    expect(result.status).toBe(200);
    return result.headers.get("set-cookie")!.split(";")[0];
  };
  const fullJar = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [id + 10 + i, "a".repeat(400)]));
  const grant = await verify("old", "; shirine_post_grants=" + encodeURIComponent(JSON.stringify(fullJar)));
  expect(grant.length).toBeLessThan(4096);
  const withGrant = { ...headers, Cookie: account.cookie + "; " + grant };
  const metadata = async (auth: typeof headers) => {
    const response = await env.requestJson("/api/posts?view=metadata", { headers: auth });
    const post = response.data.data.find((item: { id: number }) => item.id === id);
    expect(post.content).toBe("");
    expect(post).not.toHaveProperty("password");
    return post;
  };
  expect(await metadata(withGrant)).toMatchObject({ isPurchased: false, isUnlocked: false, lockReason: "points_required" });
  expect((await env.requestJson(url + "/unlock", { headers: withGrant, method: "POST" })).data.remainingPoints).toBe(90);
  expect(await metadata(withGrant)).toMatchObject({ isPurchased: true, isUnlocked: true, lockReason: "" });
  expect((await env.requestJson(url, { headers: withGrant })).data.data.content).toBe("Protected full text");
  expect(await metadata(headers)).toMatchObject({ isPurchased: true, isUnlocked: false, lockReason: "password_required" });
  expect((await env.requestJson(url, {
    method: "PUT", headers: { ...headers, Cookie: cookie }, body: JSON.stringify({ password: "new" }),
  })).status).toBe(200);
  expect(await metadata(withGrant)).toMatchObject({ isPurchased: true, isUnlocked: false, lockReason: "password_required" });
  const newGrant = { ...headers, Cookie: account.cookie + "; " + await verify("new") };
  expect(await metadata(newGrant)).toMatchObject({ isPurchased: true, isUnlocked: true });
  expect((await env.requestJson(url, { headers: newGrant })).data.data.userPoints).toBe(90);
});

const tables = ["posts", "moments", "albums", "album_photos", "discussion_threads"] as const;
async function counts() {
  const result: number[] = [];
  for (const table of tables) {
    const row = await env.d1.prepare(`SELECT count(*) AS total FROM ${table}`).first<{ total: number }>();
    result.push(row!.total);
  }
  return result;
}

for (const kind of kinds) {
  test(`${kind} publishing enforces the selected comment policy from the first request`, async () => {
    const expected = new Map<number, string>();
    for (const commentPolicy of [undefined, "login_required", "off", "public"] as const) {
      const slug = `${kind}-${commentPolicy ?? "default"}`;
      const created = await publish(kind, slug, { commentPolicy });
      expect(created.data.success).toBe(true);
      const id = created.data.data.id;
      expect(id).toBeGreaterThan(0);
      expect(expected.has(id)).toBe(false);
      expected.set(id, commentPolicy ?? "public");

      const target = `${kind}:${id}`;
      if (commentPolicy !== undefined) {
        const thread = await env.d1.prepare("SELECT * FROM discussion_threads WHERE key=?").bind(target).first();
        expect(thread).toEqual({
          key: target,
          policy: commentPolicy,
          post_id: kind === "post" ? id : null,
          moment_id: kind === "moment" ? id : null,
          album_id: kind === "album" ? id : null,
        });
      }
      if (kind === "album") {
        const photos = await env.d1.prepare("SELECT url FROM album_photos WHERE album_id=? ORDER BY sort_order")
          .bind(id).all<{ url: string }>();
        expect(photos.results.map(row => row.url)).toEqual([
          `https://images.example.com/${slug}-1.jpg`,
          `https://images.example.com/${slug}-2.jpg`,
        ]);
      }
      const reply = await env.requestJson(`/api/discussions/${target}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "读者", content: "发布后立即评论", images: [] }),
      });
      expect(reply.status).toBe(commentPolicy === "off" ? 403 : commentPolicy === "login_required" ? 401 : 201);
    }
    for (const [id, policy] of expected) {
      const response = await env.requestJson(`/api/discussions/${kind}:${id}`);
      expect(response.data.policy).toBe(policy);
      expect(response.data.total).toBe(policy === "public" ? 1 : 0);
    }
  });
}

test("album counts scale beyond D1's per-statement bind limit and exclude drafts", async () => {
  await env.d1.prepare(`WITH RECURSIVE series(i) AS (
    SELECT 1 UNION ALL SELECT i+1 FROM series WHERE i < 110
  ) INSERT INTO albums (title,slug) SELECT 'album-'||i, 'album-'||i FROM series`).run();
  const photos = [{ src: "https://images.example.com/one.webp", tags: ["月光", "海"] }];
  expect((await publish("album", "photo-tags", { photos })).data.success).toBe(true);
  expect((await publish("album", "draft-album", { draft: true })).data.success).toBe(true);
  expect((await publish("album", "locked-album", { permissionType: "login_required" })).data.success).toBe(true);
  const index = await env.requestJson("/api/albums");
  expect(index.data.data).toHaveLength(112);
  expect(index.data.data[0]).toMatchObject({ slug: "locked-album", photoCount: 2, count: 2 });
  expect(index.data.data[1]).toMatchObject({ slug: "photo-tags", photoCount: 1, count: 1 });
  expect(index.data.data[2].photoCount).toBe(0);
  expect(JSON.stringify(index.data)).not.toContain("draft-album");
  const locked = await env.requestJson("/api/albums/locked-album");
  expect(locked.data.data).toMatchObject({ photoCount: 2, photos: [] });
  const detail = await env.requestJson("/api/albums/photo-tags");
  expect(detail.data.data.photoCount).toBe(1);
  expect(detail.data.data.photos[0].tags).toEqual(photos[0].tags);
});

test("moment statistics only count published entries and never include their contents", async () => {
  expect((await publish("moment", "Public message")).data.success).toBe(true);
  expect((await publish("moment", "Private draft", { draft: true })).data.success).toBe(true);
  for (const options of [{}, { headers: { Cookie: cookie } }]) {
    const result = await env.requestJson("/api/moments?view=count", options);
    expect(result.data).toEqual({ success: true, total: 1 });
  }
});

test("invalid comment policies reject the entire publication for all content types", async () => {
  for (const kind of kinds) {
    for (const commentPolicy of ["private", false, null]) {
      const invalid = await publish(kind, `invalid-${kind}`, { commentPolicy });
      expect(invalid.status).toBe(400);
      expect(invalid.data.success).toBe(false);
    }
  }
  expect(await counts()).toEqual([0, 0, 0, 0, 0]);
});

test("failure to create the initial discussion rolls back content and photos while retaining previous records", async () => {
  for (const kind of kinds) {
    expect((await publish(kind, `original-${kind}`, { commentPolicy: "public" })).data.success).toBe(true);
  }
  const before = await counts();
  await env.d1.exec(`CREATE TRIGGER fail_policy BEFORE INSERT ON discussion_threads
    BEGIN SELECT RAISE(ABORT, 'policy unavailable'); END;`);
  for (const kind of kinds) {
    const result = await publish(kind, `retry-${kind}`, { commentPolicy: "login_required" });
    expect(result.status).toBe(500);
    expect(result.data.success).toBe(false);
    expect(await counts()).toEqual(before);
  }
  await env.d1.exec("DROP TRIGGER fail_policy");
  for (const kind of kinds) {
    const result = await publish(kind, `retry-${kind}`, { commentPolicy: "login_required" });
    expect(result.data.success).toBe(true);
  }
  expect(await counts()).toEqual([2, 2, 2, 4, 6]);
});

test("metadata gives useful public previews and counts without returning article bodies or leaking protected text", async () => {
  const body = "公开预览\n\t" + "A".repeat(2000) + " end-of-article";
  const fixtures = [
    { slug: "visible", content: body },
    { slug: "members", content: "开头\n::: login\nPRIVATE_FRAGMENT\n:::\n结尾" },
    { slug: "secret", content: "PASSWORD_CONTENT", permissionType: "password", password: "private-pass" },
    { slug: "premium", content: "PREMIUM_CONTENT", permissionType: "points_required", requiredPoints: 5 },
    { slug: "login", content: "LOGIN_CONTENT", permissionType: "login_required" },
  ];
  for (const fixture of fixtures) {
    expect((await publish("post", fixture.slug, fixture)).data.success).toBe(true);
  }
  const response = await env.requestJson("/api/posts?view=metadata");
  expect(response.status).toBe(200);
  expect(response.data.data).toHaveLength(fixtures.length);
  const rows = Object.fromEntries(response.data.data.map((row: { slug: string }) => [row.slug, row]));
  for (const { slug } of fixtures) {
    expect(rows[slug].content ?? "").toBe("");
    expect(typeof rows[slug].words).toBe("number");
  }
  expect(rows.visible.words).toBe(body.replace(/\s/g, "").length);
  expect(rows.visible.excerpt).toContain("公开预览");
  expect(rows.members.hasMemberContent).toBe(true);
  for (const slug of ["secret", "premium", "login"]) {
    expect(rows[slug].isUnlocked).toBe(false);
    expect(rows[slug].excerpt || "").toBe("");
  }
  const payload = JSON.stringify(response.data);
  for (const hidden of ["end-of-article", "PRIVATE_FRAGMENT", "PASSWORD_CONTENT", "PREMIUM_CONTENT", "LOGIN_CONTENT", "private-pass"]) {
    expect(payload).not.toContain(hidden);
  }
  const detail = await env.requestJson(`/api/posts/${rows.visible.id}`);
  expect(detail.data.data.content).toBe(body);
});

test("same-second publication orders detail links consistently and skips unpublished neighbors", async () => {
  const first = (await publish("post", "first")).data.data;
  const draft = (await publish("post", "draft-post", { draft: true })).data.data;
  const middle = (await publish("post", "middle")).data.data;
  const last = (await publish("post", "last")).data.data;
  await env.d1.prepare("UPDATE posts SET created_at=1700000000").run();
  const links = await env.requestJson("/api/posts/" + middle.id);
  expect(links.data.data.prev.id).toBe(first.id);
  expect(links.data.data.next.id).toBe(last.id);
  const staff = await env.requestJson("/api/posts/" + middle.id, { headers: { Cookie: cookie } });
  expect(staff.data.data.prev.id).toBe(draft.id);
});

test("automatic excerpts remove Markdown media, partial URLs and HTML", async () => {
  const content = "# 今日\n![图片](/api/blob/one.png) [小记](https://example.org) <i>海边</i> ![图](/api/blob/" + "x".repeat(250) + ")";
  expect((await publish("post", "preview", { content })).data.success).toBe(true);
  const result = await env.requestJson("/api/posts?view=metadata");
  expect(result.data.data[0].excerpt).toBe("今日 小记 海边");
});

test("comment policy and legacy article visibility stay consistent after updates", async () => {
  const post = (await publish("post", "policies", { commentPolicy: "login_required" })).data.data;
  const path = "/api/posts/" + post.id;
  const thread = "/api/discussions/post:" + post.id;
  const update = (url: string, data: unknown) => env.requestJson(url, {
    method: "PUT", headers: { Cookie: cookie, "Content-Type": "application/json" }, body: JSON.stringify(data),
  });
  expect((await update(path, { commentEnabled: true })).status).toBe(200);
  expect((await env.requestJson(thread)).data.policy).toBe("login_required");
  expect((await update(thread + "/policy", { policy: "off" })).status).toBe(200);
  expect((await env.requestJson(path)).data.data.commentEnabled).toBe(false);
  expect((await update(path, { commentEnabled: true })).status).toBe(200);
  expect((await env.requestJson(thread)).data.policy).toBe("public");
  expect((await update(path, { commentEnabled: false })).status).toBe(200);
  expect((await env.requestJson(thread)).data.policy).toBe("off");
});

test("hidden summary matches do not affect guest search counts or reveal locked content", async () => {
  const reader = await env.createUser();
  const fields = [
    { slug: "public-post", description: "PUBLICSUMMARY" },
    { slug: "locked-post", description: "LOCKEDSUMMARY", password: "test-pass", hideHomeContent: true },
    { slug: "restricted-post", description: "::: login\nMEMBERSUMMARY\n:::" },
  ];
  for (const fixture of fields) {
    expect((await publish("post", fixture.slug, fixture)).data.success).toBe(true);
  }
  for (const query of ["LOCKEDSUMMARY", "MEMBERSUMMARY"]) {
    for (const view of ["metadata", ""]) {
      const result = await env.requestJson(`/api/posts?search=${query}&view=${view}`);
      expect(result.data.pagination.total).toBe(0);
      expect(result.data.data).toHaveLength(0);
    }
  }
  const guest = await env.requestJson("/api/posts?search=PUBLICSUMMARY&view=metadata");
  expect(guest.data.pagination.total).toBe(1);
  const signedIn = { headers: { Cookie: reader.cookie } };
  const privateSummary = await env.requestJson("/api/posts?search=MEMBERSUMMARY&view=metadata", signedIn);
  expect(privateSummary.data.pagination.total).toBe(1);
  const locked = await env.requestJson("/api/posts?search=LOCKEDSUMMARY&view=metadata", signedIn);
  expect(locked.data.pagination.total).toBe(0);
});

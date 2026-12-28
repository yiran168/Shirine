import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import {
  albumEndpoint, albumsApi, postEndpoint, postsApi, readerHeaders, unlockEndpoint, userApi,
} from "../../client/src/services/api";
import { purchaseContent } from "../../server/src/core/content-purchase";
import { TestEnvironment } from "../helpers/test-env";

let env: TestEnvironment;
beforeEach(() => { env = new TestEnvironment(); });
afterEach(() => env.close());

test("the browser includes the displayed reader on paid, password and check-in actions", async () => {
  const calls: [string, string | null][] = [];
  const fetcher = spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(String(input), "https://shirine.example");
    const headers = new Headers(init?.headers);
    expect(init?.credentials).toBe("include");
    calls.push([url.pathname + url.search, headers.get("X-Shirine-Reader")]);
    return Response.json({ success: true });
  });
  try {
    for (const api of [postsApi, albumsApi]) {
      await api.recheck(5, 42);
      await api.verifyPassword(5, "sample-key", null);
      await api.unlock(5, 3, 42);
    }
    await userApi.checkin(42);
    await userApi.getHistory(42);
    expect(calls).toEqual([
      ["/api/posts/5?by=id", "42"], ["/api/posts/5/password/verify?by=id", "guest"],
      ["/api/posts/5/unlock?by=id&cost=3", "42"],
      ["/api/albums/5?by=id", "42"], ["/api/albums/5/password/verify?by=id", "guest"],
      ["/api/albums/5/unlock?by=id&cost=3", "42"],
      ["/api/user/checkin", "42"], ["/api/user/history", "42"],
    ]);
  } finally {
    fetcher.mockRestore();
  }
});

for (const kind of ["post", "album"] as const) {
  const fixture = (price: number) => {
    const fields = { permissionType: "points_required" as const, requiredPoints: price };
    return kind === "post" ? env.createPost(fields) : env.createAlbum(fields);
  };
  const endpoint = kind === "post" ? postEndpoint : albumEndpoint;
  const buy = (id: number, points: number, cookie: string) => env.requestJson(
    "/api" + unlockEndpoint(endpoint(id, "/unlock"), points),
    { method: "POST", headers: { Cookie: cookie } },
  );
  const balance = (id: number) => env.d1.sqlite.query("SELECT points FROM users WHERE id = ?").get(id);
  const receipts = () => env.d1.sqlite.query(`SELECT points_spent FROM ${kind}_unlocks ORDER BY id`).all();
  const history = () => env.d1.sqlite.query("SELECT type, amount, balance_after FROM point_transactions ORDER BY id").all();

  test(kind + " retries at the exact balance create one receipt, one debit and one ledger entry", async () => {
    const item = await fixture(9);
    const member = await env.createUser("buyer", undefined, 9);
    const results = await Promise.all(Array.from({ length: 4 }, () => buy(item.id, 9, member.cookie)));
    for (const result of results) {
      expect(result.status).toBe(200);
      expect(result.data.isUnlocked).toBe(true);
    }
    expect(results.filter(r => r.data.remainingPoints === 0)).toHaveLength(1);
    expect(balance(member.id)).toEqual({ points: 0 });
    expect(receipts()).toEqual([{ points_spent: 9 }]);
    expect(history()).toEqual([{ type: kind + "_unlock", amount: -9, balance_after: 0 }]);
    const other = await env.createUser("another", undefined, 0);
    expect((await buy(item.id, 9, other.cookie)).status).toBe(400);
    expect(receipts()).toHaveLength(1);
  });

  test(kind + " a replacement session cannot spend points or grant access on the old reader's behalf", async () => {
    const item = await fixture(6);
    const previous = await env.createUser("previous", undefined, 9);
    const active = await env.createUser("current", undefined, 11);
    const protectedFields = { permissionType: "password" as const, password: "sample-key" };
    const locked = kind === "post" ? await env.createPost(protectedFields) : await env.createAlbum(protectedFields);
    const charge = "/api" + unlockEndpoint(endpoint(item.id, "/unlock"), 6);
    const verify = "/api" + endpoint(locked.id, "/password/verify");
    const password = { method: "POST", body: JSON.stringify({ password: "sample-key" }) };
    for (const displayed of [previous.id, null]) {
      const headers = { Cookie: active.cookie, ...readerHeaders(displayed), "Content-Type": "application/json" };
      for (const response of [
        await env.requestJson(charge, { method: "POST", headers }),
        await env.requestJson(verify, { ...password, headers }),
        await env.requestJson("/api" + endpoint(item.id), { headers }),
      ]) {
        expect(response.status).toBe(409);
        expect(response.data).toMatchObject({ success: false, code: "ACCESS_CHANGED" });
        expect(response.data.data).toBeUndefined();
        expect(response.headers.has("Set-Cookie")).toBe(false);
      }
    }
    expect([balance(previous.id), balance(active.id), receipts(), history()]).toEqual([{points:9}, {points:11}, [], []]);
    const guest = await env.requestJson(verify, {
      ...password, headers: { "Content-Type": "application/json", ...readerHeaders(null) },
    });
    expect(guest.status).toBe(200);
    expect(guest.data.isUnlocked).toBe(true);
    expect((await env.requestJson(charge, { method: "POST", headers: readerHeaders(active.id) })).status).toBe(401);
    const valid = await env.requestJson(charge, {
      method: "POST", headers: { Cookie: active.cookie, ...readerHeaders(active.id) },
    });
    expect(valid.status).toBe(200);
    expect([balance(previous.id), balance(active.id), receipts()]).toEqual([{points:9}, {points:5}, [{points_spent:6}]]);
  });

  test(kind + " stale prices need a fresh confirmation, and later changes never invalidate a purchase", async () => {
    const item = await fixture(6);
    const member = await env.createUser("preview", undefined, 9);
    for (const oldPrice of [0, 3, 8, -1, NaN]) {
      const result = await buy(item.id, oldPrice, member.cookie);
      expect(result.status).toBe(409);
      expect(result.data).toMatchObject({ success: false, code: "ACCESS_CHANGED" });
    }
    expect([balance(member.id), receipts(), history()]).toEqual([{points:9}, [], []]);
    expect((await buy(item.id, 6, member.cookie)).status).toBe(200);
    env.d1.sqlite.query(`UPDATE ${kind}s SET required_points=100 WHERE id=?`).run(item.id);
    expect((await buy(item.id, 6, member.cookie)).data.isUnlocked).toBe(true);
    expect(balance(member.id)).toEqual({points:3});
    expect(history()).toHaveLength(1);
  });

  test(kind + " a changed permission asks the reader to reload without spending points", async () => {
    const item = await fixture(4);
    const member = await env.createUser("policy", undefined, 10);
    env.d1.sqlite.query(`UPDATE ${kind}s SET permission_type = 'login_required' WHERE id=?`).run(item.id);
    const quoted = await buy(item.id, 4, member.cookie);
    expect(quoted.status).toBe(409);
    expect(quoted.data.code).toBe("ACCESS_CHANGED");
    const previousClient = await env.requestJson("/api" + endpoint(item.id, "/unlock"),
      { method: "POST", headers: { Cookie: member.cookie } });
    expect(previousClient.status).toBe(400);
    expect([balance(member.id), receipts(), history()]).toEqual([{points:10}, [], []]);
  });

  test(kind + " rechecks the item and session inside the write, and fails closed on a stale read", async () => {
    const item = await fixture(4);
    const member = await env.createUser("change", undefined, 10);
    const viewer = { id: member.id, role: "user" as const, username: "change", sessionVersion: 1 };
    const write = () => purchaseContent(env.env.DB, kind, item, viewer);
    expect((await purchaseContent(env.env.DB, kind, item, { ...viewer, sessionVersion: undefined })).state).toBe("changed");
    for (const update of ["draft=1", "permission_type='public'", "required_points=3",
      "password_version=password_version+1", "encrypted=1", "uid=" + member.id]) {
      env.d1.sqlite.query(`UPDATE ${kind}s SET ${update} WHERE id=?`).run(item.id);
      expect((await write()).state).toBe("changed");
      expect([balance(member.id), receipts(), history()]).toEqual([{points:10}, [], []]);
      env.d1.sqlite.query(`UPDATE ${kind}s SET draft=0,permission_type='points_required',required_points=4,
        password_version=1,encrypted=0,uid=NULL WHERE id=?`).run(item.id);
    }
    for (const update of ["status='banned'", "session_version=2", "role='admin'"]) {
      env.d1.sqlite.query(`UPDATE users SET ${update} WHERE id=?`).run(member.id);
      expect((await write()).state).toBe("changed");
      expect([balance(member.id), receipts(), history()]).toEqual([{points:10}, [], []]);
      env.d1.sqlite.query("UPDATE users SET status='active', session_version=1, role='user' WHERE id=?").run(member.id);
    }
  });

  test(kind + " free receipts remain free after retries and a failed ledger write rolls the whole batch back", async () => {
    const member = await env.createUser("ledger", undefined, 9);
    const free = await fixture(0);
    for (let i = 0; i < 2; i++) expect((await buy(free.id, 0, member.cookie)).data.isUnlocked).toBe(true);
    expect(receipts()).toEqual([{points_spent:0}]);
    expect(history()).toEqual([]);
    const paid = await fixture(9);
    env.d1.sqlite.exec("CREATE TRIGGER stop_ledger BEFORE INSERT ON point_transactions BEGIN SELECT RAISE(ABORT,'test'); END");
    expect((await buy(paid.id, 9, member.cookie)).status).toBe(500);
    expect([balance(member.id), receipts(), history()]).toEqual([{points:9}, [{points_spent:0}], []]);
    env.d1.sqlite.exec("DROP TRIGGER stop_ledger");
    expect((await buy(paid.id, 9, member.cookie)).data.isUnlocked).toBe(true);
    expect(balance(member.id)).toEqual({points:0});
    expect(history()).toHaveLength(1);
  });
}

test("post and album purchases cannot both spend the same balance", async () => {
  const buyer = await env.createUser("shared-balance", undefined, 10);
  const fields = { permissionType: "points_required" as const, requiredPoints: 7 };
  const post = await env.createPost(fields);
  const album = await env.createAlbum(fields);
  const targets = [postEndpoint(post.id, "/unlock"), albumEndpoint(album.id, "/unlock")];
  const buy = (path: string) => env.requestJson("/api" + unlockEndpoint(path, 7), {
    method: "POST", headers: { Cookie: buyer.cookie },
  });
  const results = await Promise.all(targets.map(buy));
  expect(results.map(result => result.status).sort()).toEqual([200, 400]);
  const winner = results.findIndex(result => result.status === 200);
  expect(results[1-winner].data).toMatchObject({ success: false, requiredPoints: 7, userPoints: 3 });
  expect((await buy(targets[winner])).data.isUnlocked).toBe(true);
  expect((await buy(targets[1-winner])).status).toBe(400);
  expect(env.d1.sqlite.query("SELECT points FROM users WHERE id=?").get(buyer.id)).toEqual({ points: 3 });
  const type = winner === 0 ? "post" : "album";
  expect(env.d1.sqlite.query("SELECT type, amount, balance_after FROM point_transactions").all())
    .toEqual([{ type: type + "_unlock", amount: -7, balance_after: 3 }]);
  expect(env.d1.sqlite.query(`SELECT 'post' AS type, points_spent FROM post_unlocks
    UNION ALL SELECT 'album', points_spent FROM album_unlocks`).all()).toEqual([{ type, points_spent: 7 }]);
});

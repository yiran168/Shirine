import { afterEach, beforeEach, expect, test } from "bun:test";
import { albumEndpoint, postEndpoint, unlockEndpoint } from "../../client/src/services/api";
import { purchaseContent } from "../../server/src/core/content-purchase";
import { TestEnvironment } from "../helpers/test-env";

let env: TestEnvironment;
beforeEach(() => { env = new TestEnvironment(); });
afterEach(() => env.close());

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

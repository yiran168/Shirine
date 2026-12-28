import { expect, test } from "bun:test";
import { accessModes } from "../../shared/content-access";
import { contentDecision, openAccessSql, publishedPublicSql, requirements, type AccessItem } from "../../server/src/core/content-policy";
import { TestEnvironment } from "../helpers/test-env";
import { articleForMaintenance } from "../../server/src/core/content-health";
import { backfillPublicText, indexPublicText } from "../../server/src/core/post-search";
import { writingLabels } from "../../server/src/core/workbench-labels";

const audiences = [
  { actor: "guest", viewer: undefined },
  { actor: "reader", viewer: { id: 1, role: "user" } },
  { actor: "author", viewer: { id: 2, role: "user" } },
  { actor: "staff", viewer: { id: 3, role: "admin" } },
  { actor: "staff", viewer: { id: 4, role: "superadmin" } },
];
test("an unknown legacy visibility value cannot become public", () => {
  const row: AccessItem = { id: 8, uid: 2, draft: 0, encrypted: 0,
    permissionType: "deprecated" as AccessItem["permissionType"], password: "", passwordVersion: 1 };
  for (const { actor, viewer } of audiences) {
    for (const kind of ["post", "album"] as const) {
      const decision = contentDecision(kind, requirements(row, viewer), { verified: true, purchased: true });
      expect(decision.allGatesSatisfied).toBe(actor === "staff");
    }
  }
});

const flags = [false, true];
const passwords = [
  { password: null, encrypted: 0 },
  { password: "test", encrypted: 0 },
  { password: "", encrypted: 1 },
  { password: "test", encrypted: 1 },
];

test("SQL publication checks and anonymous readers agree on drafts and legacy password fields", () => {
  const env = new TestEnvironment();
  try {
    const evaluate = env.d1.sqlite.query(`WITH inputs(permission_type,draft,encrypted,password) AS (VALUES(?,?,?,?))
      SELECT (${openAccessSql("p.")}) open, (${publishedPublicSql("p.")}) visible FROM inputs p`);
    for (const permissionType of [...accessModes, "obsolete"] as AccessItem["permissionType"][]) {
      for (const draft of [0, 1]) for (const saved of [...passwords, { encrypted: 2, password: "" }]) {
        const row = { id: 1, uid: null, passwordVersion: 1, permissionType, draft, ...saved };
        const guest = (draft: number) => contentDecision("post", requirements({ ...row, draft }, undefined),
          { purchased: false, verified: false }).allGatesSatisfied;
        expect(evaluate.get(permissionType, draft, saved.encrypted, saved.password))
          .toEqual({ open: Number(guest(0)), visible: Number(guest(draft)) });
      }
    }
  } finally { env.close(); }
});

test("search backfill, direct indexing, AI labels and maintenance all skip password-only posts", async () => {
  const env = new TestEnvironment();
  try {
    const db = env.env.DB;
    const open = await env.createPost({ category: "Open", tags: '["published"]' });
    const gated = await env.createPost({ category: "Private", tags: '["hidden"]', encrypted: 0, password: "legacy" });
    await env.createPost({ category: "Unfinished", draft: 1 });
    await indexPublicText(db, gated.id, gated.content).run();
    await backfillPublicText(db);
    expect(env.d1.sqlite.query("SELECT post_id FROM post_public_text").all()).toEqual([{ post_id: open.id }]);
    expect(await writingLabels(db, "article")).toEqual({ categories: ["Open"], tags: ["published"] });
    expect((await articleForMaintenance(env.env, open.id, 1))?.allowed).toBe(1);
    expect((await articleForMaintenance(env.env, gated.id, 1))?.allowed).toBe(0);
  } finally { env.close(); }
});

for (const permissionType of accessModes) {
  test("post and album access agree for every viewer, draft, password and purchase combination in " + permissionType, () => {
    for (const {actor, viewer} of audiences) for (const draft of [0, 1]) for (const saved of passwords) {
      const item: AccessItem = { id: 7, uid: 2, permissionType, draft, passwordVersion: 1, ...saved };
      const rules = requirements(item, viewer);
      const privileged = actor === "author" || actor === "staff";
      const password = permissionType === "password" || !!saved.password || !!saved.encrypted;
      const canPublish = !draft || actor === "staff";
      for (const verified of flags) for (const purchased of flags) {
        const article = contentDecision("post", rules, {verified, purchased});
        const album = contentDecision("album", rules, {verified, purchased});
        const receipt = permissionType === "points_required" && actor === "reader" && purchased;
        const canRead = canPublish && (privileged || (
          (!password || verified) &&
          (permissionType !== "login_required" || actor !== "guest") &&
          (permissionType !== "points_required" || receipt)
        ));
        const expected = { allGatesSatisfied: canRead, hasPassword: password, isPurchased: receipt };
        expect(article).toMatchObject(expected);
        expect(album).toMatchObject(expected);
        expect(album.lockReason === "").toBe(canRead);
        expect(article.lockReason === "").toBe(canRead);
        if (canPublish && !privileged && password && !verified) {
          expect([article.lockReason,album.lockReason]).toEqual(["password_required","password_required"]);
        }
        if (canPublish && actor === "guest" && permissionType === "points_required" && (!password || verified)) {
          expect([article.lockReason,album.lockReason]).toEqual(["points_required","login_required"]);
        }
      }
    }
  });
}

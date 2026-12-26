import { expect, test } from "bun:test";
import { accessModes } from "../../shared/content-access";
import { contentDecision, requirements, type AccessItem } from "../../server/src/core/content-policy";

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

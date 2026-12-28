import { expect, test } from "bun:test";
import type { MomentDocument, PostDocument } from "../../shared/writing";
import { saveWriting } from "../../client/src/utils/writing-save";
import { emptyMoment, momentFormFrom } from "../../client/src/utils/moment-form";
import { postFormFrom } from "../../client/src/utils/post-review";

const base = {
  id: 8, content: "Text", category: "", tags: ["A"], pinned: false, draft: false, editToken: "r".repeat(43),
};
const post: PostDocument = {
  ...base, kind: "post", title: "Title", slug: "folder/old", image: "", description: "", coverFocus: "",
  permissionType: "password", requiredPoints: 0, requiresPassword: true, passwordHint: "hint", hideHomeContent: true,
};
const moment: MomentDocument = {
  ...base, kind: "moment", content: "Hello\n::: login\nMembers only\n:::", images: [], videos: [], location: "", mood: "",
};

function harness(overrides: Partial<Parameters<typeof saveWriting>[2]> = {}) {
  const checks: object[] = [], writes: { tab: string; id: number; body: object }[] = [];
  const actions: Parameters<typeof saveWriting>[2] = {
    current: () => true, confirmPrivacy: () => true,
    check: async input => { checks.push(input); return true; },
    save: async (tab, id, body) => {
      writes.push({ tab, id, body: JSON.parse(JSON.stringify(body)) });
      return { success: true, data: { id: id || 12, slug: tab === "posts" ? post.slug : undefined } };
    },
    ...overrides,
  };
  return { actions, checks, writes };
}

test("edits preserve the password unless replaced or explicitly removed and keep private fields out of preflight", async () => {
  const h = harness();
  const form = postFormFrom(post);
  const save = () => saveWriting({ kind: "post", form, live: post }, "public", h.actions);
  expect(await save()).toEqual({ status: "saved", draft: false, receipt: { id: 8, slug: post.slug } });
  expect(h.writes[0]).toMatchObject({ tab: "posts", id: 8, body: {
    category: "", slug: post.slug, editToken: post.editToken, encrypted: 1, hideHomeContent: 1,
  } });
  expect(h.writes[0].body).not.toHaveProperty("password");
  form.password = "  replacement  ";
  await save();
  expect(h.writes[1].body).toHaveProperty("password", "replacement");
  form.permissionType = "public";
  await save();
  expect(h.writes[2].body).toMatchObject({ password: "", encrypted: 0, passwordHint: "" });
  for (const { body } of h.writes) expect(body).not.toHaveProperty("commentPolicy");
  for (const check of h.checks) {
    for (const key of ["password", "passwordHint", "editToken", "commentPolicy"]) expect(check).not.toHaveProperty(key);
    expect(JSON.stringify(check)).not.toContain("replacement");
  }
});

test("only new content sets initial comment policy, including draft saves that skip publication checks", async () => {
  const h = harness();
  const form = postFormFrom({ id: 0, title: "Test", content: "Text", draft: true, tags: "A, A，B" });
  const result = await saveWriting({ kind: "post", live: null, form }, "login", h.actions);
  expect(result).toMatchObject({ status: "saved", draft: true, receipt: { id: 12 } });
  expect(h.writes[0].body).toMatchObject({ draft: 1, commentPolicy: "login", tags: ["A", "B"] });
  expect(h.writes[0].body).not.toHaveProperty("editToken");
  expect(h.checks).toEqual([]);
  const compose = { ...emptyMoment(), content: "  Note  ", tags: "X, Y, X" };
  compose.media.push(
    { kind: "photo", src: "/one.jpg", alt: " first " },
    { kind: "video", url: "https://youtu.be/5gIf0_xpFPI", title: "Clip", cover: "/poster.jpg" },
    { kind: "photo", src: "/two.jpg", alt: "" },
  );
  await saveWriting({ kind: "moment", live: null, form: compose }, "closed", h.actions);
  expect(h.writes[1]).toMatchObject({ tab: "moments", id: 0, body: {
    content: "Note", tags: ["X", "Y"], commentPolicy: "closed", videos: [{ after: 1, cover: "/poster.jpg" }],
    images: [{ src: "/one.jpg", alt: "first" }, { src: "/two.jpg", alt: "" }],
  } });
  expect(h.checks).toEqual([{ id: 0, kind: "moment", content: "Note", media: ["/one.jpg", "/two.jpg", "/poster.jpg"] }]);
});

test("detached forms, a missing revision and invalid input never reach preflight or storage", async () => {
  const h = harness();
  const form = postFormFrom(post);
  const run = (live: PostDocument | null) => saveWriting({ kind: "post", form, live }, "public", h.actions);
  for (const live of [null, { ...post, id: 9 }, { ...post, editToken: "" }])
    expect(await run(live)).toEqual({ status: "invalid", issue: "revision" });
  form.title = " ";
  expect(await run(post)).toHaveProperty("issue", "enterTitle");
  form.title = post.title;
  expect(await run({ ...post, requiresPassword: false })).toHaveProperty("issue", "missingPassword");
  form.permissionType = "points_required";
  form.requiredPoints = -1;
  expect(await run(post)).toHaveProperty("issue", "invalidPoints");
  const compose = emptyMoment();
  const submit = () => saveWriting({ kind: "moment", form: compose, live: null }, "public", h.actions);
  expect(await submit()).toHaveProperty("issue", "enterMoment");
  compose.content = "Note";
  compose.imageUrl = "/not-added.jpg";
  expect(await submit()).toHaveProperty("issue", "pendingImage");
  compose.imageUrl = "";
  compose.media.push({ kind: "video", url: "invalid", title: "", cover: "" });
  expect(await submit()).toHaveProperty("issue", "badVideo");
  expect(h.checks).toEqual([]);
  expect(h.writes).toEqual([]);
});

test("privacy refusal, cancelled checks or an account change while checking never write the moment", async () => {
  const entry = { kind: "moment" as const, live: moment, form: { ...momentFormFrom(moment), content: "Hello\nMembers only" } };
  let current = true;
  for (const h of [
    harness({ confirmPrivacy: () => false }), harness({ check: async () => false }),
    harness({ current: () => current, check: async () => { current = false; return true; } }),
    harness({ current: () => false }),
  ]) {
    expect(await saveWriting(entry, "public", h.actions)).toEqual({ status: "cancelled" });
    expect(h.checks).toEqual([]);
    expect(h.writes).toEqual([]);
  }
  const h = harness({ save: async () => ({ success: false, httpStatus: 409, code: "ACCESS_CHANGED" }) });
  expect(await saveWriting(entry, "public", h.actions)).toMatchObject({ status: "failed", accessChanged: true });
});

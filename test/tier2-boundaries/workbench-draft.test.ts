import { expect, test } from "bun:test";
import { editableRules, keepRuleEdits, reviewDraft, sameWorkAuthorization, writingDraft } from "../../client/src/utils/workbench-draft";
import { initialPolicy, modePolicy, type WorkStats } from "../../shared/workbench";

const current: WorkStats = {
  policy: { ...initialPolicy, enabled: true, version: 3 }, origin: "https://model.example", model: "example",
  configured: true, matched: true, used: 1, completed: 1, pending: 0, restored: 0, failed: 0,
};

test("activity refresh keeps the current authorization while a service or version change requires a new decision", () => {
  expect(sameWorkAuthorization(current, { ...current, used: 12, pending: 3 })).toBe(true);
  for (const changes of [{ model: "changed" }, { origin: "https://other.example" }, { configured: false },
    { matched: false }, { policy: { ...current.policy, version: 4 } }, { policy: { ...current.policy, enabled: false } }]) {
    expect(sameWorkAuthorization(current, { ...current, ...changes })).toBe(false);
  }
});

test("changing permissions never upgrades existing prompts to direct actions", () => {
  const a = { ...writingDraft(), text: "post", publish: true };
  const m = { ...writingDraft(), text: "moment" };
  const blank = writingDraft();
  for (const draft of [a, m, blank]) reviewDraft(draft);
  expect(a).toEqual({ text: "post", publish: true, previewOnly: true });
  expect(m).toEqual({ text: "moment", publish: false, previewOnly: true });
  expect(blank).toEqual(writingDraft());
  a.publish = false;
  expect(m.text).toBe("moment");
  const pending = { ...writingDraft(), publish: true };
  reviewDraft(pending);
  expect(pending.previewOnly).toBe(true);
});

test("keeping an edited limit preserves the other window's latest mode, threshold and version", () => {
  const base = editableRules(current.policy);
  const remote = { ...base, version: 4, threshold: 90, enabled: false, ...modePolicy("review") };
  const merged = keepRuleEdits(base, { ...base, dailyLimit: 72 }, remote);
  expect(merged).toEqual({ ...remote, enabled: true, dailyLimit: 72 });
  expect(remote.enabled).toBe(false);
  expect(base.version).toBe(3);
});

test("review and confirm modes cannot inherit incompatible automatic actions", () => {
  const base = { ...current.policy, ...modePolicy("full") };
  for (const mode of ["confirm", "review"] as const) {
    const remote = { ...base, ...modePolicy(mode), version: 5 };
    const local = { ...base, members: false };
    expect(keepRuleEdits(base, local, remote)).toEqual({ ...local, version: 5 });
    expect(keepRuleEdits(base, { ...base, threshold: 92 }, remote)).toEqual({ ...remote, threshold: 92 });
    expect(keepRuleEdits(base, { ...base, ...modePolicy(mode) }, { ...base, dailyLimit: 8 })).toEqual({
      ...base, ...modePolicy(mode), dailyLimit: 8,
    });
  }
  const merged = keepRuleEdits(base, { ...base, articles: false }, { ...base, members: false });
  expect(merged).toEqual({ ...base, articles: false, members: false });
});

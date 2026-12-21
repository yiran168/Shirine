import type { WorkPolicy, WorkStats } from "../../../shared/workbench";

// Changes in usage and the activity feed do not invalidate a draft. A new
// service, authorization or rule version always requires another review.
export function sameWorkAuthorization(before: WorkStats, after: WorkStats) {
  return before.policy.version === after.policy.version &&
    before.policy.enabled === after.policy.enabled &&
    before.matched === after.matched && before.configured === after.configured &&
    before.origin === after.origin && before.model === after.model;
}

export function editableRules(policy: WorkPolicy): WorkPolicy {
  return { ...policy, enabled: true };
}

const scopes = ["comments", "articles", "members"] as const;

export function keepRuleEdits(base: WorkPolicy, local: WorkPolicy, saved: WorkPolicy): WorkPolicy {
  const result = editableRules(saved);
  if (local.dailyLimit !== base.dailyLimit) result.dailyLimit = local.dailyLimit;
  if (local.threshold !== base.threshold) result.threshold = local.threshold;
  // Grant flags are only meaningful within their mode. Never combine one
  // mode with a different mode's automatic actions.
  if (local.mode !== base.mode ||
      (saved.mode !== base.mode && scopes.some(key => local[key] !== base[key]))) {
    result.mode = local.mode;
    for (const key of scopes) result[key] = local[key];
  } else {
    for (const key of scopes) if (local[key] !== base[key]) result[key] = local[key];
  }
  return result;
}

export function writingDraft() {
  return { text: "", publish: false, previewOnly: false };
}

export function reviewDraft(draft: ReturnType<typeof writingDraft>) {
  if (draft.text.trim() || draft.publish) draft.previewOnly = true;
}

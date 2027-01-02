// Store only numeric counters. Missing billing data must remain unknown.
export type UsageReporter = (payload: unknown) => Promise<void>;
export function readUsage(value: unknown) {
  if (!value || typeof value !== "object") return;
  const usage = value as Record<string, unknown>;
  const n = (v: unknown) =>
    typeof v === "number" && Number.isSafeInteger(v) && v >= 0 && v < 1e10 ? v : null;
  const input = n(usage.prompt_tokens ?? usage.input_tokens),
    output = n(usage.completion_tokens ?? usage.output_tokens);
  const total = n(usage.total_tokens) ?? (input !== null && output !== null ? input + output : null);
  const usd = usage.cost_usd ?? (usage.currency === "USD" ? usage.cost : null);
  const micros =
    typeof usd === "number" && Number.isFinite(usd) && usd >= 0 && usd < 100000
      ? Math.round(usd * 1e6)
      : null;
  if (total === null && micros === null && input === null && output === null) return;
  return { input, output, total, micros };
}
export function usageReporter(db: D1Database, id: number): UsageReporter {
  return async (value) => {
    const r = readUsage(value);
    if (!r) return;
    await db
      .prepare(
        "INSERT OR REPLACE INTO studio_usage(spend_id,input_tokens,output_tokens,total_tokens,usd_micros) VALUES(?,?,?,?,?)",
      )
      .bind(id, r.input, r.output, r.total, r.micros)
      .run()
      .catch(() => {});
  };
}

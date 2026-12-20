import type { Context } from "hono";

/** Keep network delivery off the request path on Workers. In-process consumers
 * without an execution context (including the local test harness) await it. */
export async function inBackground(c: Context, task: Promise<void>) {
  const guarded = task.catch(() => { console.warn("[Shirine] Background delivery unavailable"); });
  try {
    c.executionCtx.waitUntil(guarded);
  } catch {
    await guarded;
  }
}

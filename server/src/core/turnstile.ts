import { readBoundedJson } from "./response-json";
import type { Context } from "hono";
import { getDb, schema } from "../db";
import { eq } from "drizzle-orm";

// Old installations gated comments and sign-in with the same switch. Keep
// that behavior until an administrator changes one of the two settings.
export function commentTurnstileEnabled(config: { enabled?: unknown; commentsEnabled?: unknown }): boolean {
  return typeof config.commentsEnabled === "boolean" ? config.commentsEnabled : Boolean(config.enabled);
}

export function recoveryTurnstileEnabled(config: { enabled?: unknown; recoveryEnabled?: unknown }): boolean {
  return typeof config.recoveryEnabled === "boolean" ? config.recoveryEnabled : Boolean(config.enabled);
}

export async function verifyTurnstile(
  c: Context<any>,
  token?: string,
  scope: "account" | "comment" | "recovery" = "account",
): Promise<{ success: boolean; message?: string }> {
  try {
    const db = getDb(c.env.DB);
    // Fetch system configs
    const configRow = await db.query.systemConfigs.findFirst({
      where: eq(schema.systemConfigs.key, "turnstile"),
    });

    if (!configRow) {
      // Turnstile not configured, bypass
      return { success: true };
    }

    const config = JSON.parse(configRow.value);
    const enabled = scope === "comment" ? commentTurnstileEnabled(config) : scope === "recovery" ? recoveryTurnstileEnabled(config) : config.enabled;
    if (!enabled) {
      // Turnstile disabled by admin, bypass
      return { success: true };
    }

    if (typeof token !== "string" || !token.trim() || token.length > 2048) {
      return { success: false, message: "Turnstile verification token is required" };
    }

    // V10-P0-01: CF_TURNSTILE_SECRET is the authoritative secret source
    let secretKey = c.env.CF_TURNSTILE_SECRET;
    if (!secretKey) {
      if (config.secretKey) {
        console.warn("[Turnstile] CF_TURNSTILE_SECRET is not set in environment secrets. Falling back to D1 config secretKey (deprecated). Please run `wrangler secret put CF_TURNSTILE_SECRET`.");
        secretKey = config.secretKey;
      }
    }

    if (!secretKey) {
      return { success: false, message: "Turnstile is enabled but secret key is not configured" };
    }

    const clientIp = c.req.header("cf-connecting-ip") || c.req.header("x-forwarded-for") || "";

    const formData = new FormData();
    formData.append("secret", secretKey);
    formData.append("response", token);
    if (clientIp) {
      formData.append("remoteip", clientIp);
    }

    const verifyRes = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body: formData,
      redirect: "manual",
      signal: AbortSignal.timeout(3000),
    });

    if (!verifyRes.ok) {
      await verifyRes.body?.cancel();
      return { success: false, message: "Turnstile verification server error" };
    }
    const outcome = (await readBoundedJson(verifyRes, 64 * 1024)) as { success: boolean; "error-codes"?: string[] };
    if (outcome.success === true) {
      return { success: true };
    }

    return {
      success: false,
      message: `Turnstile verification failed: ${outcome["error-codes"]?.join(", ") || "invalid token"}`,
    };
  } catch (err) {
    console.error("Turnstile verification error:", err instanceof Error ? err.name : "Unexpected error");
    return { success: false, message: "Turnstile verification server error" };
  }
}

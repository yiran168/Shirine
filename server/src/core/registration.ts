import type { Env } from "../types";

export const registrationClosed = {
  success: false,
  code: "REGISTRATION_CLOSED",
  error: "本站暂时关闭注册，已有账号仍可登录。",
} as const;

// No row means the original open-registration policy. Check again inside each
// INSERT, since settings can change during verification or an OAuth redirect.
export const registrationOpenSql = `NOT EXISTS (
  SELECT 1 FROM system_configs WHERE key = 'registration'
  AND CASE WHEN json_valid(value) THEN json_type(value, '$.enabled') IS NOT 'true' ELSE 1 END
)`;

export async function registrationOpen(env: Env): Promise<boolean> {
  const row = await env.DB.prepare(`SELECT ${registrationOpenSql} AS allowed`).first<{ allowed: number }>();
  return row?.allowed === 1;
}

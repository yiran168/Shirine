import { eq, sql } from "drizzle-orm";
import { type getDb, schema } from "../db";
import type { Env } from "../types";
import { normalizePhone } from "./sms-config";
import { smsHash } from "./sms-registration";

// A username is authoritative over an alias in old imports. Two matches
// at the same priority are ambiguous, even if only one password matches.
// Only a genuinely absent identifier is eligible for initial provisioning.
export async function resolveLoginIdentity(db: ReturnType<typeof getDb>, env: Env, identifier: string) {
  const username = sql`lower(${schema.users.username}) = lower(${identifier})`;
  const [first, second] = await db.query.users.findMany({
    where: sql`${username} OR lower(${schema.users.email}) = lower(${identifier})`,
    orderBy: [sql`CASE WHEN ${username} THEN 0 ELSE 1 END`, schema.users.id],
    limit: 2,
  });
  if (second) {
    const key = identifier.toLowerCase();
    const singleUsername = first.username.toLowerCase() === key && second.username.toLowerCase() !== key;
    if (!singleUsername) return { ambiguous: true } as const;
  }
  if (first || !/^\+?[\d -]{8,32}$/.test(identifier)) return { user: first };

  let phone: string;
  try { phone = normalizePhone(identifier, ["1", "2", "3", "4", "5", "6", "7", "8", "9"]); }
  catch { return { user: undefined }; }
  const owner = await env.DB.prepare("SELECT user_id FROM user_phones WHERE phone_hash=?")
    .bind(await smsHash(env, "phone", phone)).first<{ user_id: number }>();
  if (!owner) return { user: undefined };
  const user = await db.query.users.findFirst({ where: eq(schema.users.id, owner.user_id) });
  return user ? { user } : { ambiguous: true } as const;
}

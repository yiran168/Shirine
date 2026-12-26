import type { UserPayload } from "../types";
import type { AccessItem, ContentKind } from "./content-policy";

type PricedItem = AccessItem & { requiredPoints: number; title: string };
type Outcome =
  | { state: "bought" | "existing" | "insufficient"; balance: number }
  | { state: "changed" };

export const changedPurchase = {
  success: false, code: "ACCESS_CHANGED", error: "访问条件已变化，请刷新页面后重新确认。",
} as const;

export function insufficientPoints(requiredPoints: number, userPoints: number) {
  return {
    success: false, requiredPoints, userPoints,
    error: `Insufficient points. You need ${requiredPoints} points, but have ${userPoints}. Check in daily to earn more!`,
  };
}

/** Called after the route's draft, staff and password checks.
 * A single D1 batch owns the receipt, balance and ledger. A retry that loses
 * the unique (user, item) race changes zero rows and cannot debit the reader.
 * Never compensate with a later DELETE: it could erase a different request. */
export async function purchaseContent(
  db: D1Database, kind: ContentKind, item: PricedItem, user: UserPayload, displayedCost?: string,
): Promise<Outcome> {
  const price = item.requiredPoints;
  if (item.permissionType !== "points_required" || !Number.isSafeInteger(price) || price < 0 ||
      user.sessionVersion === undefined || user.role !== "user") {
    return { state: "changed" };
  }
  // An older client may omit its quote. A mismatching quote can never create
  // a new receipt. Previously paid readers retain access after a price change.
  const confirmed = displayedCost === undefined || displayedCost === String(price);
  // SQL identifiers come exclusively from this closed pair of server constants.
  const [source, receipts, target] = kind === "post"
    ? ["posts", "post_unlocks", "post_id"] : ["albums", "album_unlocks", "album_id"];
  const eligible = `FROM users u JOIN ${source} c ON c.id = ?
    WHERE u.id = ? AND u.status = 'active' AND u.role = 'user' AND u.session_version = ?
      AND c.draft = 0 AND c.uid IS NOT u.id AND c.permission_type = 'points_required'
      AND c.required_points = ? AND c.password_version = ? AND c.encrypted = ?`;
  const args = [item.id, user.id, user.sessionVersion, price, item.passwordVersion, item.encrypted];
  const insert = db.prepare(`INSERT INTO ${receipts} (user_id, ${target}, points_spent, created_at)
    SELECT u.id, c.id, c.required_points, unixepoch() ${eligible} AND u.points >= c.required_points AND ? = 1
    ON CONFLICT(user_id, ${target}) DO NOTHING`).bind(...args, confirmed ? 1 : 0);

  const writes = [insert];
  if (price > 0) {
    // changes() refers to the immediately preceding statement of this batch.
    writes.push(
      db.prepare(`UPDATE users SET points = points - ?, updated_at = unixepoch()
        WHERE id = ? AND changes() = 1`).bind(price, user.id),
      db.prepare(`INSERT INTO point_transactions
        (user_id, type, amount, balance_after, target_id, idempotency_key, description, created_at)
        SELECT id, ?, -?, points, ?, ?, ?, unixepoch() FROM users WHERE id = ? AND changes() = 1`)
        .bind(`${kind}_unlock`, price, item.id, `${kind}_unlock_${user.id}_${item.id}`,
          `Unlock ${kind}: ${item.title}`, user.id),
    );
  }
  const check = db.prepare(`SELECT u.points AS balance, EXISTS (
    SELECT 1 FROM ${receipts} r WHERE r.user_id = u.id AND r.${target} = c.id
  ) AS purchased ${eligible}`).bind(...args);

  const result = await db.batch<{ balance: number; purchased: number }>([...writes, check]);
  const row = result[writes.length].results[0];
  if (!row || (!row.purchased && !confirmed)) return { state: "changed" };
  if (!row.purchased) return { state: "insufficient", balance: row.balance };
  return { state: result[0].meta.changes ? "bought" : "existing", balance: row.balance };
}

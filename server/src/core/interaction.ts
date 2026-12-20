import type { Context } from "hono";
import type { Env, Variables } from "../types";
import type { Interaction, DiscussionPolicy } from "../../../shared/discussion";
import { digest } from "./oauth-config";

type Ctx = Context<{ Bindings: Env; Variables: Variables }>;
type Row = { key: string; policy: DiscussionPolicy; comments: number; likes: number; liked: number };

export async function actor(c: Ctx) {
  const user = c.get("user");
  if (user) return `user:${user.id}`;
  const address = c.req.header("CF-Connecting-IP") || "local";
  return `guest:${await digest(`${c.env.JWT_SECRET}:comment-like:${address}`)}`;
}

export const interactionFields = `t.key, t.policy,
  (SELECT count(*) FROM discussion_comments c WHERE c.thread_key=t.key AND c.deleted=0) AS comments,
  (SELECT count(*) FROM discussion_reactions r WHERE r.thread_key=t.key) AS likes,
  EXISTS(SELECT 1 FROM discussion_reactions r WHERE r.thread_key=t.key AND r.actor=?) AS liked`;

export function interaction(row: Row | null, authenticated: boolean, policy: DiscussionPolicy = "public"): Interaction {
  const active = policy !== "off" && row?.policy !== "off";
  return {
    policy: active ? row?.policy ?? policy : "off",
    comments: active ? row?.comments ?? 0 : 0,
    likes: active ? row?.likes ?? 0 : 0,
    liked: active && !!row?.liked,
    authenticated,
  };
}

export function lookupInteraction(c: Ctx, key: string, who: string) {
  return c.env.DB.prepare(`SELECT ${interactionFields} FROM discussion_threads t WHERE t.key=?`)
    .bind(who, key).first<Row>();
}

// Optional counts must not prevent an article from loading during a rolling migration.
export async function contentInteraction(c: Ctx, key: string, policy: DiscussionPolicy = "public") {
  try {
    return interaction(await lookupInteraction(c, key, await actor(c)), !!c.get("user"), policy);
  } catch {
    console.warn("Discussion counts unavailable");
    return undefined;
  }
}

// Fetch one summary set for the entire feed, even with hundreds of moments.
// Callers only serialize entries for moments the viewer may actually see.
export async function momentInteractions(c: Ctx, staffCounts?: Map<string, number>, ids?: number[]) {
  const summaries = new Map<string, Interaction>();
  if (ids && !ids.length) return summaries;
  try {
    const staff = ["admin", "superadmin"].includes(c.get("user")?.role ?? "");
    const { results } = await c.env.DB.prepare(`SELECT ${interactionFields}
      FROM discussion_threads t JOIN moments m ON m.id=t.moment_id
      WHERE t.moment_id IS NOT NULL AND (m.draft=0 OR ?=1)
      ${ids ? "AND t.moment_id IN (SELECT value FROM json_each(?))" : ""}`)
      .bind(await actor(c), staff && c.req.query("public") !== "1" ? 1 : 0,
        ...(ids ? [JSON.stringify(ids)] : [])).all<Row>();
    for (const row of results) {
      summaries.set(row.key, interaction(row, !!c.get("user")));
      if (staff) staffCounts?.set(row.key, row.comments);
    }
  } catch {
    console.warn("Moment discussion counts unavailable");
  }
  return summaries;
}

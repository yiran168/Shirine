import type { Context } from "hono";
import type { Env, Variables, UserPayload } from "../types";
import { canEdit } from "../../../shared/workspace-access";
import { contentDecision, requirements, type AccessItem, type ContentKind } from "./content-policy";

type ReaderContext = Context<{ Bindings: Env; Variables: Variables }>;

// Only the two GET detail handlers call this helper. Discard all real staff
// capabilities before formatting the response or signing its media URLs.
export function asReader(c: ReaderContext, kind: ContentKind, item: AccessItem) {
  const view = c.req.query("asReader");
  if (view === undefined) return;
  if (!canEdit(c.get("user")) || !["guest", "member", "paid"].includes(view) || c.req.method !== "GET")
    return false;
  const reader: UserPayload | undefined =
    view === "guest" ? undefined : { id: -1, username: "", role: "user" };
  c.set("user", reader);
  c.header("X-Robots-Tag", "noindex, nofollow");
  c.header("X-Shirine-Preview", view);
  const decision = contentDecision(kind, requirements(item, reader), {
    purchased: view === "paid",
    verified: c.req.query("verified") === "1",
  });
  return { ...decision, isUnlocked: decision.allGatesSatisfied };
}

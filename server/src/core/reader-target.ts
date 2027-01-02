import type { Context } from "hono";
import { live } from "./content-lifecycle";
import { and, eq, sql } from "drizzle-orm";
import type { Env, Variables } from "../types";
import { getDb, schema } from "../db";
import { resolvePostAccess, extractPostGrant, albumAccess } from "./content-access";
import { momentSummary } from "../../../shared/content-summary";
type App = { Bindings: Env; Variables: Variables };
type Ctx = Context<App>;
type Policy = "public" | "login_required" | "off";
type Target = {
  kind: "post" | "moment" | "album";
  id: number;
  key: string;
  policy: Policy;
  title: string;
  slug?: string | null;
};
const isAdmin = (c: Ctx) => ["admin", "superadmin"].includes(c.get("user")?.role ?? "");
export async function target(c: Ctx, key = c.req.param("key") ?? ""): Promise<Target | null> {
  const match = /^(post|moment|album):([1-9]\d{0,9})$/.exec(key);
  if (!match) return null;
  const kind = match[1] as Target["kind"];
  const id = Number(match[2]);
  const db = getDb(c.env.DB);
  const user = c.get("user");
  let fallback: Policy = "public";
  let title = "";
  let slug: string | null | undefined;

  if (kind === "post") {
    const post = await db.query.posts.findFirst({
      where: and(eq(schema.posts.id, id), live("post", schema.posts.id)),
      columns: {
        id: true,
        title: true,
        slug: true,
        uid: true,
        permissionType: true,
        draft: true,
        encrypted: true,
        password: true,
        passwordVersion: true,
        commentEnabled: true,
      },
    });
    if (!post) return null;
    const access = await resolvePostAccess(post, user, extractPostGrant(c, id), db, c.env.JWT_SECRET);
    if (!access.allGatesSatisfied) return null;
    title = post.title;
    slug = post.slug;
    fallback = post.commentEnabled ? "public" : "off";
  } else if (kind === "album") {
    const album = await db.query.albums.findFirst({
      where: and(eq(schema.albums.id, id), live("album", schema.albums.id)),
    });
    if (!album || (album.draft && !isAdmin(c)) || !(await albumAccess(c, album)).isUnlocked) return null;
    title = album.title;
    slug = album.slug;
  } else {
    const moment = await db.query.moments.findFirst({
      where: and(eq(schema.moments.id, id), live("moment", schema.moments.id)),
      columns: { draft: true },
      extras: { excerpt: sql<string>`substr(${schema.moments.content},1,96)`.as("excerpt") },
    });
    if (!moment || (moment.draft && !isAdmin(c))) return null;
    title = momentSummary(moment.excerpt);
  }

  const row = await c.env.DB.prepare("SELECT policy FROM discussion_threads WHERE key=?")
    .bind(key)
    .first<{ policy: Policy }>();
  return { kind, id, key, title, slug, policy: fallback === "off" ? "off" : (row?.policy ?? fallback) };
}

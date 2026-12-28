import { canEdit, canManage, workspaceAccess, type WorkspaceAccess } from "../../../shared/workspace-access";
import type { Context, Next } from "hono";
import { and, eq, notExists } from "drizzle-orm";
import type { Env, Variables } from "../types";
import { isManagedAdmin, verifyToken } from "./auth";
import { getDb, schema } from "../db";
import { readOAuthConfig } from "./oauth-config";

export async function authMiddleware(
  c: Context<{ Bindings: Env; Variables: Variables }>,
  next: Next
) {
  const authHeader = c.req.header("Authorization");
  const cookieHeader = c.req.header("Cookie") || "";
  let bearerToken: string | undefined;
  let cookieToken: string | undefined;

  if (authHeader && authHeader.startsWith("Bearer ")) {
    bearerToken = authHeader.substring(7);
  }
  const match = cookieHeader.match(/(?:^|;\s*)shirine_token=([^;]+)/);
  if (match) {
    cookieToken = match[1];
  }

  const candidateTokens: Array<{ token: string; source: "bearer" | "cookie" }> = [];
  if (bearerToken) candidateTokens.push({ token: bearerToken, source: "bearer" });
  if (cookieToken && cookieToken !== bearerToken) candidateTokens.push({ token: cookieToken, source: "cookie" });

  let authenticatedSource: "bearer" | "cookie" | null = null;

  if (c.env.DB && candidateTokens.length > 0) {
    const db = getDb(c.env.DB);
    for (const item of candidateTokens) {
      const payload = await verifyToken(item.token, c.env.JWT_SECRET, c.env);
      if (!payload?.jti) continue;

      try {
        // Check the live account and this session's revocation in the same
        // D1 statement. A role change or logout needs no cache invalidation.
        const { users, revokedTokens } = schema;
        const revoked = db.select({ id: revokedTokens.id }).from(revokedTokens)
          .where(eq(revokedTokens.jti, payload.jti));
        const [dbUser] = await db.select({
          id: users.id, username: users.username, role: users.role,
          workspaceAccess: users.workspaceAccess, status: users.status,
          sessionVersion: users.sessionVersion,
        }).from(users).where(and(eq(users.id, payload.id), notExists(revoked))).limit(1);

        // Strict session version check: sessionVersion must be defined and match DB
        if (
          dbUser &&
          dbUser.status === "active" &&
          dbUser.username === payload.username &&
          isManagedAdmin(dbUser, c.env) === isManagedAdmin(payload, c.env) &&
          payload.sessionVersion !== undefined &&
          dbUser.sessionVersion === payload.sessionVersion
        ) {
          c.set("user", {
            id: dbUser.id,
            username: dbUser.username,
            role: dbUser.role,
            workspaceAccess: workspaceAccess(dbUser) ?? undefined,
            sessionVersion: dbUser.sessionVersion,
            jti: payload.jti,
          });
          authenticatedSource = item.source;
          break;
        }
      } catch (err) {
        console.error("Auth middleware DB verification failed:", err instanceof Error ? err.name : "Unexpected error");
        c.set("authBackendError", true);
      }
    }
  }

  // CSRF Protection for Cookie-authenticated mutating requests
  // Apple's cross-site form_post is protected by its one-use state + browser cookie.
  const appleCallback = c.req.method === "POST" && c.req.path === "/api/auth/oauth/apple/callback";
  if (!appleCallback && authenticatedSource === "cookie" && ["POST", "PUT", "DELETE", "PATCH"].includes(c.req.method.toUpperCase())) {
    const origin = c.req.header("Origin") || c.req.header("Referer");
    if (origin) {
      try {
        const originUrl = new URL(origin);
        const reqUrl = new URL(c.req.url);
        const isSameOrigin = originUrl.origin === reqUrl.origin;
        const allowedOrigins = c.env.ALLOWED_ORIGINS
          ? c.env.ALLOWED_ORIGINS.split(",").map((s) => s.trim())
          : [];
        const localDev = c.env.ENVIRONMENT !== "production" && reqUrl.protocol === "http:" &&
          ["localhost", "127.0.0.1", "[::1]"].includes(reqUrl.hostname) &&
          ["http://localhost:4321", "http://127.0.0.1:4321", "http://[::1]:4321"].includes(originUrl.origin);
        let isAllowed = isSameOrigin || localDev || allowedOrigins.includes(originUrl.origin);
        // The Pages HTTP proxy keeps Origin but targets the Worker URL. OAuth
        // sessions use HttpOnly cookies, so trust only the admin-configured
        // frontend origin as an additional exact match, never forwarded headers.
        if (!isAllowed) {
          try { isAllowed = (await readOAuthConfig(c.env)).origin === originUrl.origin; } catch {}
        }
        if (!isAllowed) {
          return c.json({ success: false, error: "Forbidden: CSRF check failed" }, 403);
        }
      } catch {
        return c.json({ success: false, error: "Forbidden: Invalid origin header" }, 403);
      }
    }
  }

  await next();
}

export async function requireAuth(
  c: Context<{ Bindings: Env; Variables: Variables }>,
  next: Next
) {
  if (c.get("authBackendError")) {
    return c.json(
      {
        success: false,
        error: "Authentication service temporarily unavailable",
        code: "AUTH_BACKEND_UNAVAILABLE",
      },
      503
    );
  }
  const user = c.get("user");
  if (!user) {
    return c.json({ success: false, error: "Unauthorized: Please log in" }, 401);
  }
  await next();
}

// A tab can still show the previous account after another tab replaces
// the session. The hint can only reject a request, never authenticate it.
export async function matchReader<Path extends string>(
  c: Context<{ Bindings: Env; Variables: Variables }, Path>, next: Next,
) {
  const expected = c.req.header("X-Shirine-Reader");
  if (expected !== undefined && expected !== String(c.get("user")?.id ?? "guest")) {
    return c.json({ success: false, code: "ACCESS_CHANGED", error: "登录状态已变化，请刷新页面后重新确认。" }, 409);
  }
  await next();
}

function requireWorkspace(level: WorkspaceAccess) {
  return async function authorize(
    c: Context<{ Bindings: Env; Variables: Variables }>, next: Next,
  ) {
    if (c.get("authBackendError")) {
      return c.json({ success: false, error: "Authentication service temporarily unavailable", code: "AUTH_BACKEND_UNAVAILABLE" }, 503);
    }
    const user = c.get("user");
    if (!user) return c.json({ success: false, error: "Unauthorized: Please log in" }, 401);
    const allowed = level === "manage" ? canManage(user) : level === "edit" ? canEdit(user) : workspaceAccess(user);
    if (!allowed) {
      return c.json({ success: false, error: "Forbidden: Admin access required", code: "WORKSPACE_FORBIDDEN" }, 403);
    }
    await next();
  };
}

export const requireAdmin = requireWorkspace("manage");
export const requireEditor = requireWorkspace("edit");
export const requireReader = requireWorkspace("read");

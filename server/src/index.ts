import { Hono } from "hono";
import { inBackground } from "./core/background";
import { canEdit } from "../../shared/workspace-access";
import { reportIncident, scheduledMaintenance } from "./core/operations";
import { cors } from "hono/cors";
import { audioLength } from "./core/audio-stream";
import { bodyLimit } from "hono/body-limit";
import type { Env, Variables } from "./types";
import { canManage } from "../../shared/workspace-access";
import { partBytes } from "../../shared/transfer";
import { imageLimit } from "../../shared/image-type";
import { authMiddleware, requireAdmin, requireEditor } from "./core/middleware";
import { handleBlobStream } from "./core/blob-handler";
import { mediaDenial } from "./core/media-permissions";
import { authRouter } from "./routes/auth";
import { oauthRouter } from "./routes/oauth";
import { smsRouter } from "./routes/sms";
import { notificationsRouter } from "./routes/notifications";
import { signals } from "./routes/signals";
import { invites,library } from "./routes/library";
import { factors } from "./routes/factors";
import { devices } from "./core/device-login";
import { securityRouter } from "./routes/security";
import { emailRouter } from "./routes/email";
import { userRouter } from "./routes/user";
import { operations } from "./routes/operations-panel";
import { studio } from "./routes/studio";
import { readerTools } from "./routes/reader-tools";
import { readingRouter } from "./routes/reading";
import { postsRouter } from "./routes/posts";
import { albumsRouter } from "./routes/albums";
import { momentsRouter } from "./routes/moments";
import { pagesRouter } from "./routes/pages";
import { friendsRouter } from "./routes/friends";
import { trimTrailingSlash } from "hono/trailing-slash";
import { configRouter } from "./routes/config";
import { adminRouter } from "./routes/admin";
import { uploadRouter } from "./routes/upload";
import { mediaOrigins } from "./core/r2-config";
import { protectMediaUrls, canonicalizeMediaInput, mediaProxyOrigins, verifyMediaSignature, signedMediaUrl } from "./core/media-access";
import { musicRouter } from "./routes/music";
import { discussionsRouter } from "./routes/discussions";
import { storageRouter } from "./routes/storage";
import { filterPostPayload } from "../../shared/member-content";

const app = new Hono<{ Bindings: Env; Variables: Variables }>();
const isMediaStream = (path: string) => /^\/api\/(?:upload\/)?blob\//.test(path);

// Global Middlewares
app.use(trimTrailingSlash());
app.use("*", async (c, next) => {
  // Never log query strings. They can contain music authorization, signatures,
  // search terms or tokens. Omit OAuth and media object paths entirely.
  const path = c.req.path;
  if (path.startsWith("/api/auth/oauth/") || isMediaStream(path) || path === "/api/media/refresh") return next();
  const start = Date.now();
  await next();
  console.log(c.req.method, path, c.res.status, `${Date.now() - start}ms`);
});
app.use(
  "*",
  cors({
    origin: (origin, c) => {
      if (!origin) return "*";
      try {
        const originUrl = new URL(origin);
        if (c.env.ENVIRONMENT !== "production" &&
            ["localhost", "127.0.0.1", "[::1]"].includes(new URL(c.req.url).hostname) &&
            ["localhost", "127.0.0.1", "[::1]"].includes(originUrl.hostname)) {
          return origin;
        }
        const allowed = c.env.ALLOWED_ORIGINS
          ? c.env.ALLOWED_ORIGINS.split(",").map((s: string) => s.trim()).filter(Boolean)
          : [];
        if (allowed.length > 0 && allowed.includes(origin)) {
          return origin;
        }
      } catch {}
      return "";
    },
    allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization", "X-Post-Grant", "X-Shirine-Session", "X-Shirine-Size", "X-Shirine-Storage", "X-Shirine-Filename"],
    credentials: true,
  })
);

// Unified Configuration & Environment Guard (V10 Item 16)
app.use("/api/*", async (c, next) => {
  if (!c.env.JWT_SECRET || c.env.JWT_SECRET === "dev_fallback_jwt_secret_please_set_in_wrangler_secrets" || c.env.JWT_SECRET === "shirine-dev-local-jwt-secret-key-32bytes-min") {
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(new URL(c.req.url).hostname);
    if (c.env.ENVIRONMENT === "production" || !local) {
      console.error("[CRITICAL] JWT_SECRET environment secret is not configured in production!");
      return c.json(
        { success: false, error: "Server configuration error: JWT_SECRET secret must be configured" },
        500
      );
    } else {
      (c.env as any).JWT_SECRET = "shirine-dev-local-jwt-secret-key-32bytes-min";
    }
  }
  await next();
});

// Global JWT Extraction Middleware
app.use("/api/*", authMiddleware);

app.use("/api/*", async (c,next) => {
  await next();
  if (c.res.status < 500 || !canEdit(c.get("user"))) return;
  const {path,method}=c.req;
  if (method==="POST" && /^\/api\/upload(?:\/|$)/.test(path))
    await inBackground(c,reportIncident(c.env,"upload"));
  else if (/^\/api\/storage(?:\/|$)/.test(path) || path==="/api/upload")
    await inBackground(c,reportIncident(c.env,"storage"));
});

// Admit uploads only after authentication. A request with no Content-Length
// would be fully buffered by bodyLimit, so byte-count audio in the stream.
app.use("/api/*", async (c, next) => {
  const upload = c.req.method === "POST" && c.req.path === "/api/upload";
  const replacement = c.req.method === "POST" && c.req.path === "/api/upload/replacement";
  const resume = c.req.method === "POST" && c.req.path.startsWith("/api/upload/resume");
  // Allow space for the WebP thumbnail and multipart envelope. The handler
  // still enforces the exact limit on the image bytes, independently.
  const limit = bodyLimit({
    maxSize: resume ? (/\/\d+$/.test(c.req.path) ? partBytes : 512 * 1024) : upload ? 51 * 1024 * 1024 : replacement ? imageLimit + 512 * 1024
      : c.req.path.startsWith("/api/discussions") ? 16 * 1024 : 10 * 1024 * 1024,
    onError: c => c.json({ success: false, error: "Payload Too Large" }, 413),
  });
  if (upload || replacement || resume) return (replacement ? requireAdmin : requireEditor)(c, async () => {
    if (upload && /^audio\//i.test(c.req.header("Content-Type") || "")) {
      if (!audioLength(c.req.raw)) {
        c.res = c.json({ success:false, code:"UPLOAD_SIZE", error:"音频大小无效，最多 50 MiB" },413);
        return;
      }
      return next();
    }
    const response = await limit(c, next);
    if (response instanceof Response) c.res = response;
  });
  return limit(c, next);
});


app.use("/api/*", async (c, next) => {
  if (["POST", "PUT", "PATCH"].includes(c.req.method) && c.req.header("Content-Type")?.includes("application/json")) {
    const readJson = c.req.json.bind(c.req);
    c.req.json = async () => canonicalizeMediaInput(await readJson(), mediaProxyOrigins(c.env, c.req.url));
  }
  await next();
  // An uploaded JSON file is an opaque stream. Rewriting it could both corrupt
  // its bytes and buffer a large response that should never be parsed here.
  if (isMediaStream(c.req.path) || !c.res.headers.get("content-type")?.includes("application/json")) return;
  c.header("Cache-Control", "private, no-store");
  if (c.req.path === "/api/media/refresh") return;
  // Reading a clone also buffers the unused original stream in Workers.
  // Consume JSON once and preserve response status and cookies on both paths.
  const original = c.res;
  const body = await original.text();
  const user = c.get("user");
  const admin = user?.role === "admin" || user?.role === "superadmin";
  const filterMembers = !admin && /^\/api\/(?:posts|pages)(?:\/|$)/.test(c.req.path) && body.includes(":::");
  const signMedia = body.includes("http") || body.includes("/api/blob/") || body.includes("/api/upload/blob/") || body.includes("avatar_") || body.includes("publicR2Url");
  if (!filterMembers && !signMedia) {
    c.res = new Response(body, {status:original.status, headers:original.headers});
    return;
  }

  let data: unknown = JSON.parse(body);
  if (filterMembers) data = filterPostPayload(data, Boolean(user));
  if (signMedia) {
    const publicOrigins = c.get("publicMediaOrigins");
    const origins = publicOrigins ?? await mediaOrigins(c.env, body.includes("http"));
    data = await protectMediaUrls(data, origins, c.env, !publicOrigins && canManage(user), mediaProxyOrigins(c.env, c.req.url));
  }
  // Hono carries the previous headers forward when assigning c.res.
  original.headers.delete("Content-Length");
  c.res = new Response(JSON.stringify(data), { status: original.status, headers:original.headers });
});

// Health Check
app.get("/api/health", (c) => {
  return c.json({
    status: "ok",
    service: "Shirine API",
    version: "1.0.0",
    timestamp: new Date().toISOString(),
  });
});

// Mount Routes
app.route("/api/auth", authRouter);
app.route("/api/auth/oauth", oauthRouter);
app.route("/api/auth/sms", smsRouter);
app.route("/api/auth/email", emailRouter);
app.route("/api/signals",signals);
app.route("/api/auth/factors",factors);
app.route("/api/auth/devices",devices);
app.route("/api/auth/security", securityRouter);
app.route("/api/notifications", notificationsRouter);
app.route("/api/user", userRouter);
app.route("/api/invites",invites);
app.route("/api/admin/library",library);
app.route("/api/reader-tools",readerTools);
app.route("/api/admin/studio",studio);
app.route("/api/admin/ops",operations);
app.route("/api/reading", readingRouter);
app.route("/api/posts", postsRouter);
app.route("/api/albums", albumsRouter);
app.route("/api/moments", momentsRouter);
app.route("/api/pages", pagesRouter);
app.route("/api/friends", friendsRouter);
app.route("/api/config", configRouter);
app.route("/api/admin", adminRouter);
app.route("/api/upload", uploadRouter);
app.route("/api/music", musicRouter);
app.route("/api/discussions", discussionsRouter);
app.route("/api/storage", storageRouter);
// Renew images on long-open pages. The signature is only a hotlink guard;
// handleBlobStream rechecks the user's permissions before reading any object.
app.post("/api/media/refresh", async c => {
  if (c.req.header("Sec-Fetch-Site") !== "same-origin") return c.json({ success: false }, 403);
  let url: URL;
  let key: string;
  try {
    url = new URL(c.req.query("url") || "/", "https://media.invalid");
    if (!url.pathname.startsWith("/api/blob/")) return c.json({ success: false }, 400);
    key = decodeURIComponent(url.pathname.slice("/api/blob/".length));
  } catch {
    return c.json({ success: false }, 400);
  }
  if (!await verifyMediaSignature(key, url, c.env, true)) return c.json({ success: false }, 403);
  const denied = await mediaDenial(c, key);
  if (denied) return c.json({ success: false }, denied.status === 503 ? 503 : 403);
  return c.json({ success: true, url: await signedMediaUrl(key, c.env) });
});
app.get("/api/blob/*", (c) => handleBlobStream(c));

// 404 Handler
app.notFound((c) => {
  return c.json({ success: false, error: "Endpoint not found" }, 404);
});

// Error Handler
app.onError((err, c) => {
  console.error("Server uncaught exception:", err.name);
  return c.json(
    {
      success: false,
      error: "Internal Server Error",
    },
    500
  );
});

export default {
  fetch: app.fetch,
  async scheduled(event: ScheduledController, env: Env) {
    await scheduledMaintenance(env, event.scheduledTime);
  },
};

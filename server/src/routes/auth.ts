import { workspaceAccess } from "../../../shared/workspace-access";
import { Hono, type Context } from "hono";
import { eq, sql } from "drizzle-orm";
import type { Env, Variables } from "../types";
import { getDb, schema } from "../db";
import { hashPassword, verifyPassword, generateSalt, signToken, managedAdminName, isManagedAdmin } from "../core/auth";
import { registrationClosed, registrationOpen, registrationOpenSql } from "../core/registration";
import { validDisplayName } from "../core/display-name";
import { verifyTurnstile } from "../core/turnstile";
import { requireAuth } from "../core/middleware";
import { registerWithSms, SmsError, smsHash, verifyRegistrationSms } from "../core/sms-registration";
import { normalizePhone } from "../core/sms-config";
import { registerWithEmail, verifyRegistrationEmail } from "../core/email-registration";
import { normalizeEmail } from "../core/email-config";
import { getCheckinCalendar } from "../core/checkin-calendar";
import { authAttemptBudget } from "../core/auth-attempt-budget";

export const authRouter = new Hono<{ Bindings: Env; Variables: Variables }>();

// Register
authRouter.post("/register", authAttemptBudget(10, 600), async (c) => {
  try {
    const db = getDb(c.env.DB);

    if (!await registrationOpen(c.env)) return c.json(registrationClosed, 403);

    // V10-P0-23: Require setup to be completed before allowing public user registration in production
    if (c.env.ENVIRONMENT === "production") {
      if (!managedAdminName(c.env)) {
        const superadmin = await db.query.users.findFirst({
          where: eq(schema.users.role, "superadmin"),
          columns: { id: true },
        });
        if (!superadmin) {
          return c.json(
            { success: false, error: "Initial system setup is required before public registration is available", code: "SETUP_REQUIRED" },
            403
          );
        }
      }
    }

    const body = await c.req.json();
    const { username, password, email, nickname, turnstileToken } = body;
    const registrationMethod = body.registrationMethod ?? "email";
    if (registrationMethod !== "email" && registrationMethod !== "phone") return c.json({success:false,error:"请选择邮箱注册或手机号注册"},400);

    // V10-P0-24: Strict length and charset limits
    if (!username || typeof username !== "string" || username.trim().length < 3 || username.trim().length > 32) {
      return c.json({ success: false, error: "Username must be between 3 and 32 characters" }, 400);
    }
    if (!/^[a-zA-Z0-9_\-\.]+$/.test(username.trim())) {
      return c.json({ success: false, error: "Username can only contain alphanumeric characters, underscores, hyphens, and dots" }, 400);
    }

    let trimmedEmail = "";
    if (registrationMethod === "email") {
      try { trimmedEmail = normalizeEmail(email); }
      catch { return c.json({success:false,error:"Invalid email address format: 请输入有效邮箱地址"},400); }
    }

    const reservedUsernames = [
      "admin",
      "administrator",
      "root",
      "system",
      "shirine",
      "superuser",
      "guest",
      "owner",
      "moderator",
      "mod",
    ];
    const envAdminUser = managedAdminName(c.env) || c.env.ADMIN_USERNAME?.trim().toLowerCase();
    if (
      reservedUsernames.includes(username.trim().toLowerCase()) ||
      (envAdminUser && (username.trim().toLowerCase() === envAdminUser || trimmedEmail.toLowerCase() === envAdminUser))
    ) {
      return c.json({ success: false, error: "This username is reserved by the system" }, 400);
    }

    if (!password || typeof password !== "string" || password.length < 6 || password.length > 128) {
      return c.json({ success: false, error: "Password must be between 6 and 128 characters" }, 400);
    }
    if (nickname !== undefined && !validDisplayName(nickname, true)) {
      return c.json({ success: false, code: "INVALID_NICKNAME", error: "昵称最多 64 个字符，仅支持单行文字" }, 400);
    }

    // Verify Turnstile
    const turnstileCheck = await verifyTurnstile(c, turnstileToken);
    if (!turnstileCheck.success) {
      return c.json({ success: false, error: turnstileCheck.message || "Human verification failed" }, 400);
    }

    // Only query account availability after human verification succeeds.
    if (trimmedEmail) {
      const existingEmail = await db.query.users.findFirst({
        where: sql`lower(${schema.users.email}) = lower(${trimmedEmail})`,
        columns: { id: true },
      });
      if (existingEmail) return c.json({ success: false, error: "Email is already registered" }, 400);
    }
    const existing = await db.query.users.findFirst({
      where: sql`lower(${schema.users.username}) = lower(${username.trim()})`,
      columns: { id: true },
    });
    if (existing) {
      return c.json({ success: false, error: "Username is already taken" }, 400);
    }

    const role = "user";
    const points = 0;
    let smsProof = null, emailProof = null;
    try {
      if (registrationMethod === "phone") smsProof = await verifyRegistrationSms(c, body);
      else emailProof = await verifyRegistrationEmail(c, body);
    }
    catch (err) {
      if (err instanceof SmsError) return c.json({ success: false, error: err.message }, err.status);
      return c.json({ success: false, error: "注册验证暂不可用" }, 503);
    }

    const salt = generateSalt();
    const passwordHash = await hashPassword(password, salt);

    // A single guarded insert also prevents concurrent case/email duplicates.
    const registrationUser = { username: username.trim(), email: trimmedEmail.toLowerCase(), nickname: nickname?.trim() || username.trim(), passwordHash, salt };
    const inserted = smsProof ? await registerWithSms(c.env, smsProof, registrationUser) : emailProof ? await registerWithEmail(c.env, emailProof, registrationUser) : await c.env.DB.prepare(
      `INSERT INTO users (username, email, nickname, password_hash, salt, role, points, status) SELECT ?, ?, ?, ?, ?, 'user', 0, 'active' WHERE ${registrationOpenSql} AND NOT EXISTS (SELECT 1 FROM users WHERE lower(username) = lower(?) OR (? != '' AND lower(email) = lower(?))) RETURNING id`
    ).bind(username.trim(), trimmedEmail.toLowerCase(), nickname?.trim() || username.trim(), passwordHash, salt, username.trim(), trimmedEmail, trimmedEmail).first<{ id: number }>();
    if (!inserted && !await registrationOpen(c.env)) return c.json(registrationClosed, 403);
    if (!inserted) return c.json({ success: false, error: smsProof || emailProof ? "账号或联系方式已注册，或验证码已失效" : "Username or email is already registered" }, 400);
    const newUser = (await db.query.users.findFirst({ where: eq(schema.users.id, inserted.id) }))!;
    const token = await signToken(
      { id: newUser.id, username: newUser.username, role: newUser.role, sessionVersion: newUser.sessionVersion },
      c.env.JWT_SECRET
    );

    const isLoopback = isLoopbackRequest(c);
    const secureFlag = isLoopback && c.env.ENVIRONMENT !== "production" ? "" : "; Secure";

    // Set cookie
    c.header(
      "Set-Cookie",
      `shirine_token=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${7 * 24 * 3600}${secureFlag}`
    );

    return c.json({
      success: true,
      token: c.req.header("X-Shirine-Session") === "cookie" ? undefined : token,
      user: {
        id: newUser.id,
        username: newUser.username,
        email: newUser.email || "",
        nickname: newUser.nickname,
        avatar: newUser.avatar,
        role: newUser.role,
        points: newUser.points,
        checkinStreak: newUser.checkinStreak,
        checkedInToday: false,
      },
    }, 201);
  } catch (err: any) {
    console.error("Registration error:", err instanceof Error ? err.name : "Unexpected error");
    return c.json({ success: false, error: "Registration failed" }, 500);
  }
});

function isLoopbackRequest(c: Context<{ Bindings: Env; Variables: Variables }>): boolean {
  try {
    const url = new URL(c.req.url);
    return ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  } catch {
    return false;
  }
}

// Setup status check (Returns explicit state machine: completed | uninitialized | broken: V10-P0-08)
authRouter.get("/setup/status", async (c) => {
  try {
    const db = getDb(c.env.DB);
    const superadmin = await db.query.users.findFirst({
      where: eq(schema.users.role, "superadmin"),
      columns: { id: true },
    });
    const setupStateRow = await db.query.setupState.findFirst({
      where: eq(schema.setupState.id, 1),
    });

    const hasEnvAdmin = Boolean(managedAdminName(c.env));
    let state: "completed" | "uninitialized" | "broken" = "uninitialized";
    let needsSetup = true;

    if (superadmin || hasEnvAdmin) {
      state = "completed";
      needsSetup = false;
    } else if (setupStateRow && setupStateRow.completed === 1) {
      state = "broken";
      needsSetup = true;
    } else {
      state = "uninitialized";
      needsSetup = true;
    }

    return c.json({
      success: true,
      state,
      needsSetup,
      isBroken: state === "broken",
    });
  } catch (err: any) {
    return c.json({ success: false, error: "Failed to check setup status" }, 500);
  }
});

// Bootstrap initial superadmin (atomic claim, fail-closed production check, self-heals broken state: V10-P0-08)
authRouter.post("/setup/admin", authAttemptBudget(10, 600), async (c) => {
  try {
    if (managedAdminName(c.env)) {
      return c.json({ success: false, error: "管理员已在部署配置中指定，请直接登录" }, 403);
    }
    const db = getDb(c.env.DB);
    const body = await c.req.json();
    const { username, password, nickname, setupToken } = body;

    // 1. Upfront input validation to prevent claim locking on bad input
    if (!username || typeof username !== "string" || username.trim().length < 3 || username.trim().length > 32) {
      return c.json({ success: false, error: "Username must be between 3 and 32 characters" }, 400);
    }
    if (!/^[a-zA-Z0-9_\-\.]+$/.test(username.trim())) {
      return c.json({ success: false, error: "Username can only contain alphanumeric characters, underscores, hyphens, and dots" }, 400);
    }
    if (!password || typeof password !== "string" || password.length < 6 || password.length > 128) {
      return c.json({ success: false, error: "Password must be between 6 and 128 characters" }, 400);
    }
    if (nickname !== undefined && !validDisplayName(nickname, true)) {
      return c.json({ success: false, code: "INVALID_NICKNAME", error: "昵称最多 64 个字符，仅支持单行文字" }, 400);
    }

    const isLoopback = isLoopbackRequest(c);
    const isProduction = c.env.ENVIRONMENT === "production";
    if (isProduction || !isLoopback) {
      if (!c.env.SETUP_TOKEN) {
        return c.json(
          { success: false, error: "Setup is disabled: SETUP_TOKEN secret must be configured in production environment" },
          403
        );
      }
      if (c.env.SETUP_TOKEN !== setupToken) {
        return c.json({ success: false, error: "Invalid setup authorization token" }, 403);
      }
    } else if (c.env.SETUP_TOKEN && c.env.SETUP_TOKEN !== setupToken) {
      return c.json({ success: false, error: "Invalid setup authorization token" }, 403);
    }

    // 2. Check existing superadmin
    const superadmin = await db.query.users.findFirst({
      where: eq(schema.users.role, "superadmin"),
    });
    if (superadmin) {
      return c.json({ success: false, error: "System is already initialized with a superadmin" }, 403);
    }

    // 3. Atomic claim of setup initialization with self-healing (V10-P0-08)
    const existingState = await db.query.setupState.findFirst({
      where: eq(schema.setupState.id, 1),
    });
    if (!existingState) {
      try {
        await db.insert(schema.setupState).values({ id: 1, completed: 0 });
      } catch {
        return c.json({ success: false, error: "Concurrent setup initialization detected. Please retry." }, 409);
      }
    } else if (existingState.completed === 1) {
      // Self-heal broken state where completed=1 but no superadmin exists (V10-P0-08)
      if (c.env.SETUP_TOKEN && c.env.SETUP_TOKEN !== setupToken) {
        return c.json({ success: false, error: "Repairing broken setup requires a valid SETUP_TOKEN" }, 403);
      }
      console.warn("[Setup] Recovering from broken setup state: resetting setup_state.completed to 0");
      await db.update(schema.setupState).set({ completed: 0 }).where(eq(schema.setupState.id, 1));
    }

    const salt = generateSalt();
    const passwordHash = await hashPassword(password, salt);

    let newUser;
    try {
      const inserted = await c.env.DB.prepare(
        "INSERT INTO users (username, nickname, password_hash, salt, role, points, status, session_version) SELECT ?, ?, ?, ?, 'superadmin', 0, 'active', 1 WHERE NOT EXISTS (SELECT 1 FROM users WHERE role = 'superadmin' OR lower(username) = lower(?)) RETURNING id"
      ).bind(username.trim(), nickname?.trim() || username.trim(), passwordHash, salt, username.trim()).first<{ id: number }>();
      if (!inserted) return c.json({ success: false, error: "System initialization or username was claimed concurrently" }, 409);
      newUser = (await db.query.users.findFirst({ where: eq(schema.users.id, inserted.id) }))!;

      // Mark setup state completed
      await db.update(schema.setupState).set({ completed: 1 }).where(eq(schema.setupState.id, 1));
    } catch (createErr) {
      // Roll back uncompleted setup state claim if user creation failed
      try {
        const stillNoSuperAdmin = !(await db.query.users.findFirst({ where: eq(schema.users.role, "superadmin") }));
        if (stillNoSuperAdmin) {
          await db.delete(schema.setupState).where(eq(schema.setupState.id, 1));
        }
      } catch {}
      throw createErr;
    }

    // Auto-seed presets if database has no posts so admin can manage them immediately
    try {
      const anyPost = await db.query.posts.findFirst();
      if (!anyPost) {
        const { seedPresetData } = await import("../db/seed");
        await seedPresetData(db, false, c.env.DB);
      }
    } catch {}

    // Claim ownership of seeded orphan records where uid is NULL (V8-P0-23)
    await db.update(schema.posts).set({ uid: newUser.id }).where(sql`${schema.posts.uid} IS NULL`);
    await db.update(schema.albums).set({ uid: newUser.id }).where(sql`${schema.albums.uid} IS NULL`);
    await db.update(schema.moments).set({ uid: newUser.id }).where(sql`${schema.moments.uid} IS NULL`);
    await db.update(schema.friends).set({ uid: newUser.id }).where(sql`${schema.friends.uid} IS NULL`);
    await db.update(schema.pages).set({ uid: newUser.id }).where(sql`${schema.pages.uid} IS NULL`);

    const token = await signToken(
      { id: newUser.id, username: newUser.username, role: newUser.role, sessionVersion: newUser.sessionVersion },
      c.env.JWT_SECRET
    );

    const secureFlag = isProduction || !isLoopback ? "; Secure" : "";

    c.header(
      "Set-Cookie",
      `shirine_token=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${7 * 24 * 3600}${secureFlag}`
    );

    return c.json({
      success: true,
      message: "SuperAdmin initialized successfully",
      token: c.req.header("X-Shirine-Session") === "cookie" ? undefined : token,
      user: {
        id: newUser.id,
        username: newUser.username,
        nickname: newUser.nickname,
        avatar: newUser.avatar,
        role: newUser.role,
        points: newUser.points,
      },
    });
  } catch (err: any) {
    console.error("Setup admin error:", err instanceof Error ? err.name : "Unexpected error");
    return c.json({ success: false, error: "Setup failed" }, 500);
  }
});

// Login
authRouter.post("/login", authAttemptBudget(20, 60), async (c) => {
  try {
    const body = await c.req.json();
    const { username, password, turnstileToken } = body;

    if (!username || typeof username !== "string" || !username.trim() || username.trim().length > 254) {
      return c.json({ success: false, error: "Login identifier is required and cannot exceed 254 characters" }, 400);
    }
    if (!password || typeof password !== "string" || password.length > 128) {
      return c.json({ success: false, error: "Password is required and cannot exceed 128 characters" }, 400);
    }

    // Verify Turnstile
    const turnstileCheck = await verifyTurnstile(c, turnstileToken);
    if (!turnstileCheck.success) {
      return c.json({ success: false, error: turnstileCheck.message || "Human verification failed" }, 400);
    }

    const db = getDb(c.env.DB);
    const trimmedUsername = username.trim();

    const envAdminUsername = managedAdminName(c.env);
    const envAdminPassword = c.env.ADMIN_PASSWORD?.trim();

    let user = await db.query.users.findFirst({
      where: sql`lower(${schema.users.username}) = lower(${trimmedUsername}) OR (coalesce(${schema.users.email}, '') != '' AND lower(${schema.users.email}) = lower(${trimmedUsername}))`,
    });
    if (!user && /^\+?[\d -]{8,32}$/.test(trimmedUsername)) {
      let phone = "";
      try { phone = normalizePhone(trimmedUsername, ["1","2","3","4","5","6","7","8","9"]); } catch {}
      if (phone) {
        const owner = await c.env.DB.prepare("SELECT user_id FROM user_phones WHERE phone_hash=?").bind(await smsHash(c.env,"phone",phone)).first<{user_id:number}>();
        if (owner) user = await db.query.users.findFirst({where:eq(schema.users.id,owner.user_id)});
      }
    }

    // Never attach deployment credentials to a similarly named reader account
    // or an unrelated account reached through an email or telephone alias.
    const managed = user ? isManagedAdmin(user, c.env) : trimmedUsername.toLowerCase() === envAdminUsername;
    if (managed && envAdminPassword) {
      if (password !== envAdminPassword && password !== c.env.ADMIN_PASSWORD) {
        return c.json({ success: false, error: "Invalid username or password" }, 401);
      }
      if (!user) {
        // Create the configured identity only once, including concurrent logins.
        const salt = generateSalt();
        const passwordHash = await hashPassword(envAdminPassword, salt);
        const created = await c.env.DB.prepare(
          "INSERT INTO users (username, nickname, password_hash, salt, role, points, status, session_version) SELECT ?, ?, ?, ?, 'superadmin', 0, 'active', 1 WHERE NOT EXISTS (SELECT 1 FROM users WHERE lower(username)=lower(?) OR lower(email)=lower(?)) RETURNING id"
        ).bind(trimmedUsername, trimmedUsername, passwordHash, salt, trimmedUsername, trimmedUsername).first<{ id: number }>();
        if (!created) return c.json({ success: false, error: "账号状态已更新，请重新登录" }, 409);
        user = await db.query.users.findFirst({ where: eq(schema.users.id, created.id) });
        if (!user) return c.json({ success: false, error: "账号初始化失败" }, 503);
      } else if (user.status !== "active") {
        return c.json({ success: false, error: "This account has been banned" }, 403);
      } else if (!await verifyPassword(envAdminPassword, user.salt, user.passwordHash)) {
        // Sync a rotated credential once. A normal login should leave the
        // administrator's other sessions intact and avoid unnecessary D1 writes.
        const salt = generateSalt();
        const passwordHash = await hashPassword(envAdminPassword, salt);
        const [updated] = await db
          .update(schema.users)
          .set({
            passwordHash,
            salt,
            sessionVersion: sql`${schema.users.sessionVersion} + 1`,
            updatedAt: new Date(),
          })
          .where(sql`${schema.users.id} = ${user.id} AND ${schema.users.sessionVersion} = ${user.sessionVersion} AND ${schema.users.role} = 'superadmin' AND ${schema.users.status} = 'active'`)
          .returning();
        if (!updated) return c.json({ success: false, error: "账号状态已更新，请重新登录" }, 409);
        user = updated;
      }

      // Mark setup state as completed
      try {
        await db
          .insert(schema.setupState)
          .values({ id: 1, completed: 1 })
          .onConflictDoUpdate({
            target: schema.setupState.id,
            set: { completed: 1 },
          });
      } catch {}

      // Auto-seed presets if database has no posts so admin can manage them immediately
      try {
        const anyPost = await db.query.posts.findFirst();
        if (!anyPost) {
          const { seedPresetData } = await import("../db/seed");
          await seedPresetData(db, false, c.env.DB);
        }
      } catch {}

      // Claim orphan records
      try {
        await db.update(schema.posts).set({ uid: user.id }).where(sql`${schema.posts.uid} IS NULL`);
        await db.update(schema.albums).set({ uid: user.id }).where(sql`${schema.albums.uid} IS NULL`);
        await db.update(schema.moments).set({ uid: user.id }).where(sql`${schema.moments.uid} IS NULL`);
        await db.update(schema.friends).set({ uid: user.id }).where(sql`${schema.friends.uid} IS NULL`);
        await db.update(schema.pages).set({ uid: user.id }).where(sql`${schema.pages.uid} IS NULL`);
      } catch {}
    } else {
      if (!user) {
        return c.json({ success: false, error: "Invalid username or password" }, 401);
      }

      if (user.status === "banned") {
        return c.json({ success: false, error: "This account has been banned" }, 403);
      }

      const isMatch = await verifyPassword(password, user.salt, user.passwordHash);
      if (!isMatch) {
        return c.json({ success: false, error: "Invalid username or password" }, 401);
      }
    }

    const checkedInToday = Boolean(user.role === "user" && user.lastCheckinDate &&
      user.lastCheckinDate === (await getCheckinCalendar(c.env)).today);
    const token = await signToken(
      { id: user.id, username: user.username, role: user.role, sessionVersion: user.sessionVersion },
      c.env.JWT_SECRET, c.env
    );

    const isLoopback = isLoopbackRequest(c);
    const isProduction = c.env.ENVIRONMENT === "production";
    const secureFlag = isProduction || !isLoopback ? "; Secure" : "";

    c.header(
      "Set-Cookie",
      `shirine_token=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${7 * 24 * 3600}${secureFlag}`
    );

    return c.json({
      success: true,
      token: c.req.header("X-Shirine-Session") === "cookie" ? undefined : token,
      user: {
        id: user.id,
        username: user.username,
        email: user.email || "",
        nickname: user.nickname,
        avatar: user.avatar,
        role: user.role,
        workspaceAccess: workspaceAccess(user),
        points: user.points,
        checkinStreak: user.checkinStreak,
        lastCheckinDate: user.lastCheckinDate,
        checkedInToday,
      },
    });
  } catch (err: any) {
    console.error("Login error:", err instanceof Error ? err.name : "Unexpected error");
    return c.json({ success: false, error: "Login failed" }, 500);
  }
});

// Current user profile
authRouter.get("/me", requireAuth, async (c) => {
  const current = c.get("user")!;
  const db = getDb(c.env.DB);
  const user = await db.query.users.findFirst({
    where: eq(schema.users.id, current.id),
  });

  if (!user) {
    return c.json({ success: false, error: "User not found" }, 404);
  }

  const { today } = await getCheckinCalendar(c.env);
  const checkedInToday = user.lastCheckinDate === today;

  return c.json({
    success: true,
    user: {
      id: user.id,
      username: user.username,
      email: user.email || "",
      nickname: user.nickname,
      avatar: user.avatar,
      role: user.role,
      workspaceAccess: workspaceAccess(user),
      points: user.points,
      status: user.status,
      checkinStreak: user.checkinStreak,
      lastCheckinDate: user.lastCheckinDate,
      checkedInToday,
      createdAt: user.createdAt,
    },
  });
});

// Logout current session (Per-session revocation: V8-P0-09, V8-P0-10)
authRouter.post("/logout", async (c) => {
  if (c.get("authBackendError")) {
    return c.json({ success: false, error: "Authentication service temporarily unavailable" }, 503);
  }
  const user = c.get("user");
  if (user && c.env.DB) {
    try {
      const db = getDb(c.env.DB);
      if (user.jti) {
        await db
          .insert(schema.revokedTokens)
          .values({
            jti: user.jti,
            userId: user.id,
            expiresAt: Math.floor(Date.now() / 1000) + 7 * 24 * 3600,
          })
          .onConflictDoNothing();
      } else {
        await db
          .update(schema.users)
          .set({
            sessionVersion: sql`${schema.users.sessionVersion} + 1`,
            updatedAt: new Date(),
          })
          .where(eq(schema.users.id, user.id));
      }
    } catch (err) {
      console.error("Logout session revocation failed:", err instanceof Error ? err.name : "Unexpected error");
      return c.json({ success: false, error: "Session revocation failed; please retry logout" }, 503);
    }
  }

  const isLoopback = isLoopbackRequest(c);
  const isProduction = c.env.ENVIRONMENT === "production";
  const secureFlag = isProduction || !isLoopback ? "; Secure" : "";

  c.header(
    "Set-Cookie",
    `shirine_token=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT${secureFlag}`
  );
  return c.json({ success: true, message: "Logged out successfully" });
});

// Logout all devices / sessions
authRouter.post("/logout-all", requireAuth, async (c) => {
  const user = c.get("user")!;
  if (c.env.DB) {
    try {
      const db = getDb(c.env.DB);
      await db
        .update(schema.users)
        .set({
          sessionVersion: sql`${schema.users.sessionVersion} + 1`,
          updatedAt: new Date(),
        })
        .where(eq(schema.users.id, user.id));
    } catch (err) {
      console.error("Logout-all session revocation failed:", err instanceof Error ? err.name : "Unexpected error");
      return c.json({ success: false, error: "Session revocation failed; please retry logout" }, 503);
    }
  }

  const isLoopback = isLoopbackRequest(c);
  const isProduction = c.env.ENVIRONMENT === "production";
  const secureFlag = isProduction || !isLoopback ? "; Secure" : "";

  c.header(
    "Set-Cookie",
    `shirine_token=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT${secureFlag}`
  );
  return c.json({ success: true, message: "Logged out from all devices" });
});

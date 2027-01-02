import { issueSession } from "../core/device-login";
import { workspaceAccess, canManage } from "../../../shared/workspace-access";
import { Hono } from "hono";
import { eq, desc, and } from "drizzle-orm";
import type { Env, Variables } from "../types";
import { getDb, schema } from "../db";
import { claimSmsBudget, SmsError } from "../core/sms-registration";
import { matchReader, requireAuth } from "../core/middleware";
import { hashPassword, generateSalt, verifyPassword, isManagedAdmin } from "../core/auth";
import { validDisplayName } from "../core/display-name";
import { isPresetAvatar } from "../core/avatar-presets";
import { getCheckinCalendar } from "../core/checkin-calendar";

export const userRouter = new Hono<{ Bindings: Env; Variables: Variables }>();

// Daily Check-in (Timezone-aware with Asia/Shanghai #103, atomic execution #102)
userRouter.post("/checkin", requireAuth, matchReader, async (c) => {
  try {
    const current = c.get("user")!;
    if (current.role === "admin" || current.role === "superadmin") {
      return c.json({ success: false, error: "Administrator accounts do not participate in check-in rewards" }, 403);
    }
    const db = getDb(c.env.DB);

    const user = await db.query.users.findFirst({
      where: eq(schema.users.id, current.id),
    });
    if (!user) {
      return c.json({ success: false, error: "User not found" }, 404);
    }

    const { today, yesterday } = await getCheckinCalendar(c.env);

    // Check if already checked in today
    const existingCheckin = await db.query.checkinRecords.findFirst({
      where: and(
        eq(schema.checkinRecords.userId, user.id),
        eq(schema.checkinRecords.checkinDate, today)
      ),
    });

    if (existingCheckin || user.lastCheckinDate === today) {
      return c.json({ success: false, code: "ALREADY_CHECKED_IN", error: "You have already checked in today! Come back tomorrow." }, 400);
    }

    // Read checkin rules from system_configs
    const ruleRow = await db.query.systemConfigs.findFirst({
      where: eq(schema.systemConfigs.key, "checkin_rule"),
    });

    let checkinRule = {
      mode: "fixed",
      fixedPoints: 10,
      randomMin: 5,
      randomMax: 20,
    };

    if (ruleRow) {
      try {
        checkinRule = { ...checkinRule, ...JSON.parse(ruleRow.value) };
      } catch {}
    }

    let awarded = Math.max(1, Number(checkinRule.fixedPoints) || 10);
    if (checkinRule.mode === "random") {
      const min = Math.max(1, Number(checkinRule.randomMin) || 1);
      const max = Math.max(min, Number(checkinRule.randomMax) || min);
      awarded = Math.floor(Math.random() * (max - min + 1)) + min;
    }

    // Calculate streak
    const newStreak = user.lastCheckinDate === yesterday ? user.checkinStreak + 1 : 1;
    const idempotencyKey = `checkin_${user.id}_${today}`;

    // Atomic execution using D1 batch (#102, P0-14, V8-P0-01)
    await c.env.DB.batch([
      c.env.DB.prepare(
        "INSERT INTO checkin_records (user_id, checkin_date, points_awarded, created_at) VALUES (?, ?, ?, unixepoch())"
      ).bind(user.id, today, awarded),
      c.env.DB.prepare(
        "UPDATE users SET points = points + ?, last_checkin_date = ?, checkin_streak = ?, updated_at = unixepoch() WHERE id = ?"
      ).bind(awarded, today, newStreak, user.id),
      c.env.DB.prepare(
        "INSERT INTO point_transactions (user_id, type, amount, balance_after, target_id, idempotency_key, description, created_at) SELECT id, 'checkin', ?, points, NULL, ?, ?, unixepoch() FROM users WHERE id = ?"
      ).bind(awarded, idempotencyKey, `Daily check-in streak: ${newStreak} days`, user.id),
    ]);

    const committed = await db.query.users.findFirst({ where: eq(schema.users.id, user.id), columns: { points: true } });
    const newPoints = committed?.points ?? 0;

    return c.json({
      success: true,
      message: `Checked in successfully! You earned +${awarded} points.`,
      awardedPoints: awarded,
      pointsAwarded: awarded,
      currentPoints: newPoints,
      points: newPoints,
      checkinStreak: newStreak,
      checkinDate: today,
    });
  } catch (err: any) {
    if (err.message?.includes("UNIQUE")) {
      return c.json({ success: false, code: "ALREADY_CHECKED_IN", error: "You have already checked in today!" }, 400);
    }
    console.error("Checkin error:", err instanceof Error ? err.name : "Unexpected error");
    return c.json({ success: false, error: "Failed to complete daily check-in" }, 500);
  }
});

// Check-in History & Stats
userRouter.get("/history", requireAuth, matchReader, async (c) => {
  try {
    const current = c.get("user")!;
    const db = getDb(c.env.DB);

    const records = await db.query.checkinRecords.findMany({
      where: eq(schema.checkinRecords.userId, current.id),
      orderBy: [desc(schema.checkinRecords.createdAt)],
      limit: 30,
    });

    const user = await db.query.users.findFirst({
      where: eq(schema.users.id, current.id),
      columns: {
        points: true,
        checkinStreak: true,
        lastCheckinDate: true,
      },
    });

    return c.json({
      success: true,
      data: {
        records,
        streak: user?.checkinStreak ?? 0,
        points: user?.points ?? 0,
        lastCheckinDate: user?.lastCheckinDate,
      },
    });
  } catch (err: any) {
    return c.json({ success: false, error: "Failed to fetch history" }, 500);
  }
});

// Get Current User Profile (GET /api/user/profile)
userRouter.get("/profile", requireAuth, async (c) => {
  try {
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

    const userData = {
      id: user.id,
      username: user.username,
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
      updatedAt: user.updatedAt,
    };

    return c.json({
      success: true,
      code: 200,
      data: userData,
      user: userData,
    });
  } catch (err: any) {
    return c.json({ success: false, error: "Failed to fetch profile" }, 500);
  }
});

// Update Profile & Change Password (re-salts on change #97)
userRouter.put("/profile", requireAuth, async (c) => {
  try {
    const current = c.get("user")!;
    const db = getDb(c.env.DB);
    const body = await c.req.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return c.json({ success: false, error: "资料格式无效" }, 400);
    }
    if ("expectedUserId" in body && body.expectedUserId !== current.id) {
      return c.json({ success: false, error: "当前账号已更改，请重新登录", code: "PROFILE_ACCOUNT_CHANGED" }, 409);
    }
    const { nickname, avatar, oldPassword, newPassword } = body;

    const user = await db.query.users.findFirst({
      where: eq(schema.users.id, current.id),
    });
    if (!user) {
      return c.json({ success: false, error: "User not found" }, 404);
    }
    if (current.sessionVersion !== user.sessionVersion) return c.json({ success: false, error: "请重新登录" }, 409);

    const updates: Partial<typeof schema.users.$inferInsert> = {
      updatedAt: new Date(),
    };

    if (nickname !== undefined) {
      if (!validDisplayName(nickname)) {
        return c.json({ success: false, code: "INVALID_NICKNAME", error: "昵称应为 1 至 64 个字符的单行文字" }, 400);
      }
      updates.nickname = nickname.trim();
    }
    if (avatar !== undefined) {
      if (!canManage(current) && !isPresetAvatar(String(avatar).trim())) {
        return c.json({ success: false, error: "Please choose an avatar from the preset library" }, 400);
      }
      updates.avatar = String(avatar).trim();
    }

    // Password change
    if (newPassword !== undefined) {
      if (isManagedAdmin(user, c.env)) {
        return c.json({ success: false, error: "此账号的密码由部署配置管理，请在部署密钥中更新 ADMIN_PASSWORD。" }, 409);
      }
      if (typeof oldPassword !== "string" || !oldPassword || oldPassword.length > 128) {
        return c.json({ success: false, error: "Current password is required to set a new password" }, 400);
      }
      if (typeof newPassword !== "string" || newPassword.length < 6 || newPassword.length > 128) {
        return c.json({ success: false, error: "New password must be between 6 and 128 characters" }, 400);
      }

      if (await c.env.DB.prepare("SELECT 1 FROM oauth_accounts WHERE user_id=?").bind(user.id).first()) {
        return c.json({ success: false, error: "请在第三方账号平台修改密码" }, 409);
      }
      const now = Math.floor(Date.now() / 1000);
      try {
        await claimSmsBudget(c.env, `password-change:${user.id}:${Math.floor(now / 900)}`, 8, now + 900);
      } catch (err) {
        if (err instanceof SmsError) return c.json({ success: false, error: err.message }, err.status);
        throw err;
      }
      const isOldMatch = await verifyPassword(oldPassword, user.salt, user.passwordHash);
      if (!isOldMatch) {
        return c.json({ success: false, error: "Current password is incorrect" }, 400);
      }

      // Re-salt on password update (#97) and increment sessionVersion for revocation
      const newSalt = generateSalt();
      const newPasswordHash = await hashPassword(newPassword, newSalt);
      updates.salt = newSalt;
      updates.passwordHash = newPasswordHash;
      updates.sessionVersion = (user.sessionVersion || 1) + 1;
    }

    const updated = await db
      .update(schema.users)
      .set(updates)
      .where(and(eq(schema.users.id, user.id), eq(schema.users.sessionVersion, user.sessionVersion)))
      .returning();

    const u = updated[0];
    if (!u) return c.json({ success: false, error: "账号状态已更新，请重新登录" }, 409);

    let token: string | undefined;
    if (newPassword) {
      token = await issueSession(c, { id: u.id, username: u.username, role: u.role, sessionVersion: u.sessionVersion }, "password");
      let isLoopback = false;
      try {
        const url = new URL(c.req.url);
        isLoopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
      } catch {}
      const isProduction = c.env.ENVIRONMENT === "production";
      const secureFlag = isProduction || !isLoopback ? "; Secure" : "";
      c.header(
        "Set-Cookie",
        `shirine_token=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${7 * 24 * 3600}${secureFlag}`
      );
    }

    return c.json({
      success: true,
      message: "Profile updated successfully",
      token: c.req.header("X-Shirine-Session") === "cookie" ? undefined : token,
      user: {
        id: u.id,
        username: u.username,
        nickname: u.nickname,
        avatar: u.avatar,
        role: u.role,
        workspaceAccess: workspaceAccess(u),
        points: u.points,
        checkinStreak: u.checkinStreak,
      },
    });
  } catch (err: any) {
    return c.json({ success: false, error: "Failed to update profile" }, 500);
  }
});

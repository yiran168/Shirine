import { legalKey, publicLegal, storedLegal } from "../../core/legal-pages";
import { Hono } from "hono";
import { eq, inArray, sql } from "drizzle-orm";
import type { Env, Variables } from "../../types";
import { getDb, schema } from "../../db";
import { AIInputError, hasAIUpdate, prepareAIUpdate } from "../../core/ai-config";
import { requireAdmin } from "../../core/middleware";
import { commentTurnstileEnabled, recoveryTurnstileEnabled } from "../../core/turnstile";
import { sanitizeR2Url } from "../../utils/url";
import { defaultR2Origin } from "../../core/r2-config";
import { readGlass } from "../../../../shared/appearance";
import { defaultMascotModel, mascotLibraryIssue, mascotPath, readMascotLibrary } from "../../../../shared/mascot-models";
import { updateConfigRow } from "../../core/config/store";
import { defaultSystemConfig } from "../../core/config/defaults";
import { readMascotSettings, mascotUpdate } from "../../core/config/mascot";

export const systemConfig = new Hono<{ Bindings: Env; Variables: Variables }>();

// GET Public System Configs (Safe, no secrets #80)
systemConfig.get("/system", async (c) => {
  try {
    const db = getDb(c.env.DB);
    // Include just the glass mode for the admin shell in the same D1 read.
    // Never transfer the site document or an arbitrary system key.
    const rows = await db.all<{key:string; value:string}>(sql`
      SELECT key,value FROM system_configs WHERE key IN ('registration','turnstile','i18n','live2d','reading_counts_v1',${legalKey})
      UNION ALL
      SELECT 'glass', json_quote(CASE WHEN json_valid(value) THEN json_extract(value,'$.liquidGlassMode') END)
        FROM site_configs WHERE key='site'
    `);

    const sys = { ...defaultSystemConfig };
    for (const row of rows) {
      try {
        (sys as any)[row.key] = JSON.parse(row.value);
      } catch {
        if (row.key === "registration") sys.registration = { enabled: false };
      }
    }

    // The public page needs just the displayed model. Never expose the inactive
    // library or stored addresses from an administrator's unfinished setup.
    const mascot = readMascotSettings(sys.live2d);
    const policies = storedLegal(rows.find(row => row.key === legalKey)?.value);
    const { links } = await publicLegal(c.env,policies);
    const publicConfig = {
      liquidGlassMode: readGlass((sys as {glass?:unknown}).glass),
      ...(Object.keys(links).length ? { legalLinks:links } : {}),
      readingCountsEnabled: rows.some(row => row.key === "reading_counts_v1" && row.value === "true"),
      registrationEnabled: sys.registration?.enabled === true,
      turnstileEnabled: sys.turnstile.enabled,
      commentTurnstileEnabled: commentTurnstileEnabled(sys.turnstile),
      recoveryTurnstileEnabled: recoveryTurnstileEnabled(sys.turnstile),
      turnstileSiteKey: sys.turnstile.siteKey,
      defaultLang: sys.i18n.defaultLang,
      live2dGuestEnabled: mascot.guestEnabled,
      live2dAdminEnabled: mascot.adminEnabled,
      live2dModel: mascot.model,
      live2dLang: mascot.lang,
      live2dQuotes: mascot.quotes,
    };

    return c.json({
      success: true,
      data: publicConfig,
      config: publicConfig,
    });
  } catch (err: any) {
    return c.json(
      {
        success: false,
        degraded: true,
        error: "Configuration backend unavailable",
        code: "CONFIG_BACKEND_UNAVAILABLE",
      },
      503
    );
  }
});

// Admin: GET Full System Configs (Secret masked #80)
systemConfig.get("/system/admin", requireAdmin, async (c) => {
  try {
    const db = getDb(c.env.DB);
    const rows = await db.query.systemConfigs.findMany({
      where: inArray(schema.systemConfigs.key, ["registration", "turnstile", "i18n", "live2d", "checkin_rule", "ai_config", "publicR2Url"]),
    });

    const sys = { ...defaultSystemConfig };
    for (const row of rows) {
      try {
        (sys as any)[row.key] = JSON.parse(row.value);
      } catch {
        if (row.key === "registration") sys.registration = { enabled: false };
      }
    }

    const hasTurnstileSecret = Boolean(c.env.CF_TURNSTILE_SECRET || sys.turnstile.secretKey);
    const aiConfig = (sys as any).ai_config || defaultSystemConfig.ai_config;
    const hasAiSecret = Boolean(aiConfig.apiKey || aiConfig.encryptedKey);

    const r2Row = await db.query.siteConfigs.findFirst({
      where: eq(schema.siteConfigs.key, "publicR2Url"),
    });
    let customPublicR2Url = "";
    if (r2Row && r2Row.value !== undefined && r2Row.value !== null) {
      try {
        const parsed = JSON.parse(r2Row.value);
        customPublicR2Url = typeof parsed === "string" ? parsed : (parsed?.url || parsed?.publicR2Url || String(r2Row.value));
      } catch {
        customPublicR2Url = String(r2Row.value);
      }
      customPublicR2Url = sanitizeR2Url(customPublicR2Url);
    } else {
      const candidate = (sys as any).publicR2Url || "";
      customPublicR2Url = sanitizeR2Url(candidate);
    }

    const fallbackR2Url = defaultR2Origin(c.env);
    const effectivePublicR2Url = customPublicR2Url || fallbackR2Url;

    sys.live2d = readMascotSettings(sys.live2d);
    const adminSys = {
      checkin_rule: sys.checkin_rule,
      turnstile: {
        enabled: sys.turnstile.enabled,
        commentsEnabled: commentTurnstileEnabled(sys.turnstile),
        siteKey: sys.turnstile.siteKey,
        configured: hasTurnstileSecret,
        // Mask secretKey if configured (#80, V10-P0-01)
        secretKey: hasTurnstileSecret ? "••••••••" : "",
      },
      i18n: sys.i18n,
      live2d: sys.live2d,
      ai_config: {
        enabled: aiConfig.enabled !== false,
        apiUrl: aiConfig.apiUrl,
        apiKey: hasAiSecret ? "••••••••" : "",
        model: aiConfig.model,
      },
      // Flat fields matching AdminDashboard.svelte systemConfigState
      checkinMode: sys.checkin_rule?.mode || "fixed",
      checkinFixedPoints: sys.checkin_rule?.fixedPoints ?? 10,
      checkinRandomMin: sys.checkin_rule?.randomMin ?? 5,
      checkinRandomMax: sys.checkin_rule?.randomMax ?? 20,
      registrationEnabled: sys.registration?.enabled === true,
      turnstileEnable: sys.turnstile?.enabled ?? false,
      commentTurnstileEnabled: commentTurnstileEnabled(sys.turnstile),
      recoveryTurnstileEnabled: recoveryTurnstileEnabled(sys.turnstile),
      turnstileSiteKey: sys.turnstile?.siteKey || "",
      turnstileSecretKey: hasTurnstileSecret ? "••••••••" : "",
      live2dGuestEnable: sys.live2d?.guestEnabled ?? true,
      live2dAdminEnable: sys.live2d?.adminEnabled ?? true,
      live2dModel: sys.live2d?.model || defaultSystemConfig.live2d.model,
      live2dLang: sys.live2d?.lang || "zh_CN",
      live2dModels: sys.live2d?.models || defaultSystemConfig.live2d.models,
      live2dQuotes: sys.live2d?.quotes || defaultSystemConfig.live2d.quotes,
      aiEnabled: aiConfig.enabled !== false,
      aiApiUrl: aiConfig.apiUrl || "https://api.openai.com/v1",
      aiApiKey: hasAiSecret ? "••••••••" : "",
      aiModel: aiConfig.model || "gpt-4o-mini",
      defaultLang: sys.i18n?.defaultLang || "zh_CN",
      publicR2Url: customPublicR2Url,
      effectivePublicR2Url,
      fallbackR2Url,
    };

    return c.json({
      success: true,
      data: adminSys,
      config: adminSys,
    });
  } catch (err: any) {
    return c.json({ success: false, error: "System settings are temporarily unavailable" }, 503);
  }
});

class TurnstileSettingsError extends Error {}

// Admin: Save System Configs (supports modular partial domain updates: V10-P0-04)
systemConfig.put("/system", requireAdmin, async (c) => {
  try {
    const db = getDb(c.env.DB);
    const body = await c.req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return c.json({ success: false, error: "系统设置格式无效" }, 400);
    }
    if (legalKey in body || body.key === legalKey) return c.json({success:false,error:"请在独立页面管理中关联协议"},400);
    const hasRegistration = "registrationEnabled" in body;
    if ((hasRegistration && typeof body.registrationEnabled !== "boolean")
        || "registration" in body || body.key === "registration" || body.key === "registrationEnabled") {
      return c.json({ success: false, error: "请使用布尔值 registrationEnabled 设置是否开放注册" }, 400);
    }
    const hasTurnstile = ["turnstileEnable", "commentTurnstileEnabled", "recoveryTurnstileEnabled", "turnstileSiteKey", "turnstileSecretKey"].some(key => key in body);
    if (hasTurnstile && (["turnstileEnable", "commentTurnstileEnabled", "recoveryTurnstileEnabled"].some(key => key in body && typeof body[key] !== "boolean")
        || ["turnstileSiteKey", "turnstileSecretKey"].some(key => key in body && typeof body[key] !== "string"))) {
      return c.json({ success: false, error: "人机验证设置格式无效" }, 400);
    }
    const mascot = mascotUpdate(body);
    if (mascot && ((mascot.model !== undefined && !mascotPath(mascot.model))
      || (mascot.models !== undefined && mascotLibraryIssue(mascot.models)))) {
      return c.json({ success: false, code: "INVALID_MASCOT", error: "请检查看板娘名称、重复项和模型 JSON 地址" }, 400);
    }
    const mergeTurnstile = (stored: Record<string, unknown>) => {
      const base = { ...defaultSystemConfig.turnstile, ...stored };
      const secret = body.turnstileSecretKey?.trim();
      const next = {
        enabled: body.turnstileEnable ?? base.enabled,
        recoveryEnabled: body.recoveryTurnstileEnabled ?? stored.recoveryEnabled,
        commentsEnabled: body.commentTurnstileEnabled ?? commentTurnstileEnabled(base),
        siteKey: body.turnstileSiteKey?.trim() ?? base.siteKey,
        secretKey: secret && secret !== "••••••••" ? secret : base.secretKey,
      };
      if ((next.enabled || next.commentsEnabled || next.recoveryEnabled) && (!next.siteKey || !(c.env.CF_TURNSTILE_SECRET || next.secretKey))) {
        throw new TurnstileSettingsError("开启人机验证前，请先配置站点密钥和服务端密钥");
      }
      return next;
    };
    // A combined form must reject missing keys before writing unrelated settings.
    // The write below also revalidates after concurrent configuration changes.
    if (hasTurnstile && Object.keys(body).some(key => !key.startsWith("turnstile") && key !== "commentTurnstileEnabled" && key !== "recoveryTurnstileEnabled")) {
      const previous = await db.query.systemConfigs.findFirst({ where: eq(schema.systemConfigs.key, "turnstile") });
      mergeTurnstile(previous ? JSON.parse(previous.value) : {});
    }
    // Validate the AI endpoint and its key before any other system updates.
    // Retrying the merge also rechecks that a masked key still belongs to it.
    const ai = body.key === "ai_config" && "value" in body ? { ai_config: body.value } : body;
    const hasAI = hasAIUpdate(ai);
    if (hasAI) {
      await updateConfigRow(db, schema.systemConfigs, "ai_config", saved => prepareAIUpdate(c.env, ai, saved));
    }

    const hasCheckin = ["checkinMode", "checkinFixedPoints", "checkinRandomMin", "checkinRandomMax"]
      .some(key => key in body);
    if (hasCheckin) {
      await updateConfigRow(db, schema.systemConfigs, "checkin_rule", stored => {
        const base = { ...defaultSystemConfig.checkin_rule, ...stored };
        return {
          mode: body.checkinMode ?? base.mode,
          fixedPoints: body.checkinFixedPoints === undefined ? base.fixedPoints : Math.max(0, parseInt(body.checkinFixedPoints) || 0),
          randomMin: body.checkinRandomMin === undefined ? base.randomMin : Math.max(1, parseInt(body.checkinRandomMin) || 1),
          randomMax: body.checkinRandomMax === undefined ? base.randomMax : Math.max(1, parseInt(body.checkinRandomMax) || 1),
        };
      });
    }

    if (hasTurnstile) {
      await updateConfigRow(db, schema.systemConfigs, "turnstile", mergeTurnstile);
    }

    if (mascot) {
      await updateConfigRow(db, schema.systemConfigs, "live2d", stored => {
        const current = readMascotSettings(stored);
        const models = mascot.models === undefined ? current.models : readMascotLibrary(mascot.models);
        const removed = current.models.some(item => item.url === current.model) && !models.some(item => item.url === current.model);
        return readMascotSettings({
          guestEnabled: mascot.guestEnabled ?? current.guestEnabled,
          adminEnabled: mascot.adminEnabled ?? current.adminEnabled,
          model: mascot.model ?? (removed ? defaultMascotModel : current.model),
          lang: mascot.lang ?? current.lang,
          quotes: mascot.quotes ?? current.quotes,
          models,
        });
      });
    }

    // 4. i18n: only if defaultLang appears in payload
    if ("defaultLang" in body && body.defaultLang) {
      const i18nConfig = {
        defaultLang: body.defaultLang,
      };
      await db
        .insert(schema.systemConfigs)
        .values({
          key: "i18n",
          value: JSON.stringify(i18nConfig),
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: schema.systemConfigs.key,
          set: { value: JSON.stringify(i18nConfig), updatedAt: new Date() },
        });
    }

    // Older clients also save the legacy domain through this route.
    if ("publicR2Url" in body) {
      const publicR2Url = sanitizeR2Url(body.publicR2Url);
      await db
        .insert(schema.siteConfigs)
        .values({
          key: "publicR2Url",
          value: JSON.stringify(publicR2Url),
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: schema.siteConfigs.key,
          set: { value: JSON.stringify(publicR2Url), updatedAt: new Date() },
        });

      await db
        .insert(schema.systemConfigs)
        .values({
          key: "publicR2Url",
          value: JSON.stringify(publicR2Url),
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: schema.systemConfigs.key,
          set: { value: JSON.stringify(publicR2Url), updatedAt: new Date() },
        });

      // Keep older clients' domain-only saves from rewriting unrelated site fields.
      await db.update(schema.siteConfigs)
        .set({ value: sql`json_set(${schema.siteConfigs.value}, '$.publicR2Url', ${publicR2Url})`, updatedAt: new Date() })
        .where(eq(schema.siteConfigs.key, "site"));
    }

    if (hasRegistration) {
      // A dedicated one-field row can also be repaired if its old JSON was damaged.
      const value = JSON.stringify({ enabled: body.registrationEnabled });
      const updatedAt = new Date();
      await db.insert(schema.systemConfigs).values({ key: "registration", value, updatedAt })
        .onConflictDoUpdate({ target: schema.systemConfigs.key, set: { value, updatedAt } });
    }

    if (hasRegistration || hasCheckin || hasTurnstile || mascot || ("defaultLang" in body) || hasAI || ("publicR2Url" in body)) {
      return c.json({ success: true, message: "System configuration saved successfully" });
    }

    // Key-value or object save
    if (typeof body.key === "string" && "value" in body) {
      await db
        .insert(schema.systemConfigs)
        .values({
          key: body.key,
          value: JSON.stringify(body.value),
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: schema.systemConfigs.key,
          set: { value: JSON.stringify(body.value), updatedAt: new Date() },
        });
    } else {
      for (const [key, val] of Object.entries(body)) {
        await db
          .insert(schema.systemConfigs)
          .values({
            key,
            value: JSON.stringify(val),
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: schema.systemConfigs.key,
            set: { value: JSON.stringify(val), updatedAt: new Date() },
          });
      }
    }

    return c.json({ success: true, message: "System configuration saved successfully" });
  } catch (err: any) {
    if (err instanceof TurnstileSettingsError) return c.json({ success: false, code: "TURNSTILE_KEYS_REQUIRED", error: err.message }, 400);
    if (err instanceof AIInputError) return c.json({ success: false, error: err.message }, 400);
    return c.json({ success: false, error: "Failed to save system config" }, 500);
  }
});

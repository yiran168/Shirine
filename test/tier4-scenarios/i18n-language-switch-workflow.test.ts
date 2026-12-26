import { describe, it, expect } from "bun:test";
import { userMenuI18n, getUserMenuText } from "../../client/src/i18n/userMenu";
import { discussionI18n, getDiscussionText } from "../../client/src/i18n/discussion";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

const PROJECT_ROOT = resolve(__dirname, "../..");

describe("Tier 4 - Scenario: 4-Language Switching & UI Text Parity", () => {
  const supportedLangs = ["zh_CN", "zh_TW", "en", "ja"] as const;

  it("Verifies full parity of user menu action keys across all 4 supported languages", () => {
    const requiredKeys = [
      "userMenu",
      "signIn",
      "signUp",
      "dailyCheckin",
      "checkedInToday",
      "changeAvatar",
      "signOut",
      "adminPanel",
      "checkinSuccess",
      "selectAvatar",
      "currentAvatar",
      "cancel",
      "confirm",
    ] as const;

    for (const lang of supportedLangs) {
      const dict = userMenuI18n[lang];
      expect(dict).toBeDefined();

      for (const key of requiredKeys) {
        expect(dict[key]).toBeDefined();
        expect(typeof dict[key]).toBe("string");
        expect(dict[key].length).toBeGreaterThan(0);
      }
    }
  });

  it("Simulates user switching languages sequentially and receiving exact localized strings", () => {
    const scenarios = [
      {
        lang: "zh_CN",
        expected: {
          signIn: "登录",
          signUp: "注册账号",
          dailyCheckin: "每日签到",
          checkedInToday: "今日已签到",
          changeAvatar: "更换头像",
          signOut: "退出登录",
          adminPanel: "管理后台",
        },
      },
      {
        lang: "zh_TW",
        expected: {
          signIn: "登入",
          signUp: "註冊帳號",
          dailyCheckin: "每日簽到",
          checkedInToday: "今日已簽到",
          changeAvatar: "更換頭像",
          signOut: "退出登入",
          adminPanel: "管理後台",
        },
      },
      {
        lang: "en",
        expected: {
          signIn: "Sign in",
          signUp: "Sign up",
          dailyCheckin: "Daily check-in",
          checkedInToday: "Checked in today",
          changeAvatar: "Change avatar",
          signOut: "Sign out",
          adminPanel: "Admin panel",
        },
      },
      {
        lang: "ja",
        expected: {
          signIn: "ログイン",
          signUp: "新規登録",
          dailyCheckin: "毎日チェックイン",
          checkedInToday: "チェックイン済み",
          changeAvatar: "アバター変更",
          signOut: "ログアウト",
          adminPanel: "管理画面",
        },
      },
    ];

    for (const s of scenarios) {
      const texts = getUserMenuText(s.lang);
      expect(texts.signIn).toBe(s.expected.signIn);
      expect(texts.signUp).toBe(s.expected.signUp);
      expect(texts.dailyCheckin).toBe(s.expected.dailyCheckin);
      expect(texts.checkedInToday).toBe(s.expected.checkedInToday);
      expect(texts.changeAvatar).toBe(s.expected.changeAvatar);
      expect(texts.signOut).toBe(s.expected.signOut);
      expect(texts.adminPanel).toBe(s.expected.adminPanel);
    }
  });

  it("Verifies client translation files for the 4 core languages exist and are valid modules", () => {
    const langFiles = [
      "zh_CN.ts",
      "zh_TW.ts",
      "en.ts",
      "ja.ts",
    ];

    for (const file of langFiles) {
      const fullPath = resolve(PROJECT_ROOT, "client/src/i18n/languages", file);
      expect(existsSync(fullPath)).toBe(true);

      const content = readFileSync(fullPath, "utf-8");
      expect(content.length).toBeGreaterThan(500);
      expect(content).toContain("export const");
    }
  });

  it("keeps every admin message and interpolation available across lazy language packs", async () => {
    const { loadAdminText, getAdminText } = await import("../../client/src/i18n/adminI18n");
    function shape(value: unknown): unknown {
      if (typeof value === "string") return (value.match(/\{\w+\}/g) || []).sort();
      if (value === null || typeof value !== "object") return typeof value;
      return Object.fromEntries(Object.entries(value).map(([name, text]) => [name, shape(text)]));
    }
    const [base, ...rest] = await Promise.all(supportedLangs.map(loadAdminText));
    for (const dictionary of rest) expect(shape(dictionary)).toEqual(shape(base));
    for (const lang of supportedLangs) expect(loadAdminText(lang)).toBe(getAdminText(lang));
  });

  it("Verifies admin dashboard i18n dictionary and language switcher components", async () => {
    const { adminI18n, getAdminText, loadAdminText, SUPPORTED_LANGUAGES } = await import("../../client/src/i18n/adminI18n");
    await Promise.all(supportedLangs.map(loadAdminText));
    expect(SUPPORTED_LANGUAGES.length).toBe(4);

    const adminKeys = [
      "adminTitle",
      "adminConsole",
      "loginTitle",
      "adminOnly",
      "loginAction",
      "verifying",
      "setupTitle",
      "setupDescription",
      "setupUsername",
      "confirmPassword",
      "passwordMismatch",
      "setupKey",
      "setupKeyHelp",
      "setupAction",
      "setupSuccess",
      "setupFailure",
      "backToSite",
      "signOut",
      "discardEdits",
      "waitForTransfer",
      "pendingImage",
      "checkReferences",
      "removeMedia",
      "confirmRemoval",
      "referencesChanged",
      "overview",
      "posts",
      "albums",
      "moments",
      "pages",
      "friends",
      "users",
      "settings",
      "defaultLang",
      "languageSwitched",
    ] as const;

    for (const lang of supportedLangs) {
      const dict = adminI18n[lang];
      expect(dict).toBeDefined();
      for (const key of adminKeys) {
        expect(dict[key]).toBeDefined();
        expect(typeof dict[key]).toBe("string");
        expect(dict[key].length).toBeGreaterThan(0);
      }
      const text = getAdminText(lang);
      expect(text.adminTitle).toBe("Shirine Admin");
      expect(text.setupKeyHelp).toContain("SETUP_TOKEN");
      expect(Object.keys(text.referenceTypes)).toEqual(Object.keys(adminI18n.zh_CN.referenceTypes));
      expect(text.referenceCount).toContain("{count}");
    }

    // Verify frontend LanguageSwitch component exists
    const langSwitchPath = resolve(PROJECT_ROOT, "client/src/components/organisms/LanguageSwitch.svelte");
    expect(existsSync(langSwitchPath)).toBe(true);
    const langSwitchContent = readFileSync(langSwitchPath, "utf-8");
    expect(langSwitchContent).toContain("shirine_lang");
    expect(langSwitchContent).toContain("SUPPORTED_LANGUAGES");
    expect(langSwitchContent).not.toContain("adminI18n");
  });

  it("uses the same locale for admin sign-in, setup and account fields", async () => {
    const { adminI18n, getAdminText, loadAdminText } = await import("../../client/src/i18n/adminI18n");
    for (const [locale, expected] of [
      ["en-GB", "en"], ["ja_JP", "ja"], ["zh-TW", "zh_TW"], ["zh-HK", "zh_TW"],
      ["zh-CN", "zh_CN"], ["", "zh_CN"], ["unknown", "zh_CN"],
    ] as const) {
      expect(await loadAdminText(locale)).toBe(adminI18n[expected]);
      expect(getAdminText(locale)).toBe(adminI18n[expected]);
      expect(getUserMenuText(locale)).toBe(userMenuI18n[expected]);
    }
    for (const key of ["loginTitle", "loginAction", "setupAction", "passwordMismatch"] as const) {
      expect(new Set(supportedLangs.map(lang => getAdminText(lang)[key])).size).toBe(supportedLangs.length);
    }
  });

  it("localizes the palette and navigation consistently with the active language", async () => {
    const { getTranslation } = await import("../../client/src/i18n/translation");
    const { getPermissionText } = await import("../../client/src/i18n/permission");
    const headings = {
      zh_CN: "主题色", zh_TW: "主題色", ja: "テーマカラー", en: "Theme Color",
      es: "Color del tema", id: "Warna tema", ko: "테마 색상", th: "สีธีม", tr: "Tema rengi", vi: "Màu chủ đề",
    };
    for (const [locale, title] of Object.entries(headings)) {
      const t = getTranslation(locale.replace("_", "-"));
      expect(t.themeColor).toBe(title);
      for (const label of [t.navigationMenu, t.displaySettings, t.switchLanguage, t.reset, t.pageAssetsFailed, t.reloadPage]) {
        expect(label.trim().length).toBeGreaterThan(0);
      }
      const names = [t.styleTonalSpot, t.styleVibrant, t.styleContent, t.styleExpressive, t.styleRainbow,
        t.styleFruitSalad, t.styleMonochrome, t.styleNeutral, t.styleFidelity];
      expect(new Set(names.filter(name => name.trim())).size).toBe(9);
    }
    for (const locale of supportedLangs) {
      const t = getPermissionText(locale);
      const menu = getUserMenuText(locale);
      const discussion = getDiscussionText(locale);
      expect(Object.keys(discussion).sort()).toEqual(Object.keys(discussionI18n.zh_CN).sort());
      expect(Object.values(discussion).every(text => text.trim())).toBe(true);
      expect(discussion.insert.match(/\{\w+\}/g)).toEqual(["{emoji}"]);
      expect(discussion.replyTo.match(/\{\w+\}/g)).toEqual(["{name}"]);
      expect(Object.keys(menu).sort()).toEqual(Object.keys(userMenuI18n.zh_CN).sort());
      for (const key of Object.keys(userMenuI18n.zh_CN) as (keyof typeof menu)[]) {
        expect(menu[key].trim().length).toBeGreaterThan(0);
        expect((menu[key].match(/\{\w+\}/g) ?? []).sort())
          .toEqual((userMenuI18n.zh_CN[key].match(/\{\w+\}/g) ?? []).sort());
      }
      expect(t.badgePurchased).not.toBe(t.badgeUnlocked);
      expect(t.passwordAfterPurchase.length).toBeGreaterThan(0);
      expect(t.spendPoints.match(/\{\w+\}/g)).toEqual(["{points}"]);
      expect(Object.keys(t).sort()).toEqual(Object.keys(getPermissionText("zh_CN")).sort());
      expect(Object.values(t).every(text => text.trim())).toBe(true);
    }
    expect(getUserMenuText("en-GB").userMenu).toBe("User menu");
    expect(getUserMenuText("ja-JP").signIn).toBe("ログイン");
    expect(getUserMenuText("zh-tw").signOut).toBe("退出登入");
  });

  it("Verifies dynamic i18n runtime switching and translation output parity", async () => {
    const { i18n, getCurrentLang } = await import("../../client/src/i18n/translation");
    const I18nKey = (await import("../../client/src/i18n/i18nKey")).default;

    const { withRequestLanguage } = await import("../../client/src/utils/request-language");

    // Test zh_CN
    withRequestLanguage("zh_CN", () => {
    expect(getCurrentLang()).toBe("zh_CN");
    expect(i18n(I18nKey.archive)).toBe("归档");
    expect(i18n(I18nKey.categories)).toBe("分类");
    expect(i18n(I18nKey.tags)).toBe("标签");

    });

    // Test en
    withRequestLanguage("en", () => {
    expect(getCurrentLang()).toBe("en");
    expect(i18n(I18nKey.archive)).toBe("Archive");
    expect(i18n(I18nKey.categories)).toBe("Categories");
    expect(i18n(I18nKey.tags)).toBe("Tags");

    });

    // Test ja
    withRequestLanguage("ja", () => {
    expect(getCurrentLang()).toBe("ja");
    expect(i18n(I18nKey.search)).toBe("検索");
    expect(i18n(I18nKey.categories)).toBe("カテゴリ");
    expect(i18n(I18nKey.tags)).toBe("タグ");

    });

    // Test zh_TW
    withRequestLanguage("zh_TW", () => {
    expect(getCurrentLang()).toBe("zh_TW");
    expect(i18n(I18nKey.archive)).toBe("彙整");
    expect(i18n(I18nKey.categories)).toBe("分類");
    expect(i18n(I18nKey.tags)).toBe("標籤");

    });

    // Request scopes restore automatically.
  });

  it("Verifies Astro SSR language middleware exists and correctly binds language runtime", () => {
    const middlewarePath = resolve(PROJECT_ROOT, "client/src/middleware.ts");
    expect(existsSync(middlewarePath)).toBe(true);
    const middlewareContent = readFileSync(middlewarePath, "utf-8");
    expect(middlewareContent).toContain("defineMiddleware");
    expect(middlewareContent).toContain("withRequestLanguage");
    expect(middlewareContent).toContain("shirine_lang");
    expect(middlewareContent).toContain("context.locals.lang");
  });

  it("Verifies admin config API persists defaultLang, lang, and themeStyle dynamically", async () => {
    const { createTestEnv } = await import("../helpers/test-env");
    const env = createTestEnv();
    const admin = await env.createSuperadmin("i18n_admin", "adminpass123");

    // Admin saves new language setting (ja) and themeStyle (expressive)
    const updateRes = await env.requestJson("/api/config/site", {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${admin.token}`,
      },
      body: JSON.stringify({
        title: "Shirine Global",
        lang: "ja",
        defaultLang: "ja",
        themeStyle: "expressive",
      }),
    });
    expect(updateRes.status).toBe(200);

    // Verify GET /api/config/site reflects updated language and themeStyle
    const getRes = await env.requestJson("/api/config/site");
    expect(getRes.status).toBe(200);
    expect(getRes.data.data.lang).toBe("ja");
    expect(getRes.data.data.themeColor.style).toBe("expressive");
  });
});


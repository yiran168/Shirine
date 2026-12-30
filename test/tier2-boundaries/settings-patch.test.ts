import { expect, test } from "bun:test";
import { createTestEnv } from "../helpers/test-env";
import { defaultLayout } from "../../shared/reading-layout";
import { defaultCursorEffect, type CursorEffect } from "../../shared/cursor-effect";
import { defaultMascotLibrary, defaultMascotModel } from "../../shared/mascot-models";
import { accountSettings, changedSettings, settingsSnapshot } from "../../client/src/utils/settings-patch";

const stars: CursorEffect = { enabled: true, style: "stars", intensity: 42 };
const ripple: CursorEffect = { enabled: true, style: "ripple", intensity: 28 };

async function setup() {
  const env = createTestEnv();
  const admin = await env.createSuperadmin();
  const headers = { Authorization: `Bearer ${admin.token}`, "Content-Type": "application/json" };
  return {
    env,
    save: (body: object, path = "site") => env.requestJson("/api/config/" + path, {
      method: "PUT", body: JSON.stringify(body), headers,
    }),
    read: async (path = "site") => (await env.requestJson("/api/config/" + path, { headers })).data.data,
  };
}

test("wallpapers and textures round-trip from the dashboard and reject unknown options", async () => {
  const { env, save, read } = await setup();
  try {
    for (const mode of ["none", "banner", "full"]) {
      expect((await save({ wallpaperMode: mode })).status).toBe(200);
      expect((await read()).site.wallpaperMode.defaultMode).toBe(mode);
    }
    for (const preset of ["dot", "grid", "topography", "cyber-dots", "sakura", "geometric", "starlight", "none"]) {
      expect((await save({ texturePreset: preset, textureOpacity: 0.27 })).status).toBe(200);
      expect((await read()).site.texture).toMatchObject({ enable: preset !== "none", defaultPreset: preset, defaultOpacity: 0.27 });
    }
    for (const bad of [{ wallpaperMode: "misspelled" }, { texturePreset: "checker" },
      { wallpaperMode: { defaultMode: "full" } }, { site: { wallpaperMode: "banner" } },
      { textureOpacity: null }, { textureOpacity: 1.01 }, { textureOpacity: -1 },
      { themeHue: 361 }, { themeHue: false }, { themeHue: " " }, { themeHue: "NaN" },
      { site: { themeColor: { hue: -1 } } }, { domain: "site", config: { texture: { defaultOpacity: 2 } } },
      { site: { wallpaperMode: { defaultMode: "unsupported" } } },
      { domain: "site", config: { texture: { defaultPreset: "other" } } }]) {
      expect((await save(bad)).status).toBe(400);
    }
    expect((await read()).site.wallpaperMode.defaultMode).toBe("full");
    expect((await read()).site.texture.defaultPreset).toBe("none");
    expect((await save({ themeHue: "0", textureOpacity: "1" })).status).toBe(200);
    expect((await read()).site).toMatchObject({ themeColor: { hue: 0 }, texture: { defaultOpacity: 1 } });
    expect((await save({ site: { wallpaperMode: { defaultMode: "banner" }, themeColor: { hue: 360 } } })).status).toBe(200);
    expect((await read()).site).toMatchObject({ wallpaperMode: { defaultMode: "banner" }, themeColor: { hue: 360 } });
  } finally { env.close(); }
});

test("a snapshot is detached from mutable form lists, expiring links and unrelated settings", () => {
  const site = {
    title: "Shirine", subtitle: "", lang: "zh_CN", githubUrl: "", liquidGlassMode: "none",
    readingLayout: defaultLayout(), cursorEffect: defaultCursorEffect(), themeHue: 240, themeStyle: "tonalSpot", topAppBarAlign: "center",
    wallpaperMode: "banner", texturePreset: "none", textureOpacity: 0.1, bannerDesktop: "", bannerMobile: "",
    bannerSubtitles: " One \n\nTwo", authorName: "Shirine", bio: "", profileLinks: [{ name: "GitHub", url: "" }],
    avatar: "/api/blob/avatar.webp?expires=125&signature=" + "a".repeat(64),
    announcementEnable: false, announcementTitle: "", announcementContent: "", announcementLinks: [],
    musicEnable: true, musicProvider: "mixed", musicAutoplay: true, musicReturnMode:"resume", musicVolume: 0.5, musicMetingServer: "tencent",
    musicMetingId: "123", musicTracks: [{ title: "Song" }], projects: ["unused"], timeline: [], friendApplyInfo: {},
  };
  const system = {
    checkinMode: "fixed", checkinFixedPoints: 10, checkinRandomMin: 1, checkinRandomMax: 12,
    registrationEnabled: true, turnstileEnable: false, commentTurnstileEnabled: false, turnstileSiteKey: "", turnstileSecretKey: "••••••••", publicR2Url: "",
    live2dModel: defaultMascotModel, live2dModels: defaultMascotLibrary(), live2dQuotes: "Hi", live2dLang: "zh_CN",
    live2dGuestEnable: true, live2dAdminEnable: true, aiEnabled: true, aiApiUrl: "", aiApiKey: "••••••••", aiModel: "",
    ai_config: { apiKey: "not a credential" }, live2d: {}, turnstile: {}, effectivePublicR2Url: "ignored",
  };
  const before = settingsSnapshot(site, system, false);
  const music = settingsSnapshot({...site,musicAutoplay:false,musicReturnMode:"first"},system,false);
  expect(changedSettings(before.site,music.site)).toEqual({musicAutoplay:false,musicReturnMode:"first"});
  expect(before.site.avatar).toBe("/api/blob/avatar.webp");
  expect(before.site.bannerSubtitles).toEqual(["One", "Two"]);
  expect(before.site).not.toHaveProperty("projects");
  expect(before.system).not.toHaveProperty("ai_config");
  expect(before.system).not.toHaveProperty("live2d");
  expect(before.system).not.toHaveProperty("publicR2Url");
  const closed = settingsSnapshot(site, { ...system, registrationEnabled: false }, false);
  expect(changedSettings(before.system, closed.system)).toEqual({ registrationEnabled: false });
  const mixed = settingsSnapshot({ ...site, lang: "ja" }, {
    ...system, registrationEnabled: false, commentTurnstileEnabled: true, turnstileSiteKey: "site",
    checkinFixedPoints: 18, aiEnabled: false, live2dLang: "en",
  }, true);
  const accounts = accountSettings(before.system, mixed.system);
  expect(changedSettings(before.system, accounts)).toEqual({
    registrationEnabled: false, commentTurnstileEnabled: true, turnstileSiteKey: "site",
  });
  expect(changedSettings(accounts, mixed.system)).toEqual({
    defaultLang: "ja", checkinFixedPoints: 18, aiEnabled: false, clearAiApiKey: true, live2dLang: "en",
  });
  const commentsOnly = settingsSnapshot(site, { ...system, commentTurnstileEnabled: true }, false);
  expect(changedSettings(before.system, commentsOnly.system)).toEqual({ commentTurnstileEnabled: true });
  site.avatar = "/api/blob/avatar.webp?expires=456&signature=" + "b".repeat(64);
  site.projects.push("other");
  site.cursorEffect = stars;
  const first = settingsSnapshot(site, system, false);
  expect(changedSettings(before.site, first.site)).toEqual({ cursorEffect: stars });
  expect(changedSettings(before.system, first.system)).toEqual({});
  site.musicTracks[0].title = "New";
  site.lang = "en";
  system.publicR2Url = " https://example.org ";
  const second = settingsSnapshot(site, system, false);
  expect(changedSettings(first.site, second.site)).toEqual({
    musicTracks: [{ title: "New" }], lang: "en", publicR2Url: "https://example.org",
  });
  expect(changedSettings(first.system, second.system)).toEqual({ defaultLang: "en" });
});

test("stale cursor changes reject the whole site request before any domain is written", async () => {
  const { read, save } = await setup();
  const initial = await read();
  const previousCursorEffect = initial.site.cursorEffect;
  expect((await save({ cursorEffect: stars, previousCursorEffect })).status).toBe(200);
  const stale = await save({
    cursorEffect: ripple, previousCursorEffect, title: "Unwanted", bio: "Unwanted", publicR2Url: "https://example.org",
  });
  expect(stale.status).toBe(409);
  expect(stale.data).toMatchObject({ code: "CURSOR_CONFLICT", current: stars, success: false });
  expect((await save({ cursorEffect: stars, previousCursorEffect })).status).toBe(200);
  expect((await save({ previousCursorEffect: [], cursorEffect: ripple })).status).toBe(400);
  expect((await save({ previousCursorEffect: stars, title: "Unwanted" })).status).toBe(400);
  const current = await read();
  expect(current.site.title).toBe(initial.site.title);
  expect(current.site.cursorEffect).toEqual(stars);
  expect(current.profile.bio).toBe(initial.profile.bio);
  expect(current.publicR2Url).toBe(initial.publicR2Url);
  expect((await save({ previousCursorEffect: stars, cursorEffect: ripple })).status).toBe(200);
  expect((await read()).site.cursorEffect).toEqual(ripple);
});

test("overlapping writes merge separate fields and only one competing cursor change wins", async () => {
  const { save, read } = await setup();
  const previousCursorEffect = defaultCursorEffect();
  const results = await Promise.all([save({ cursorEffect: stars, previousCursorEffect }),
    save({ cursorEffect: ripple, previousCursorEffect }), save({ subtitle: "Independent" })]);
  expect(results.map(x => x.status).sort()).toEqual([200, 200, 409]);
  expect(results[2].status).toBe(200);
  expect((await read()).site).toMatchObject({
    subtitle: "Independent", cursorEffect: results[0].status === 200 ? stars : ripple,
  });
  await Promise.all([save({ themeHue: 182, authorName: "Shirine" }), save({ themeStyle: "fidelity", bio: "A" })]);
  const latest = await read();
  expect(latest.site.themeColor).toMatchObject({ hue: 182, style: "fidelity" });
  expect(latest.profile).toMatchObject({ name: "Shirine", bio: "A" });
});

test("overlapping saves keep independent Live2D, check-in, Turnstile and AI settings", async () => {
  const { save, read, env } = await setup();
  // Hold the first two reads of each row until both see the same old value.
  const prepare = env.d1.prepare.bind(env.d1);
  const barriers = new Map<string, () => void>();
  const overlaps = new Set<string>();
  env.d1.prepare = query => {
    const statement = prepare(query);
    if (!/select.+system_configs/i.test(query)) return statement;
    const bind = statement.bind.bind(statement);
    statement.bind = (...args) => {
      const bound = bind(...args);
      const raw = bound.raw.bind(bound);
      bound.raw = async <T = unknown[]>() => {
        const value = await raw<T>();
        const key = String(args[0]);
        if (overlaps.has(key)) return value;
        const release = barriers.get(key);
        if (release) {
          overlaps.add(key);
          release();
        } else {
          await new Promise<void>(resolve => barriers.set(key, resolve));
        }
        return value;
      };
      return bound;
    };
    return statement;
  };
  const results = await Promise.all([
    save({ live2dLang: "en", checkinFixedPoints: 33, turnstileSiteKey: "test-site", aiEnabled: false }, "system"),
    save({ live2dAdminEnable: false, checkinRandomMin: 8, turnstileSecretKey: "test-secret", aiModel: "other" }, "system"),
  ]);
  env.d1.prepare = prepare;
  expect(results.map(result => result.status)).toEqual([200, 200]);
  expect([...overlaps].sort()).toEqual(["ai_config", "checkin_rule", "live2d", "turnstile"]);
  const latest = await read("system/admin");
  expect(latest).toMatchObject({
    live2dLang: "en", live2dAdminEnable: false, checkinFixedPoints: 33, checkinRandomMin: 8,
    turnstileSiteKey: "test-site", turnstileSecretKey: "••••••••", aiEnabled: false, aiModel: "other",
  });
});

test("individual settings preserve sibling properties, clear removed announcement links and sync the legacy origin once", async () => {
  const { save, read, env } = await setup();
  expect((await save({
    texturePreset: "none", musicMetingServer: "qq", musicMetingId: "22", cursorEffect: stars,
    announcementLinks: [{ text: "New", url: "https://example.org" }],
  })).status).toBe(200);
  expect((await read()).announcement.link.text).toBe("New");
  expect((await save({ textureOpacity: 0.22, musicMetingId: "87", announcementLinks: [] })).status).toBe(200);
  const second = await read();
  expect(second.site.texture).toMatchObject({ enable: false, defaultPreset: "none", defaultOpacity: 0.22 });
  expect(second.music.meting).toMatchObject({ id: "87", server: "tencent" });
  expect(second.announcement.links).toEqual([]);
  expect(second.announcement.link.enable).toBe(false);
  expect((await save({ musicMetingServer: "netease", publicR2Url: "https://cdn.example.org/" })).status).toBe(200);
  expect((await read()).music.meting).toMatchObject({ id: "87", server: "netease" });
  expect((await read("system/admin")).publicR2Url).toBe("https://cdn.example.org");
  const guest = await env.requestJson("/api/config/site");
  expect(JSON.stringify(guest.data)).not.toContain("cdn.example.org");
  expect((await save({ publicR2Url: "" }, "system")).status).toBe(200);
  expect((await read()).site).toMatchObject({ publicR2Url: "", cursorEffect: stars });
});

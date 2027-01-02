<script module lang="ts">
  import { adminPanel, type PanelStatus } from "@utils/admin-panel.svelte";

  const accounts = adminPanel("account-settings", () => import("../account-settings"));
  const storage = adminPanel("StorageSettings", () => import("../StorageSettings.svelte"));
  const navigation = adminPanel("NavigationSettings", () => import("../NavigationSettings.svelte"));
</script>

<script lang="ts">
  import { onMount, tick } from "svelte";
  import { configApi, aiApi } from "@services/api";
  import { getContentText } from "@i18n/adminContent";
  import MascotSettings from "../MascotSettings.svelte";
  import { defaultMascotModel, defaultMascotLibrary, readMascotLibrary } from "../../../../../shared/mascot-models";
  import { mascotConfigKey } from "@utils/mascot-visibility";
  import { browserStorage } from "@utils/browser-storage";
  import { defaultCursorEffect, readCursorEffect, sameCursor, validCursorEffect, type CursorEffect } from "../../../../../shared/cursor-effect";
  import AppearancePresets from "./AppearancePresets.svelte";
  import { appearanceText } from "@i18n/adminAppearance";
  import { appearanceFields, sameAppearance, validAppearance, type Appearance } from "../../../../../shared/appearance-presets";
  import GlassSettings from "../GlassSettings.svelte";
  import { publishGlass, onGlassCommit } from "@utils/glass";
  import { defaultLayout, readLayout } from "../../../../../shared/reading-layout";
  import { readGlass, validTexture, validWallpaper } from "../../../../../shared/appearance";
  import { changedSiteCursor, publishCursorPreference } from "@utils/cursor-effects";
  import { accountSettings, changedSettings, settingsSnapshot } from "@utils/settings-patch";
  import { editorMediaLines, editorMediaPath } from "@utils/media-library";
  import { createSettingsReader } from "@utils/settings-load";
  import { settingsAnchor } from "@utils/settings-anchor";
  import type { cursorSettings } from "@utils/cursor-settings.svelte";
  import type { CursorLabels } from "@i18n/cursor";
  import CursorEffects from "@components/organisms/CursorEffects.svelte";
  import CoverFocus from "../CoverFocus.svelte";
  import AdminProgress from "../AdminProgress.svelte";
  import { getUserMenuText } from "@i18n/userMenu";
  import StoragePicker from "../StoragePicker.svelte";
  import { createTrackEditor, type TrackFields } from "@utils/music/track-editor";
  import { musicTrackError, trackId } from "../../../../../shared/music";
  import { defaultProfileLinks } from "../../../../../shared/profile-links";
  import { SUPPORTED_LANGUAGES, getAdminText } from "@i18n/adminI18n";

  let { adminLang, adminCursor, assetLabels, showMessage, mediaStorage = $bindable(), changeMediaStorage,
    handleGenericUpload, copyToClipboard, handleSeedPresets, moduleStatus, seeding, uploading }: {
    uploading: boolean;
    adminLang: string;
    adminCursor: ReturnType<typeof cursorSettings>;
    assetLabels: { message: string; reload: string; cursor: CursorLabels };
    showMessage: (message: string, isError?: boolean) => void;
    mediaStorage: string;
    changeMediaStorage: () => void;
    handleGenericUpload: (event: Event, onUploaded: (url: string) => void) => Promise<void>;
    copyToClipboard: (text: string) => Promise<void>;
    handleSeedPresets: (overwrite?: boolean) => Promise<void>;
    seeding: boolean;
    moduleStatus: PanelStatus;
  } = $props();

  const at = $derived(getAdminText(adminLang));
  const music = $derived(at.musicSettings);
  const copy = $derived(getContentText(adminLang));
  // Settings State
  let siteConfigState = $state({
    cursorEffect: defaultCursorEffect(),
    title: "Shirine",
    subtitle: "A Material 3 anime blog",
    lang: "zh_CN",
    githubUrl: "https://github.com/yiran168/Shirine",
    liquidGlassMode: readGlass("none"),
    themeHue: 240,
    readingLayout: defaultLayout(),
    themeStyle: "tonalSpot",
    topAppBarAlign: "center",
    wallpaperMode: "banner",
    texturePreset: "starlight",
    textureOpacity: 0.12,
    bannerFocus: { desktop: "", mobile: "" },
    bannerDesktop: "/assets/images/banner/desktop/1.webp",
    bannerMobile: "/assets/images/banner/mobile/1.webp",
    bannerSubtitles: "特別なことはないけど、君がいると十分です\n今でもあなたは私の光\n君ってさ、知らないうちに我的毎日になってたよ\n君と话すと、なんか毎日がちょっと楽しくなるんだ\n今日はなんでもない日。但是、ちょっとだけいい日",
    authorName: "Shirine",
    bio: "The rain remembers what the sky forgot to say.",
    avatar: "/assets/images/demo-avatar.webp",
    profileLinks: defaultProfileLinks(),
    announcementEnable: true,
    announcementTitle: "",
    announcementContent: "The only way to do great work is to love what you do",
    announcementLinks: [
      { text: "GitHub", url: "https://github.com/yiran168/Shirine" },
      { text: "Steam", url: "https://store.steampowered.com" },
      { text: "Facebook", url: "https://www.facebook.com" },
    ] as Array<{ text: string; url: string }>,
    musicEnable: true,
    musicAutoplay: true,
    musicReturnMode: "resume",
    musicProvider: "mixed",
    musicVolume: 0.7,
    musicMetingServer: "netease",
    musicMetingId: "14164869977",
    musicTracks: [] as any[],
  });

  let mascotSettings = $state<MascotSettings>();
  let savedMascot = $state(defaultMascotModel);
  let systemConfigState = $state({
    checkinMode: "random", // "fixed" | "random"
    checkinFixedPoints: 10,
    checkinRandomMin: 5,
    checkinRandomMax: 20,
    registrationEnabled: true,
    turnstileEnable: false,
    commentTurnstileEnabled: false,
    recoveryTurnstileEnabled: false,
    turnstileSiteKey: "",
    turnstileSecretKey: "",
    live2dGuestEnable: true,
    live2dAdminEnable: true,
    live2dModel: defaultMascotModel,
    live2dLang: "zh_CN",
    live2dQuotes: "欢迎来到 Shirine！\n今天也是美好的一天～\n有什么想和我聊聊的吗？\n看文章累了就伸个懒腰吧！\n点击右下角按钮可以返回顶部哦～\n我会一直在这里陪着你的！",
    live2dModels: defaultMascotLibrary(),
    aiEnabled: true,
    aiApiUrl: "https://api.openai.com/v1",
    aiApiKey: "",
    aiModel: "gpt-4o-mini",
    publicR2Url: "",
  });
  let fallbackR2Url = $state("");

  // AI Writing Assistant state
  let clearAiApiKey = $state(false);
  let aiPaused = $state(false);
  let aiAvailableModels = $state<string[]>([]);
  let aiFetchingModels = $state(false);

  let settingsState = $state<"loading" | "ready" | "failed">("loading");
  const settingsReady = $derived(settingsState === "ready");
  const settingsLocked = $derived(!settingsReady || seeding);
  // Keep the mounted editor and unsaved ordering when the section closes.
  let navigationOpened = $state(false);
  let settingsRequest = 0;
  const currentSettings = () => settingsSnapshot(siteConfigState, systemConfigState, clearAiApiKey);
  let savedSettings: ReturnType<typeof currentSettings> | undefined;
  let cursorConflict = $state<CursorEffect | null>(null);
  let appearanceConflict = $state<Appearance|null>(null);
  let appearanceRevision = $state(0);

  function applyAppearance(value:Appearance) {
    Object.assign(siteConfigState,appearanceFields(value));
    document.body.dataset.liquidGlass=value.liquidGlassMode;
  }

  function resolveAppearance(latest:boolean) {
    if (!savedSettings || !appearanceConflict) return;
    const changes = changedSettings(appearanceFields(savedSettings.site),appearanceFields(siteConfigState));
    if (changes.readingLayout) {
      changes.readingLayout={...readLayout(appearanceConflict.readingLayout),
        ...changedSettings(readLayout(savedSettings.site.readingLayout),changes.readingLayout)};
    }
    Object.assign(savedSettings.site,appearanceFields(appearanceConflict));
    applyAppearance(latest ? appearanceConflict : {...appearanceConflict,...changes});
    appearanceConflict=null;
    cursorConflict=null;
    appearanceRevision++;
  }

  function receiveCursorChange(event: StorageEvent) {
    if (!settingsReady || !savedSettings) return;
    const next = changedSiteCursor(event);
    if (!next) return;
    const current = siteConfigState.cursorEffect;
    const original = savedSettings.site.cursorEffect;
    if (sameCursor(next, original)) {
      cursorConflict = null;
    } else if (sameCursor(current, original) || sameCursor(current, next)) {
      siteConfigState.cursorEffect = next;
      savedSettings.site.cursorEffect = next;
      cursorConflict = null;
    } else {
      cursorConflict = next;
    }
  }

  function resolveCursorConflict(useLatest: boolean) {
    if (!cursorConflict || !savedSettings) return;
    savedSettings.site.cursorEffect = readCursorEffect(cursorConflict);
    if (useLatest) siteConfigState.cursorEffect = readCursorEffect(cursorConflict);
    cursorConflict = null;
    void tick().then(() => {
      const controls = document.querySelector('[data-cursor-control="site"]');
      const selected = controls?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]');
      (selected ?? controls?.querySelector("input"))?.focus({ preventScroll: true });
    });
  }

  export function changed() {
    return !!settingsReady && !!savedSettings && JSON.stringify(savedSettings) !== JSON.stringify(currentSettings());
  }
  export function busy() {
    return isSavingAllSettings;
  }

  const settingsReader = createSettingsReader({
    site: signal => configApi.getSite("settings", signal),
    system: signal => configApi.getAdminSystem(signal),
  });
  export async function reload() {
    trackEditor.reset();
    ++settingsRequest;
    settingsState = "loading";
    await settingsReader.read(snapshot => {
      if (!snapshot) {
        settingsState = "failed";
        return;
      }
      try {
        const { site: { site: s, profile: p, music: m, announcement: a }, system } = snapshot;
        siteConfigState = {
          ...siteConfigState,
          title: s.title ?? siteConfigState.title,
          subtitle: s.subtitle ?? siteConfigState.subtitle,
          lang: s.lang ?? siteConfigState.lang,
          githubUrl: s.githubUrl ?? siteConfigState.githubUrl,
          liquidGlassMode: readGlass(s.liquidGlassMode),
          readingLayout: readLayout(s.readingLayout),
          cursorEffect: readCursorEffect(s.cursorEffect ?? snapshot.site.cursorEffect),
          themeHue: s.themeColor?.hue ?? siteConfigState.themeHue,
          themeStyle: s.themeColor?.style ?? siteConfigState.themeStyle,
          topAppBarAlign: s.topAppBar?.contentAlign ?? siteConfigState.topAppBarAlign,
          wallpaperMode: validWallpaper(s.wallpaperMode?.defaultMode) ? s.wallpaperMode.defaultMode : "banner",
          texturePreset: s.texture?.enable === false ? "none" :
            validTexture(s.texture?.defaultPreset) ? s.texture.defaultPreset : "starlight",
          textureOpacity: s.texture?.defaultOpacity ?? siteConfigState.textureOpacity,
          bannerFocus: { desktop: s.bannerFocus?.desktop || "", mobile: s.bannerFocus?.mobile || "" },
          bannerDesktop: editorMediaLines(s.banner?.src?.desktop, siteConfigState.bannerDesktop),
          bannerMobile: editorMediaLines(s.banner?.src?.mobile, siteConfigState.bannerMobile),
          bannerSubtitles: Array.isArray(s.banner?.homeText?.subtitle)
            ? s.banner.homeText.subtitle.join("\n")
            : siteConfigState.bannerSubtitles,
          authorName: p.name ?? siteConfigState.authorName,
          bio: p.bio ?? siteConfigState.bio,
          avatar: editorMediaPath(p.avatar ?? siteConfigState.avatar),
          profileLinks: Array.isArray(p.links) ? p.links : siteConfigState.profileLinks,
          announcementEnable: a.enable ?? siteConfigState.announcementEnable,
          announcementTitle: a.title ?? siteConfigState.announcementTitle,
          announcementContent: a.content ?? siteConfigState.announcementContent,
          announcementLinks: Array.isArray(a.links)
            ? a.links
            : (a.link && a.link.url ? [{ text: a.link.text || "GitHub", url: a.link.url }] : siteConfigState.announcementLinks),
          musicEnable: m.enable ?? siteConfigState.musicEnable,
          musicAutoplay: m.autoplay ?? true,
          musicReturnMode: m.returnMode ?? "resume",
          musicProvider: m.provider ?? siteConfigState.musicProvider,
          musicVolume: m.defaultVolume ?? siteConfigState.musicVolume,
          musicMetingServer: m.meting?.server ?? siteConfigState.musicMetingServer,
          musicMetingId: m.meting?.id ?? siteConfigState.musicMetingId,
          musicTracks: Array.isArray(m.tracks)
            ? m.tracks.map((track: any, index: number) => ({
                ...(track && typeof track === "object" ? track : {}),
                id: trackId(track?.id, index),
                ...(typeof track?.cover === "string" ? { cover: editorMediaPath(track.cover) } : {}),
                ...(typeof track?.source === "string" ? { source: editorMediaPath(track.source) } : {}),
              }))
            : siteConfigState.musicTracks,
        };

        const loadedQuotes = system.live2dQuotes;
        const formattedQuotes = Array.isArray(loadedQuotes)
          ? loadedQuotes.join("\n")
          : (typeof loadedQuotes === "string" ? loadedQuotes : systemConfigState.live2dQuotes);
        const customR2 = typeof system.publicR2Url === "string" ? system.publicR2Url : "";
        clearAiApiKey = false;
        aiAvailableModels = [];
        aiPaused = system.aiEnabled === false;
        savedMascot = system.live2dModel || defaultMascotModel;
        systemConfigState = {
          ...systemConfigState,
          ...system,
          recoveryTurnstileEnabled: system.recoveryTurnstileEnabled ?? system.turnstileEnable ?? false,
          commentTurnstileEnabled: system.commentTurnstileEnabled ?? system.turnstileEnable ?? false,
          live2dModel: savedMascot,
          live2dModels: readMascotLibrary(system.live2dModels),
          live2dQuotes: formattedQuotes,
          publicR2Url: customR2,
        };
        fallbackR2Url = typeof system.fallbackR2Url === "string" ? system.fallbackR2Url : "";
        savedSettings = currentSettings();
        appearanceConflict = null;
        document.body.dataset.liquidGlass = siteConfigState.liquidGlassMode;
        cursorConflict = null;
        settingsState = "ready";
      } catch {
        settingsState = "failed";
      }
    });
  }

  onMount(() => {
    void reload();
    const stopGlass = onGlassCommit(next => {
      if (!savedSettings || !settingsReady) return;
      if (siteConfigState.liquidGlassMode === savedSettings.site.liquidGlassMode) {
        siteConfigState.liquidGlassMode = next;
      } else {
        // Another tab saved while this tab was previewing a different style.
        document.body.dataset.liquidGlass = siteConfigState.liquidGlassMode;
      }
      savedSettings.site.liquidGlassMode = next;
    });
    window.addEventListener("storage", receiveCursorChange);
    return () => {
      settingsReader.cancel();
      trackEditor.reset();
      settingsRequest++;
      stopGlass();
      if (savedSettings) document.body.dataset.liquidGlass = savedSettings.site.liquidGlassMode;
      window.removeEventListener("storage", receiveCursorChange);
    };
  });

  // --- Music Operations ---
  function addMusicTrack() {
    siteConfigState.musicTracks = [
      ...siteConfigState.musicTracks,
      {
        id: "track-" + Date.now(),
        title: music.newTitle,
        artist: music.unknown,
        cover: "/assets/images/music/dazbee.webp",
        source: "/assets/music/url/dazbee.mp3",
        duration: 240,
      },
    ];
  }

  function removeMusicTrack(index: number) {
    const track = siteConfigState.musicTracks[index];
    trackEditor.edit(track, "source");
    trackEditor.edit(track, "cover");
    siteConfigState.musicTracks = siteConfigState.musicTracks.filter((_, i) => i !== index);
  }

  const trackEditor = createTrackEditor(seconds => {
    if (seconds === null) showMessage(music.failed, true);
    else showMessage(`${music.detected} · ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`);
  });

  function uploadTrackField(event: Event, track: TrackFields, field: "source" | "cover") {
    const file = (event.currentTarget as HTMLInputElement).files?.[0];
    if (file) void trackEditor.upload(track, field, file, accept => handleGenericUpload(event, accept));
  }

  function probeTrackDuration(track: TrackFields) {
    if (!track.source?.trim()) return showMessage(music.missing, true);
    void trackEditor.probe(track);
  }

  // --- Profile Links Operations ---
  const profilePresets = [
    ...defaultProfileLinks(),
    { name: "Facebook", icon: "fa6-brands:facebook", url: "https://www.facebook.com" },
    { name: "Telegram", icon: "fa6-brands:telegram", url: "https://t.me" },
  ];
  function profileLinkHint(icon: string) {
    if (icon === "fa6-brands:bilibili") return "https://space.bilibili.com/你的 UID";
    if (icon === "fa6-brands:qq") return "粘贴 QQ 个人或群聊分享链接";
    if (icon === "feishu") return "粘贴飞书个人名片或群聊分享链接";
    return "https://...";
  }
  function addProfileLink(preset?: { name: string; icon: string; url: string }) {
    siteConfigState.profileLinks = [
      ...siteConfigState.profileLinks,
      preset ? { ...preset } : { name: "GitHub", icon: "fa6-brands:github", url: "https://github.com" },
    ];
  }

  function removeProfileLink(index: number) {
    siteConfigState.profileLinks = siteConfigState.profileLinks.filter((_, i) => i !== index);
  }

  // --- Announcement Multi-Links Operations ---
  function addAnnouncementLinkPreset(name: "github" | "steam" | "facebook") {
    let preset = { text: "GitHub", url: "https://github.com/yiran168/Shirine" };
    if (name === "steam") {
      preset = { text: "Steam", url: "https://store.steampowered.com" };
    } else if (name === "facebook") {
      preset = { text: "Facebook", url: "https://www.facebook.com" };
    }
    const current = siteConfigState.announcementLinks || [];
    if (!current.some((l) => l.text.toLowerCase() === preset.text.toLowerCase())) {
      siteConfigState.announcementLinks = [...current, preset];
    }
  }

  function addCustomAnnouncementLink() {
    siteConfigState.announcementLinks = [
      ...(siteConfigState.announcementLinks || []),
      { text: "自定义链接", url: "https://" },
    ];
  }

  function removeAnnouncementLink(index: number) {
    siteConfigState.announcementLinks = siteConfigState.announcementLinks.filter((_, i) => i !== index);
  }

  // --- AI Writing Assistant Operations ---
  async function fetchAiModels() {
    if (settingsLocked || aiPaused || !systemConfigState.aiEnabled || clearAiApiKey || aiFetchingModels) return;
    const request = settingsRequest;
    const apiUrl = systemConfigState.aiApiUrl;
    const apiKey = systemConfigState.aiApiKey;
    aiFetchingModels = true;
    try {
      const res = await aiApi.getModels({ apiUrl, apiKey });
      if (request !== settingsRequest || systemConfigState.aiApiUrl !== apiUrl || systemConfigState.aiApiKey !== apiKey ||
        aiPaused || !systemConfigState.aiEnabled || clearAiApiKey) return;
      if (res.success && Array.isArray(res.models) && res.models.length > 0) {
        aiAvailableModels = res.models;
        showMessage(at.assistantSettings.loaded.replace("{n}", String(res.models.length)));
      } else {
        showMessage(res.error || at.assistantSettings.failure, true);
      }
    } catch (err: any) {
      if (request === settingsRequest) showMessage(err.message || at.assistantSettings.failure, true);
    } finally {
      aiFetchingModels = false;
    }
  }

  let isSavingAllSettings = $state(false);

  // The two APIs save independently. Advance each baseline only after its
  // own request succeeds, and never replace edits made while awaiting it.
  async function saveSettings(scope: "all" | "domain" | "accounts" | "appearance" = "all") {
    if (isSavingAllSettings || seeding) return;
    if (!settingsReady || !savedSettings) return showMessage(copy.settingsFailure, true);
    if (uploading && scope === "all") return showMessage(at.waitForTransfer, true);
    const baseline = savedSettings;
    const snapshot = currentSettings();
    const domainOnly = scope === "domain";
    const appearanceOnly = scope==="appearance";
    if (appearanceOnly) {
      snapshot.site={...baseline.site,...appearanceFields(snapshot.site)};
      snapshot.system=baseline.system;
    }
    if (scope === "accounts") {
      snapshot.system = accountSettings(baseline.system, snapshot.system);
    }
    const sitePatch = changedSettings(baseline.site, snapshot.site);
    const systemPatch = changedSettings(baseline.system, snapshot.system);
    const request = settingsRequest;
    const changingAppearance=(appearanceOnly || scope==="all") &&
      !sameAppearance(appearanceFields(baseline.site),appearanceFields(snapshot.site));
    if (scope==="all" || appearanceOnly) {
      if (cursorConflict) return showCursorConflict();
      if (appearanceConflict && changingAppearance) {
        document.querySelector<HTMLElement>("[data-appearance-conflict]")?.focus();
        return;
      }
    }
    if (scope === "all") {
      const mascotError = mascotSettings?.check();
      if (mascotError) return showMessage(mascotError, true);
      if (sitePatch.musicTracks) {
        const error = musicTrackError(sitePatch.musicTracks);
        if (error) return showMessage(error, true);
      }
    }
    if (!domainOnly) {
      if (Object.keys(systemPatch).some(key => key.startsWith("turnstile") || key === "commentTurnstileEnabled" || key === "recoveryTurnstileEnabled")
          && (snapshot.system.turnstileEnable || snapshot.system.commentTurnstileEnabled || snapshot.system.recoveryTurnstileEnabled)
          && (!snapshot.system.turnstileSiteKey.trim() || !snapshot.system.turnstileSecretKey.trim())) {
        return showMessage(at.verifyKeysRequired, true);
      }
      // Never send a replacement credential to a provider selected in another tab.
      if (systemPatch.aiApiKey) systemPatch.aiApiUrl = snapshot.system.aiApiUrl;
      if (systemPatch.turnstileSecretKey) systemPatch.turnstileSiteKey = snapshot.system.turnstileSiteKey;
    }
    const saveSite = domainOnly ? sitePatch.publicR2Url !== undefined : (scope === "all" || appearanceOnly) && Object.keys(sitePatch).length > 0;
    const saveSystem = !domainOnly && Object.keys(systemPatch).length > 0;
    if (!saveSite && !saveSystem) return showMessage(copy.settingsSame);
    // A late duration lookup must not change a form the user just saved.
    if (scope === "all") trackEditor.reset();
    isSavingAllSettings = true;
    try {
      if (saveSite) {
        // The site endpoint also updates the historical domain in system_configs.
        const fields = domainOnly ? { publicR2Url: sitePatch.publicR2Url } : sitePatch;
        const result = await configApi.updateSite({
          ...fields,
          ...(!domainOnly && sitePatch.cursorEffect && {previousCursorEffect:baseline.site.cursorEffect}),
          ...(changingAppearance && {previousAppearance:appearanceFields(baseline.site)}),
        });
        if (!result.success) {
          if (request !== settingsRequest) return;
          if (result.code==="APPEARANCE_CONFLICT" && validAppearance(result.current)) {
            appearanceConflict=appearanceFields(result.current);
            await tick();
            document.querySelector<HTMLElement>("[data-appearance-conflict]")?.focus();
            return;
          }
          if (result.code === "CURSOR_CONFLICT" && validCursorEffect(result.current)) {
            cursorConflict = readCursorEffect(result.current);
            return showCursorConflict();
          }
          return showMessage(result.error || "保存失败", true);
        }
        Object.assign(baseline.site, fields);
        if (changingAppearance && request===settingsRequest) appearanceRevision++;
        if (!domainOnly && sitePatch.liquidGlassMode) publishGlass(sitePatch.liquidGlassMode);
        if (!domainOnly && sitePatch.cursorEffect) {
          publishCursorPreference(sitePatch.cursorEffect);
          if (request === settingsRequest && cursorConflict && sameCursor(cursorConflict, sitePatch.cursorEffect)) {
            cursorConflict = null;
          }
        }
      }
      if (saveSystem) {
        const result = await configApi.updateSystem(systemPatch);
        if (!result.success) {
          if (request === settingsRequest) showMessage(result.code === "TURNSTILE_KEYS_REQUIRED" ? at.verifyKeysRequired : result.error || "保存失败", true);
          return;
        }
        const mascotChanged = Object.keys(systemPatch).some(key => key.startsWith("live2d"));
        if (mascotChanged) {
          window.dispatchEvent(new CustomEvent("shirine-config-updated"));
          browserStorage.setItem(mascotConfigKey, String(Date.now()));
        }
        if (request !== settingsRequest) return;
        const sent = snapshot.system;
        const state = systemConfigState;
        if (mascotChanged) {
          savedMascot = sent.live2dModel;
          state.live2dModel = savedMascot;
          state.live2dModels = sent.live2dModels;
        }
        if (sent.clearAiApiKey || systemPatch.aiEnabled !== undefined) {
          aiPaused = sent.clearAiApiKey || !sent.aiEnabled;
          if (aiPaused) aiAvailableModels = [];
        }
        if (sent.clearAiApiKey) {
          if (state.aiEnabled === sent.aiEnabled) state.aiEnabled = false;
          sent.aiEnabled = false;
          clearAiApiKey = false;
          sent.clearAiApiKey = false;
        }
        const mask = "••••••••";
        for (const key of ["aiApiKey", "turnstileSecretKey"] as const) {
          const masked = key === "aiApiKey" && systemPatch.clearAiApiKey ? "" : sent[key] ? mask : baseline.system[key];
          if (state[key] === sent[key]) state[key] = masked;
          sent[key] = masked;
        }
        baseline.system = sent;
      }
      if (request === settingsRequest) {
        showMessage(appearanceOnly ? appearanceText(adminLang).published : scope === "accounts" ? at.accountSettingsSaved :
          domainOnly ? at.r2DomainSaved : at.settingsSaved);
      }
    } catch (err: any) {
      if (request === settingsRequest) showMessage(err.message, true);
    } finally {
      isSavingAllSettings = false;
    }
  }

  function showCursorConflict() {
    showMessage(copy.cursorConflict, true);
    void tick().then(() => document.querySelector<HTMLElement>("[data-cursor-conflict]")?.focus());
  }
</script>

<!-- Settings Panel -->
<div class="mb-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
  <div>
    <h1 class="text-2xl font-bold">{at.settingsTitle}</h1>
    <p class="text-xs text-[var(--on-surface-variant)] mt-1">{at.settingsDescription}</p>
  </div>
  <button
    type="button"
    onclick={() => saveSettings()}
    aria-busy={isSavingAllSettings} disabled={uploading || isSavingAllSettings || settingsLocked}
    class="px-6 py-2.5 rounded-full bg-primary text-on-primary font-bold text-sm shadow-md hover:brightness-105 active:scale-98 transition-all flex items-center gap-2 shrink-0 self-start sm:self-auto disabled:opacity-50"
  >
    {#if isSavingAllSettings}
      <svg class="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"></path></svg>
      <span>{at.savingSettings}</span>
    {:else}
      <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/></svg>
      <span>{at.saveAllSettings}</span>
    {/if}
  </button>
</div>

<div class="space-y-6 max-w-3xl" data-settings-state={settingsState}>
  {#if settingsState === "loading"}
    <AdminProgress compact label={at.opening.section.replace("{section}", at.settings)}/>
  {:else if settingsState === "failed"}
    <div class="settings-recovery" data-settings-failed>
      <span role="alert">{copy.settingsFailure}</span>
      <button type="button" data-retry-settings onclick={() => reload()}
        class="m3-state-layer min-h-[44px] rounded-full bg-primary px-4 font-semibold text-on-primary">
        {getUserMenuText(adminLang).retryPanel}
      </button>
    </div>
  {/if}
  {#if settingsReady}
    <AppearancePresets lang={adminLang} current={appearanceFields(siteConfigState)} cursor={assetLabels.cursor}
      disabled={isSavingAllSettings || seeding} revision={appearanceRevision} conflict={appearanceConflict}
      apply={applyAppearance} publish={()=>saveSettings("appearance")} resolve={resolveAppearance} />
  {/if}
  <GlassSettings lang={adminLang} disabled={settingsLocked || isSavingAllSettings}
    bind:mode={siteConfigState.liquidGlassMode} />
  <section id="cursor-settings" class="rounded-3xl bg-[var(--surface)] p-4 sm:p-6 border border-[var(--outline-variant)]/30 shadow-sm" aria-labelledby="cursor-settings-title">
    <h2 id="cursor-settings-title" class="text-lg font-bold mb-3">{assetLabels.cursor.title}</h2>
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <div class="min-w-0 rounded-2xl p-3 sm:p-4 bg-[var(--surface-container-low)]">
        {#if settingsReady}
          <CursorEffects scope="site" title={copy.cursorSite} labels={assetLabels.cursor}
            value={siteConfigState.cursorEffect} onchange={value => siteConfigState.cursorEffect = value} />
          {#if cursorConflict}
            <div data-cursor-conflict tabindex="-1" role="alert"
              class="mt-3 rounded-xl bg-[var(--surface)] p-3 text-sm break-words">
              <p>{copy.cursorConflict}</p>
              <div class="mt-2 flex flex-wrap gap-2">
                <button type="button" class="m3-state-layer min-h-11 rounded-xl px-3 py-2 text-primary text-left"
                  disabled={isSavingAllSettings} onclick={() => resolveCursorConflict(true)}>
                  {copy.cursorUseLatest}
                  <span class="block text-xs">{cursorConflict.enabled
                    ? assetLabels.cursor.styles[cursorConflict.style] + " · " + cursorConflict.intensity + "%"
                    : copy.cursorOff}</span>
                </button>
                <button type="button" class="m3-state-layer min-h-11 rounded-xl px-3 py-2 text-primary"
                  disabled={isSavingAllSettings} onclick={() => resolveCursorConflict(false)}>{copy.cursorKeepMine}</button>
              </div>
            </div>
          {/if}
        {:else}
          <h3 class="font-semibold text-sm">{copy.cursorSite}</h3>
        {/if}
        <p class="text-xs text-[var(--on-surface-variant)] mt-3 leading-relaxed">{copy.cursorSiteHint}</p>
      </div>
      <div class="min-w-0 rounded-2xl p-3 sm:p-4 bg-[var(--surface-container-low)]">
        <CursorEffects scope="admin" title={copy.cursorAdmin} labels={assetLabels.cursor}
          value={adminCursor.current} support={adminCursor.support} onchange={adminCursor.set} />
        <p class="text-xs text-[var(--on-surface-variant)] mt-3 leading-relaxed">{copy.cursorAdminHint}</p>
      </div>
    </div>
  </section>
  {#snippet accountSwitch(key: "registrationEnabled" | "turnstileEnable" | "commentTurnstileEnabled" | "recoveryTurnstileEnabled", label: string, hint?: string)}
    <label class="flex min-h-12 items-center justify-between gap-4 cursor-pointer">
      <span class="text-sm font-medium">{label}</span>
      <span class="relative inline-flex shrink-0">
        <input type="checkbox" role="switch" id={"config-" + key} class="sr-only peer"
          aria-describedby={hint} bind:checked={systemConfigState[key]} />
        <span class="w-11 h-6 rounded-full bg-[var(--outline-variant)] peer-focus-visible:ring-2 peer-focus-visible:ring-primary peer-focus-visible:ring-offset-2 peer-checked:after:translate-x-5 after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:bg-white after:rounded-full after:size-5 after:transition-transform peer-checked:bg-primary"></span>
      </span>
    </label>
  {/snippet}

  <fieldset disabled={settingsLocked} class="min-w-0 p-4 sm:p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm" aria-labelledby="account-settings-title">
    <h2 class="text-lg font-bold mb-1" id="account-settings-title">{at.accountSettings}</h2>
    {@render accountSwitch("registrationEnabled", at.registrationEnabled, "registration-hint")}
    <p id="registration-hint" class="text-xs leading-relaxed text-[var(--on-surface-variant)]">{at.registrationHint}</p>

    <h3 id="turnstile-settings-title" class="text-base font-bold mt-5 pt-4 border-t border-[var(--outline-variant)]/40">Cloudflare {at.turnstile}</h3>
    {@render accountSwitch("turnstileEnable", at.verifyAccounts)}
    {@render accountSwitch("recoveryTurnstileEnabled", at.composer.verifyRecovery)}
    {@render accountSwitch("commentTurnstileEnabled", at.verifyComments, "verify-comments-hint")}
    <p id="verify-comments-hint" class="text-xs leading-relaxed text-[var(--on-surface-variant)] mb-4">{at.verifyCommentsHint}</p>
    {#if systemConfigState.turnstileEnable || systemConfigState.commentTurnstileEnabled || systemConfigState.recoveryTurnstileEnabled}
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label for="config-system-turnstile-site-key" class="text-xs font-semibold block mb-1.5">{at.siteKeyLabel} (Site Key)</label>
          <input id="config-system-turnstile-site-key"
            type="text"
            bind:value={systemConfigState.turnstileSiteKey}
            placeholder="0x4AAAAAA..."
            class="w-full px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none"
          />
        </div>
        <div>
          <label for="config-system-turnstile-secret-key" class="text-xs font-semibold block mb-1.5">{at.secretKeyLabel} (Secret Key)</label>
          <input id="config-system-turnstile-secret-key"
            type="password"
            bind:value={systemConfigState.turnstileSecretKey}
            placeholder="0x4AAAAAA..."
            class="w-full px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none"
          />
        </div>
      </div>
    {/if}
    <button type="button" id="save-account-settings" onclick={() => saveSettings("accounts")}
      aria-busy={isSavingAllSettings} disabled={isSavingAllSettings || settingsLocked}
      class="mt-2 min-h-11 px-5 py-2.5 rounded-full bg-primary text-on-primary text-sm font-bold hover:brightness-105 active:scale-98 transition-all disabled:opacity-50">
      {at.saveAccountSettings}
    </button>
  </fieldset>

  {#await accounts.open()}
    {@render moduleStatus(at.accountSettings)}
  {:then { OAuthSettings, EmailSettings, SmsSettings, NotificationSettings }}
    <OAuthSettings />
    <EmailSettings lang={adminLang} />
    <NotificationSettings lang={adminLang} />
    <SmsSettings />
  {:catch}
    {@render moduleStatus(at.accountSettings, accounts)}
  {/await}
  <!-- Check-in Points Policy -->
  <fieldset disabled={settingsLocked} aria-labelledby="checkin-settings-title" class="min-w-0 p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm">
    <h2 id="checkin-settings-title" class="text-lg font-bold mb-1 flex items-center gap-2">
      <span>🎁 每日签到与积分引擎规则</span>
    </h2>
    <p class="text-xs text-[var(--on-surface-variant)] mb-4">
      配置普通用户每日签到获取积分的计算模式。支持固定积分或在指定闭区间随机获取积分。
    </p>

    <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <div>
        <label for="config-system-checkin-mode" class="text-xs font-semibold block mb-1.5">签到积分发放模式</label>
        <select id="config-system-checkin-mode"
          bind:value={systemConfigState.checkinMode}
          class="w-full px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none"
        >
          <option value="fixed">固定积分模式 (Fixed)</option>
          <option value="random">随机区间模式 (Random Range [min, max])</option>
        </select>
      </div>

      {#if systemConfigState.checkinMode === 'fixed'}
        <div>
          <label for="config-system-checkin-fixed-points" class="text-xs font-semibold block mb-1.5">每次签到发放固定积分</label>
          <input id="config-system-checkin-fixed-points"
            type="number"
            bind:value={systemConfigState.checkinFixedPoints}
            min="1"
            class="w-full px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none"
          />
        </div>
      {:else}
        <div class="grid grid-cols-2 gap-2">
          <div>
            <label for="config-system-checkin-random-min" class="text-xs font-semibold block mb-1.5">最小积分 (Min)</label>
            <input id="config-system-checkin-random-min"
              type="number"
              bind:value={systemConfigState.checkinRandomMin}
              min="1"
              class="w-full px-3 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none"
            />
          </div>
          <div>
            <label for="config-system-checkin-random-max" class="text-xs font-semibold block mb-1.5">最大积分 (Max)</label>
            <input id="config-system-checkin-random-max"
              type="number"
              bind:value={systemConfigState.checkinRandomMax}
              min="1"
              class="w-full px-3 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none"
            />
          </div>
        </div>
      {/if}
    </div>
  </fieldset>

  {#await storage.open()}
    {@render moduleStatus(at.media)}
  {:then { default: StorageSettings }}
    <StorageSettings ondefaultchange={(id) => { mediaStorage = id; changeMediaStorage(); }} />
  {:catch}
    {@render moduleStatus(at.media, storage)}
  {/await}
  <!-- Storage & Cloud Services Settings -->
  <fieldset disabled={settingsLocked} aria-labelledby="domain-settings-title" class="min-w-0 p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm">
    <div class="flex items-center justify-between mb-1">
      <h2 id="domain-settings-title" class="text-lg font-bold flex items-center gap-2">
        <span>☁️ 存储与服务配置</span>
      </h2>
      <button
        type="button"
        onclick={() => saveSettings("domain")}
        aria-busy={isSavingAllSettings} disabled={isSavingAllSettings || settingsLocked}
        class="px-3.5 py-1.5 rounded-xl bg-primary/10 hover:bg-primary/20 text-primary text-xs font-semibold flex items-center gap-1.5 transition-colors"
      >
        <svg class="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/></svg>
        <span>保存历史域名配置</span>
      </button>
    </div>
    <p class="text-xs text-[var(--on-surface-variant)] mb-4">
      兼容历史 R2 图片链接，前台资源统一通过受保护的站内地址访问。
    </p>

    <div>
      <label for="config-system-public-r2-url" class="text-xs font-semibold block mb-1.5">历史 R2 资源域名</label>
      <div class="flex items-center gap-2">
        <input id="config-system-public-r2-url"
          type="text"
          bind:value={systemConfigState.publicR2Url}
          placeholder="https://assets.yourdomain.com"
          class="flex-1 px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none font-mono"
        />
        {#if systemConfigState.publicR2Url}
          <button
            type="button"
            onclick={() => copyToClipboard(systemConfigState.publicR2Url)}
            class="p-2.5 rounded-xl border border-[var(--outline-variant)]/30 hover:bg-[var(--surface-container)] text-[var(--on-surface-variant)] shrink-0"
            title="复制域名"
          >
            📋
          </button>
        {/if}
      </div>
      <p class="text-[11px] text-[var(--on-surface-variant)] mt-1.5 leading-relaxed">
        填写旧图片曾使用的域名（例如 <code>https://assets.yourdomain.com</code>），用于识别并转换已有链接。留空时使用部署时配置的历史域名；无需开启存储桶公共访问。
      </p>
      {#if !systemConfigState.publicR2Url && fallbackR2Url}
        <p class="text-[11px] text-[var(--on-surface-variant)] opacity-75 mt-1 font-mono">
          当前生效回退节点: {fallbackR2Url}
        </p>
      {/if}
    </div>
  </fieldset>

  <MascotSettings bind:this={mascotSettings} bind:settings={systemConfigState} saved={savedMascot}
    lang={adminLang} busy={settingsLocked || isSavingAllSettings} />

  <!-- AI Writing Assistant Settings -->
  <div use:settingsAnchor id="ai-service" tabindex="-1" aria-busy={settingsState === "loading"}
    class="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm">
    {#if settingsState === "failed" && typeof location !== "undefined" && location.hash === "#ai-service"}
      <span class="mr-2 text-sm">{copy.settingsFailure}</span>
      <button type="button" class="m3-state-layer min-h-[44px] rounded-full bg-primary px-4 text-sm font-semibold text-on-primary"
        onclick={() => reload()}>{getUserMenuText(adminLang).retryPanel}</button>
    {/if}
    <fieldset disabled={settingsLocked} class="min-w-0" aria-label={at.assistantSettings.title}>
    <div class="flex items-center justify-between mb-1">
      <h2 class="text-lg font-bold flex items-center gap-2">
        <span>{at.assistantSettings.title}</span>
      </h2>
      <button
        type="button"
        onclick={fetchAiModels}
        disabled={aiFetchingModels || clearAiApiKey || !systemConfigState.aiEnabled || aiPaused}
        class="px-3.5 py-1.5 rounded-xl bg-primary/10 hover:bg-primary/20 text-primary text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-50"
      >
        {#if aiFetchingModels}
          <svg class="w-3.5 h-3.5 animate-spin" fill="none" viewBox="0 0 24 24"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"></path></svg>
          <span>{at.assistantSettings.loading}</span>
        {:else}
          <svg class="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"/></svg>
          <span>{at.assistantSettings.getModels}</span>
        {/if}
      </button>
    </div>
    <p class="text-xs text-[var(--on-surface-variant)] mb-4">
      {at.assistantSettings.hint}
    </p>
    <label class="flex items-center gap-2 mb-2 text-sm font-semibold">
      <input id="config-system-ai-enabled" type="checkbox" disabled={clearAiApiKey} bind:checked={systemConfigState.aiEnabled} />
      {at.assistantSettings.enabled}
    </label>
    <p class="text-xs text-[var(--on-surface-variant)] mb-4" role="status">
      {aiPaused && systemConfigState.aiEnabled ? at.assistantSettings.saveFirst : at.assistantSettings.pauseHint}
    </p>

    <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
      <div>
        <label for="config-system-ai-api-url" class="text-xs font-semibold block mb-1.5">{at.assistantSettings.endpoint}</label>
        <input id="config-system-ai-api-url"
          type="text"
          bind:value={systemConfigState.aiApiUrl}
          oninput={() => { aiAvailableModels = []; }}
          placeholder="https://api.openai.com/v1"
          class="w-full px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none font-mono"
        />
      </div>
      <div>
        <label for="config-system-ai-api-key" class="text-xs font-semibold block mb-1.5">{at.assistantSettings.key}</label>
        <input id="config-system-ai-api-key"
          type="password"
          bind:value={systemConfigState.aiApiKey}
          oninput={() => { aiAvailableModels = []; }}
          autocomplete="new-password" disabled={clearAiApiKey}
          placeholder="sk-..."
          class="w-full px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none font-mono"
        />
      </div>
    </div>

    <label class="flex items-center gap-2 mb-4 text-xs">
      <input type="checkbox" bind:checked={clearAiApiKey} />
      {at.assistantSettings.clear}
    </label>
    <div>
      <label for="config-system-ai-model" class="text-xs font-semibold block mb-1.5">{at.assistantSettings.model}</label>
      <div class="flex items-center gap-2">
        <input id="config-system-ai-model"
          type="text"
          bind:value={systemConfigState.aiModel}
          placeholder="gpt-4o-mini"
          class="w-full px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none font-mono"
        />
      </div>
    </div>

    {#if aiAvailableModels.length > 0 && !clearAiApiKey && systemConfigState.aiEnabled}
      <div class="mt-3">
        <span class="text-[11px] text-[var(--on-surface-variant)] block mb-1">{at.assistantSettings.models}</span>
        <div class="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto p-2 rounded-xl bg-[var(--surface-container-low)] border border-[var(--outline-variant)]/20">
          {#each aiAvailableModels as mod}
            <button
              type="button"
              onclick={() => (systemConfigState.aiModel = mod)}
              class="text-[10px] px-2.5 py-1 rounded-lg transition-colors font-mono {systemConfigState.aiModel === mod ? 'bg-primary text-on-primary font-bold' : 'bg-[var(--surface)] text-[var(--on-surface-variant)] hover:bg-primary/20 hover:text-primary'}"
            >
              {mod}
            </button>
          {/each}
        </div>
      </div>
    {/if}
    </fieldset>
  </div>

  {#if settingsReady}
    <details data-navigation-settings ontoggle={e => { if (e.currentTarget.open) navigationOpened = true; }}>
      <summary>{at.composer.navTitle}</summary>
      {#if navigationOpened}
        {#await navigation.open()}
          {@render moduleStatus(at.composer.navTitle)}
        {:then { default: NavigationSettings }}
          <NavigationSettings lang={adminLang} githubUrl={siteConfigState.githubUrl} />
        {:catch}
          {@render moduleStatus(at.composer.navTitle, navigation)}
        {/await}
      {/if}
    </details>
  {/if}
  <!-- Site Core Settings -->
  <fieldset disabled={settingsLocked} aria-labelledby="site-settings-title" class="min-w-0 p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm">
    <h2 id="site-settings-title" class="text-lg font-bold mb-1 flex items-center gap-2">
      <span>🎨 博客基础设定</span>
    </h2>
    <p class="text-xs text-[var(--on-surface-variant)] mb-4">博客品牌、标题和站点默认语言</p>

    <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <div>
        <label for="config-site-title" class="text-xs font-semibold block mb-1.5">博客标题 (Title)</label>
        <input id="config-site-title"
          type="text"
          bind:value={siteConfigState.title}
          class="w-full px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none"
        />
      </div>
      <div>
        <label for="config-site-subtitle" class="text-xs font-semibold block mb-1.5">副标题 (Subtitle)</label>
        <input id="config-site-subtitle"
          type="text"
          bind:value={siteConfigState.subtitle}
          class="w-full px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none"
        />
      </div>
      <div>
        <label for="config-site-lang" class="text-xs font-semibold block mb-1.5">{at.defaultLang}</label>
        <select id="config-site-lang"
          bind:value={siteConfigState.lang}
          class="w-full px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none"
        >
          {#each SUPPORTED_LANGUAGES as l}
            <option value={l.code}>{l.name} ({l.code})</option>
          {/each}
        </select>
      </div>
    </div>
  </fieldset>

  <!-- Banner & Wallpaper Settings -->
  <fieldset disabled={settingsLocked} aria-labelledby="banner-settings-title" class="min-w-0 p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm">
    <h2 id="banner-settings-title" class="text-lg font-bold mb-1 flex items-center gap-2">
      <span>🖼️ 横幅背景与壁纸主题</span>
    </h2>
    <p class="text-xs text-[var(--on-surface-variant)] mb-4">自定义首页顶部横幅、手机端壁纸及打字机打字特效字幕</p>

    <div class="space-y-4">
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <div class="flex items-center justify-between mb-1.5 flex-wrap min-w-0">
            <label for="config-site-banner-desktop" class="text-xs font-semibold block">桌面端横幅图片 URL（支持多图，每行一张）</label>
            <StoragePicker lang={adminLang} bind:value={mediaStorage} onchange={changeMediaStorage} label={at.writing.destination} uploadOnly />
            <label class="cursor-pointer text-[10px] px-2 py-0.5 rounded-md bg-primary/10 text-primary hover:bg-primary/20 transition-colors font-medium flex items-center gap-1">
              <span>📤 上传到存储桶</span>
              <input type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" class="hidden" onchange={(e) => handleGenericUpload(e, (url) => {
                siteConfigState.bannerDesktop = siteConfigState.bannerDesktop ? `${siteConfigState.bannerDesktop}\n${url}` : url;
              })} />
            </label>
          </div>
          <textarea id="config-site-banner-desktop"
            bind:value={siteConfigState.bannerDesktop}
            rows="3"
            placeholder="/assets/images/banner/desktop/1.webp 或 https://...&#10;支持多图，每行一张"
            class="w-full px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none font-mono"
          ></textarea>
          <CoverFocus lang={adminLang} kind="desktop" source={siteConfigState.bannerDesktop} bind:value={siteConfigState.bannerFocus.desktop} />
        </div>
        <div>
          <div class="flex items-center justify-between mb-1.5 flex-wrap min-w-0">
            <label for="config-site-banner-mobile" class="text-xs font-semibold block">移动端横幅图片 URL（支持多图，每行一张）</label>
            <StoragePicker lang={adminLang} bind:value={mediaStorage} onchange={changeMediaStorage} label={at.writing.destination} uploadOnly />
            <label class="cursor-pointer text-[10px] px-2 py-0.5 rounded-md bg-primary/10 text-primary hover:bg-primary/20 transition-colors font-medium flex items-center gap-1">
              <span>📤 上传到存储桶</span>
              <input type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" class="hidden" onchange={(e) => handleGenericUpload(e, (url) => {
                siteConfigState.bannerMobile = siteConfigState.bannerMobile ? `${siteConfigState.bannerMobile}\n${url}` : url;
              })} />
            </label>
          </div>
          <textarea id="config-site-banner-mobile"
            bind:value={siteConfigState.bannerMobile}
            rows="3"
            placeholder="/assets/images/banner/mobile/1.webp 或 https://...&#10;支持多图，每行一张"
            class="w-full px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none font-mono"
          ></textarea>
          <CoverFocus lang={adminLang} kind="mobile" source={siteConfigState.bannerMobile} bind:value={siteConfigState.bannerFocus.mobile} />
        </div>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
        <div>
          <label for="config-site-wallpaper-mode" class="text-xs font-semibold block mb-1.5">全站壁纸呈现模式</label>
          <select id="config-site-wallpaper-mode"
            bind:value={siteConfigState.wallpaperMode}
            class="w-full px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none"
          >
            <option value="banner">仅横幅壁纸 (Banner)</option>
            <option value="full">全屏壁纸铺展 (Full)</option>
            <option value="none">纯色极简无壁纸 (None)</option>
          </select>
        </div>
        <div>
          <label for="config-site-texture-preset" class="text-xs font-semibold block mb-1.5">背景纹理叠加 (Texture)</label>
          <select id="config-site-texture-preset"
            bind:value={siteConfigState.texturePreset}
            class="w-full px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none"
          >
            <option value="starlight">星光细砂 (Starlight)</option>
            <option value="dot">波点阵列 (Dot)</option>
            <option value="grid">极细网格 (Grid)</option>
            <option value="cyber-dots">极客点阵 (Cyber dots)</option>
            <option value="topography">流光等高线 (Topography)</option>
            <option value="geometric">几何晶体 (Geometric)</option>
            <option value="sakura">落樱微瓣 (Sakura)</option>
            <option value="none">无纹理 (None)</option>
          </select>
        </div>

        <div>
          <label for="settings-github-url" class="text-xs font-semibold block mb-1.5">更多菜单 · GitHub 跳转地址</label>
          <input id="settings-github-url" type="url" bind:value={siteConfigState.githubUrl}
            placeholder="https://github.com/your-name" class="w-full px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm" />
        </div>
        <div>
          <label for="config-site-texture-opacity" class="text-xs font-semibold block mb-1.5">纹理不透明度 ({Math.round(siteConfigState.textureOpacity * 100)}%)</label>
          <input id="config-site-texture-opacity"
            type="range"
            min="0"
            max="1"
            step="0.01"
            bind:value={siteConfigState.textureOpacity}
            class="w-full accent-primary mt-2"
          />
        </div>
      </div>

      <div>
        <label for="config-site-banner-subtitles" class="text-xs font-semibold block mb-1.5">首页打字机轮播台词（每行一条）</label>
        <textarea id="config-site-banner-subtitles"
          bind:value={siteConfigState.bannerSubtitles}
          rows="4"
          placeholder="输入打字机轮播台词，每行一条..."
          class="w-full p-3.5 rounded-2xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none font-mono"
        ></textarea>
      </div>
    </div>
  </fieldset>

  <!-- Profile & Bio Settings -->
  <fieldset disabled={settingsLocked} aria-labelledby="profile-settings-title" class="min-w-0 p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm">
    <h2 id="profile-settings-title" class="text-lg font-bold mb-1 flex items-center gap-2">
      <span>👤 站长名片与个人资料</span>
    </h2>
    <p class="text-xs text-[var(--on-surface-variant)] mb-4">修改侧边栏个人名片的作者名字、头像地址以及简介描述</p>

    <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <div>
        <label for="config-site-author-name" class="text-xs font-semibold block mb-1.5">站长昵称 / 姓名</label>
        <input id="config-site-author-name"
          type="text"
          bind:value={siteConfigState.authorName}
          class="w-full px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none"
        />
      </div>
      <div>
        <div class="flex items-center justify-between mb-1.5 flex-wrap min-w-0">
          <label for="config-site-avatar" class="text-xs font-semibold block">头像图片 URL</label>
          <StoragePicker lang={adminLang} bind:value={mediaStorage} onchange={changeMediaStorage} label={at.writing.destination} uploadOnly />
          <label class="cursor-pointer text-[10px] px-2 py-0.5 rounded-md bg-primary/10 text-primary hover:bg-primary/20 transition-colors font-medium flex items-center gap-1">
            <span>📤 上传新头像</span>
            <input type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" class="hidden" onchange={(e) => handleGenericUpload(e, (url) => { siteConfigState.avatar = url; })} />
          </label>
        </div>
        <div class="flex items-center gap-2">
          <input id="config-site-avatar"
            type="text"
            bind:value={siteConfigState.avatar}
            class="w-full px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none"
          />
          {#if siteConfigState.avatar}
            <button
              type="button"
              onclick={() => copyToClipboard(siteConfigState.avatar)}
              class="p-2.5 rounded-xl border border-[var(--outline-variant)]/30 hover:bg-[var(--surface-container)] text-[var(--on-surface-variant)] shrink-0"
              title="复制头像链接"
            >
              📋
            </button>
          {/if}
        </div>
      </div>
    </div>

    <div class="mt-4">
      <label for="config-site-bio" class="text-xs font-semibold block mb-1.5">个性签名 / 自我介绍 Bio</label>
      <textarea id="config-site-bio"
        bind:value={siteConfigState.bio}
        rows="2"
        class="w-full p-3 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none"
      ></textarea>
    </div>

    <!-- Social Links Editor -->
    <div class="mt-6 pt-5 border-t border-[var(--outline-variant)]/20">
      <div class="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between mb-2">
        <div>
          <h3 class="text-xs font-bold text-primary uppercase tracking-wider">社交平台与外链跳转 (Social Links)</h3>
          <p class="text-[11px] text-[var(--on-surface-variant)]">配置名片底部的社交图标与地址，支持飞书、GitHub、Steam、B 站、QQ 等。可将官网地址改成你的分享链接，地址留空即可隐藏。</p>
        </div>
        <button
          type="button"
          onclick={() => addProfileLink()}
          class="shrink-0 whitespace-nowrap min-h-10 sm:min-h-0 px-3 py-1.5 rounded-lg bg-primary/10 text-primary text-xs font-semibold hover:bg-primary/20 transition-all flex items-center gap-1"
        >
          + 添加新链接
        </button>
      </div>

      <!-- Quick Presets -->
      <div class="flex flex-wrap items-center gap-1.5 mb-3">
        <span class="text-[11px] text-[var(--on-surface-variant)]">快速添加：</span>
        {#each profilePresets as preset}
          <button
            type="button"
            onclick={() => addProfileLink(preset)}
            class="min-h-10 sm:min-h-0 px-2.5 py-1 rounded-md bg-[var(--surface-container-high)] text-xs hover:bg-[var(--surface-container-highest)] transition-colors"
          >
            {preset.name === "Twitter" ? "Twitter/X" : preset.name}
          </button>
        {/each}
      </div>

      {#if siteConfigState.profileLinks && siteConfigState.profileLinks.length > 0}
        <div class="space-y-2">
          {#each siteConfigState.profileLinks as link, idx}
            <div class="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:flex items-center gap-2 p-2.5 rounded-xl bg-[var(--surface-container-low)] border border-[var(--outline-variant)]/20 text-xs">
              <div class="min-w-0 sm:w-1/4">
                <label for={`social-name-${idx}`} class="text-[11px] text-[var(--on-surface-variant)] block mb-0.5">平台名称</label>
                <input
                  id={`social-name-${idx}`}
                  type="text"
                  aria-label={`平台名称 ${idx + 1}`}
                  bind:value={link.name}
                  placeholder="如 GitHub"
                  class="w-full min-h-10 sm:min-h-0 px-2.5 py-1 rounded-md border border-[var(--outline-variant)]/30 bg-[var(--surface)] text-xs outline-none"
                />
              </div>
              <div class="min-w-0 sm:w-1/4">
                <label for={`social-icon-${idx}`} class="text-[11px] text-[var(--on-surface-variant)] block mb-0.5">图标名称</label>
                <input
                  id={`social-icon-${idx}`}
                  type="text"
                  aria-label={`图标名称 ${idx + 1}`}
                  bind:value={link.icon}
                  placeholder="fa6-brands:github"
                  class="w-full min-h-10 sm:min-h-0 px-2.5 py-1 rounded-md border border-[var(--outline-variant)]/30 bg-[var(--surface)] text-xs outline-none font-mono"
                />
              </div>
              <div class="col-span-3 min-w-0 sm:flex-1">
                <label for={`social-url-${idx}`} class="text-[11px] text-[var(--on-surface-variant)] block mb-0.5">跳转 URL</label>
                <input
                  id={`social-url-${idx}`}
                  type="text"
                  aria-label={`${link.name} 跳转 URL`}
                  bind:value={link.url}
                  placeholder={profileLinkHint(link.icon)}
                  class="w-full min-h-10 sm:min-h-0 px-2.5 py-1 rounded-md border border-[var(--outline-variant)]/30 bg-[var(--surface)] text-xs outline-none font-mono"
                />
              </div>
              <button
                type="button"
                onclick={() => removeProfileLink(idx)}
                class="col-start-3 row-start-1 mt-3 min-h-10 min-w-10 sm:min-h-0 sm:min-w-0 grid place-items-center p-1.5 text-error hover:bg-error/10 rounded-md transition-colors"
                aria-label={`删除 ${link.name} 链接`}
                title="删除此社交链接"
              >
                <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
              </button>
            </div>
          {/each}
        </div>
      {:else}
        <p class="text-xs text-[var(--on-surface-variant)] italic py-1">暂未配置社交链接，点击上方预设或按钮添加</p>
      {/if}
    </div>
  </fieldset>

  <!-- Announcement Settings -->
  <fieldset disabled={settingsLocked} aria-labelledby="announcement-settings-title" class="min-w-0 p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm">
    <div class="flex items-center justify-between mb-2">
      <h2 id="announcement-settings-title" class="text-lg font-bold flex items-center gap-2">
        <span>📢 侧边栏公告栏 (Announcement)</span>
      </h2>
      <label class="relative inline-flex items-center cursor-pointer">
        <input type="checkbox" bind:checked={siteConfigState.announcementEnable} class="sr-only peer" />
        <div class="w-11 h-6 bg-surface-container peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-primary"></div>
      </label>
    </div>
    <p class="text-xs text-[var(--on-surface-variant)] mb-4">在前台侧边栏顶部展示全站置顶重要通知或标语</p>

    {#if siteConfigState.announcementEnable}
      <div class="space-y-4">
        <div>
          <label for="config-site-announcement-title" class="text-xs font-semibold block mb-1.5">公告栏自定义标题 (可留空)</label>
          <input id="config-site-announcement-title"
            type="text"
            bind:value={siteConfigState.announcementTitle}
            placeholder="特别公告"
            class="w-full px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none"
          />
        </div>
        <div>
          <label for="config-site-announcement-content" class="text-xs font-semibold block mb-1.5">公告正文内容</label>
          <textarea id="config-site-announcement-content"
            bind:value={siteConfigState.announcementContent}
            rows="3"
            placeholder="在此输入公告通知内容..."
            class="w-full p-3 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none"
          ></textarea>
        </div>
        <!-- Announcement Jump Links List -->
        <div class="space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span class="text-xs font-semibold block">公告跳转按钮列表</span>
              <span class="text-[10px] text-[var(--on-surface-variant)]">支持同时配置多个跳转链接（如 GitHub、Steam、Facebook 等）</span>
            </div>
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="text-[10px] text-[var(--on-surface-variant)]">快捷添加：</span>
              <button
                type="button"
                onclick={() => addAnnouncementLinkPreset("github")}
                class="px-2 py-0.5 rounded bg-[var(--surface-container-high)] text-[11px] hover:bg-[var(--surface-container-highest)] transition-colors"
              >
                + GitHub
              </button>
              <button
                type="button"
                onclick={() => addAnnouncementLinkPreset("steam")}
                class="px-2 py-0.5 rounded bg-[var(--surface-container-high)] text-[11px] hover:bg-[var(--surface-container-highest)] transition-colors"
              >
                + Steam
              </button>
              <button
                type="button"
                onclick={() => addAnnouncementLinkPreset("facebook")}
                class="px-2 py-0.5 rounded bg-[var(--surface-container-high)] text-[11px] hover:bg-[var(--surface-container-highest)] transition-colors"
              >
                + Facebook
              </button>
              <button
                type="button"
                onclick={addCustomAnnouncementLink}
                class="px-2 py-0.5 rounded bg-primary/10 text-primary text-[11px] hover:bg-primary/20 transition-colors"
              >
                + 自定义
              </button>
            </div>
          </div>

          {#if siteConfigState.announcementLinks && siteConfigState.announcementLinks.length > 0}
            <div class="space-y-2">
              {#each siteConfigState.announcementLinks as link, idx}
                <div class="flex items-center gap-2 p-2.5 rounded-xl bg-[var(--surface-container-low)] border border-[var(--outline-variant)]/20 text-xs">
                  <div class="w-1/3">
                    <label for="config-notice-link-text-{idx}" class="text-[9px] text-[var(--on-surface-variant)] block mb-0.5">按钮名称</label>
                    <input id="config-notice-link-text-{idx}"
                      type="text"
                      bind:value={link.text}
                      placeholder="如 GitHub"
                      class="w-full px-2.5 py-1 rounded-md border border-[var(--outline-variant)]/30 bg-[var(--surface)] text-xs font-semibold outline-none"
                    />
                  </div>
                  <div class="flex-1">
                    <label for="config-notice-link-url-{idx}" class="text-[9px] text-[var(--on-surface-variant)] block mb-0.5">跳转 URL</label>
                    <input id="config-notice-link-url-{idx}"
                      type="text"
                      bind:value={link.url}
                      placeholder="https://..."
                      class="w-full px-2.5 py-1 rounded-md border border-[var(--outline-variant)]/30 bg-[var(--surface)] text-xs outline-none font-mono"
                    />
                  </div>
                  <button
                    type="button"
                    onclick={() => removeAnnouncementLink(idx)}
                    class="mt-3 p-1.5 text-error hover:bg-error/10 rounded-md transition-colors"
                    title="删除此跳转链接"
                  >
                    <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
                  </button>
                </div>
              {/each}
            </div>
          {:else}
            <p class="text-xs text-[var(--on-surface-variant)] italic py-1">暂无跳转链接，点击上方快捷按钮添加</p>
          {/if}
        </div>
      </div>
    {/if}
  </fieldset>

  <!-- Music Player Settings -->
  <fieldset disabled={settingsLocked} aria-label={at.musicPlayer} class="min-w-0 p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm">
    <div class="flex items-center justify-between mb-2">
      <h2 class="text-lg font-bold flex items-center gap-2">
        <span>🎵 {at.musicPlayer}</span>
      </h2>
      <label class="relative inline-flex items-center cursor-pointer">
        <input type="checkbox" aria-label={at.musicPlayer} bind:checked={siteConfigState.musicEnable} class="sr-only peer" />
        <div class="w-11 h-6 bg-surface-container peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-primary"></div>
      </label>
    </div>
    <p class="text-xs text-[var(--on-surface-variant)] mb-4">{at.musicSources}</p>

    {#if siteConfigState.musicEnable}
      <div class="space-y-4">
        <label class="flex gap-3 items-start cursor-pointer rounded-2xl bg-[var(--surface-container-low)] p-4">
          <input type="checkbox" class="w-4 h-4 mt-0.5 accent-primary shrink-0" bind:checked={siteConfigState.musicAutoplay} />
          <span class="grid gap-1 text-xs">
            <strong>{at.musicAutoplay}</strong>
            <span class="text-[var(--on-surface-variant)]">{at.autoplayHelp}</span>
          </span>
        </label>
        <div class="grid gap-1.5">
          <label for="config-site-music-return" class="text-xs font-semibold">{at.musicReturn}</label>
          <select id="config-site-music-return" bind:value={siteConfigState.musicReturnMode}
            class="w-full min-w-0 px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm">
            <option value="resume">{at.musicResume}</option>
            <option value="restart">{at.musicRestart}</option>
            <option value="first">{at.musicFirst}</option>
          </select>
          <p class="text-xs text-[var(--on-surface-variant)]">{at.returnHelp}</p>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label for="config-site-music-provider" class="text-xs font-semibold block mb-1.5">{music.source}</label>
            <select id="config-site-music-provider"
              bind:value={siteConfigState.musicProvider}
              class="w-full px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none"
            >
              <option value="mixed">{music.mixed}</option>
              <option value="meting">{music.meting}</option>
              <option value="local">{music.local}</option>
            </select>
          </div>
          <div>
            <label for="config-site-music-volume" class="text-xs font-semibold block mb-1.5">{music.volume} ({Math.round(siteConfigState.musicVolume * 100)}%)</label>
            <input id="config-site-music-volume"
              type="range"
              min="0"
              max="1"
              step="0.05"
              bind:value={siteConfigState.musicVolume}
              class="w-full accent-primary mt-2"
            />
          </div>
        </div>

        {#if siteConfigState.musicProvider === 'meting' || siteConfigState.musicProvider === 'mixed'}
          <div class="p-4 rounded-2xl bg-[var(--surface-container-low)] border border-[var(--outline-variant)]/20 space-y-3">
            <h3 class="text-xs font-bold text-primary">{music.playlist}</h3>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label for="config-site-music-meting-server" class="text-xs font-semibold block mb-1">{music.platform}</label>
                <select id="config-site-music-meting-server"
                  bind:value={siteConfigState.musicMetingServer}
                  class="w-full px-3 py-2 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface)] text-sm outline-none"
                >
                  <option value="netease">{music.netease}</option>
                  <option value="tencent">{music.tencent}</option>
                  <option value="kugou">{music.kugou}</option>
                </select>
              </div>
              <div>
                <label for="config-site-music-meting-id" class="text-xs font-semibold block mb-1">{music.id}</label>
                <input id="config-site-music-meting-id"
                  type="text"
                  bind:value={siteConfigState.musicMetingId}
                  placeholder="8152976493"
                  class="w-full px-3 py-2 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface)] text-sm outline-none"
                />
              </div>
            </div>
          </div>
        {/if}

        {#if siteConfigState.musicProvider === 'local' || siteConfigState.musicProvider === 'mixed'}
          <div class="space-y-3">
            <div class="flex flex-wrap gap-2 items-center justify-between">
              <span class="text-xs font-bold text-[var(--on-surface)]">{music.tracks} ({siteConfigState.musicTracks?.length || 0})</span>
              <button
                onclick={addMusicTrack}
                class="px-3 py-1.5 rounded-xl bg-primary/10 hover:bg-primary/20 text-primary text-xs font-semibold flex items-center gap-1 transition-colors"
              >
                <svg class="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4"/></svg>
                <span>{music.add}</span>
              </button>
            </div>

            <div class="track-list space-y-2 max-h-80 overflow-y-auto pr-1">
              {#each siteConfigState.musicTracks as track, idx}
                <div class="p-3.5 rounded-2xl bg-[var(--surface-container-low)] border border-[var(--outline-variant)]/20 flex flex-col sm:flex-row items-start sm:items-center gap-3">
                  <img src={track.cover || "/assets/images/music/dazbee.webp"} alt={track.title} class="w-10 h-10 rounded-xl object-cover shrink-0 bg-surface" />
                  <div class="track-fields grid grid-cols-1 sm:grid-cols-2 gap-2 flex-1 min-w-0 w-full">
                    <input
                      type="text"
                      bind:value={track.title}
                      aria-label={music.title} placeholder={music.title}
                      class="px-3 py-1.5 rounded-lg border border-[var(--outline-variant)]/20 bg-[var(--surface)] text-xs font-semibold outline-none"
                    />
                    <input
                      type="text"
                      bind:value={track.artist}
                      aria-label={music.artist} placeholder={music.artist}
                      class="px-3 py-1.5 rounded-lg border border-[var(--outline-variant)]/20 bg-[var(--surface)] text-xs outline-none"
                    />
                    <div class="flex items-center gap-1 flex-wrap min-w-0">
                      <input
                        type="text"
                        bind:value={track.source}
                        oninput={() => trackEditor.edit(track, "source")}
                        onchange={() => probeTrackDuration(track)}
                        aria-label={music.audio} placeholder={music.audio}
                        class="w-full px-3 py-1.5 rounded-lg border border-[var(--outline-variant)]/20 bg-[var(--surface)] text-xs outline-none font-mono min-w-0"
                      />
                      <StoragePicker lang={adminLang} bind:value={mediaStorage} onchange={changeMediaStorage} label={at.writing.destination} uploadOnly />
                      <label class="cursor-pointer p-1.5 rounded-lg bg-primary/10 text-primary hover:bg-primary/20 transition-colors text-[10px] shrink-0 font-medium" title={music.uploadAudio}>
                        <span>🎵 {music.upload}</span>
                        <input type="file" accept="audio/*,.mp3,.flac,.wav,.ogg,.m4a,.aac" aria-label={music.uploadAudio} class="sr-only" onchange={(e) => uploadTrackField(e, track, "source")} />
                      </label>
                      {#if track.source}
                        <button type="button" onclick={() => copyToClipboard(track.source)} class="p-1.5 rounded-lg border border-[var(--outline-variant)]/20 hover:bg-[var(--surface-container)] text-[var(--on-surface-variant)] text-[10px] shrink-0" title={music.copyAudio} aria-label={music.copyAudio}>
                          📋
                        </button>
                      {/if}
                    </div>
                    <div class="flex flex-wrap items-center gap-1.5">
                      <input
                        type="number"
                        min="0"
                        bind:value={track.duration}
                        oninput={() => trackEditor.edit(track, "duration")}
                        aria-label={music.duration} placeholder={music.duration}
                        class="w-24 px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/20 bg-[var(--surface)] text-xs outline-none font-mono"
                        title={music.duration}
                      />
                      <button
                        type="button"
                        onclick={() => probeTrackDuration(track)}
                        class="px-2 py-1.5 rounded-lg bg-primary/10 hover:bg-primary/20 text-primary text-[10px] font-semibold shrink-0 transition-colors"
                        title={music.detect}
                      >
                        ⏱️ {music.detect}
                      </button>
                      {#if track.duration}
                        <span class="text-[10px] text-[var(--on-surface-variant)]">
                          ({Math.floor(track.duration / 60)}:{String(track.duration % 60).padStart(2, "0")})
                        </span>
                      {/if}
                    </div>
                    <div class="flex items-center gap-1 flex-wrap min-w-0">
                      <input
                        type="text"
                        bind:value={track.cover}
                        oninput={() => trackEditor.edit(track, "cover")}
                        aria-label={music.cover} placeholder={music.cover}
                        class="w-full px-3 py-1.5 rounded-lg border border-[var(--outline-variant)]/20 bg-[var(--surface)] text-xs outline-none font-mono min-w-0"
                      />
                      <StoragePicker lang={adminLang} bind:value={mediaStorage} onchange={changeMediaStorage} label={at.writing.destination} uploadOnly />
                      <label class="cursor-pointer p-1.5 rounded-lg bg-primary/10 text-primary hover:bg-primary/20 transition-colors text-[10px] shrink-0 font-medium" title={music.uploadCover}>
                        <span>🖼️ {music.upload}</span>
                        <input type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" aria-label={music.uploadCover} class="sr-only" onchange={(e) => uploadTrackField(e, track, "cover")} />
                      </label>
                      {#if track.cover}
                        <button type="button" onclick={() => copyToClipboard(track.cover)} class="p-1.5 rounded-lg border border-[var(--outline-variant)]/20 hover:bg-[var(--surface-container)] text-[var(--on-surface-variant)] text-[10px] shrink-0" title={music.copyCover} aria-label={music.copyCover}>
                          📋
                        </button>
                      {/if}
                    </div>
                    <details class="mt-1 text-xs">
                      <summary class="cursor-pointer py-2 font-medium text-[var(--primary)]">{at.composer.trackLyrics}</summary>
                      <textarea rows="5" maxlength="10000" aria-label={at.composer.trackLyrics}
                        placeholder={at.composer.lyricsHint} bind:value={track.lyrics}
                        class="w-full p-3 rounded-xl border border-[var(--outline-variant)]/40 bg-[var(--surface-container-low)] text-sm leading-relaxed"></textarea>
                      <p class="mt-1 text-[var(--on-surface-variant)]">{at.composer.lyricsHint}</p>
                    </details>
                  </div>
                  <button
                    onclick={() => removeMusicTrack(idx)}
                    class="p-2 text-error hover:bg-error/10 rounded-xl transition-colors shrink-0"
                    title={music.remove} aria-label={music.remove}
                  >
                    <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
                  </button>
                </div>
              {/each}
            </div>
          </div>
        {/if}
      </div>
    {/if}
  </fieldset>

  <!-- Seed & Presets Sync Management -->
  <fieldset disabled={settingsLocked || uploading || isSavingAllSettings} aria-labelledby="presets-settings-title" class="min-w-0 p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm">
    <h2 id="presets-settings-title" class="text-lg font-bold mb-1 flex items-center gap-2">
      <span>📦 预设示例数据与数据库同步</span>
    </h2>
    <p class="text-xs text-[var(--on-surface-variant)] mb-4">
      一键将 22 篇示例博文、6 条随想动态、精选画廊相册、友链及背景图同步写入 D1 数据库。数据库为前台唯一事实来源，所有预设均可在后台增删改查。
    </p>

    <div class="flex flex-wrap gap-3">
      <button
        onclick={() => handleSeedPresets(false)}
        class="px-5 py-2.5 rounded-full border border-primary/40 bg-primary/10 text-primary font-semibold text-xs hover:bg-primary/20 active:scale-98 transition-all flex items-center gap-2"
      >
        <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"/></svg>
        <span>补充同步预设数据 (不覆盖已有数据)</span>
      </button>
      <button
        onclick={() => handleSeedPresets(true)}
        class="px-5 py-2.5 rounded-full border border-error/40 bg-error/10 text-error font-semibold text-xs hover:bg-error/20 active:scale-98 transition-all flex items-center gap-2"
      >
        <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"/></svg>
        <span>一键重置恢复全部预设示例</span>
      </button>
    </div>
  </fieldset>

  <!-- Save Button -->
  <button
    onclick={() => saveSettings()}
    aria-busy={isSavingAllSettings} disabled={uploading || isSavingAllSettings || settingsLocked}
    class="px-8 py-3 rounded-full bg-primary text-on-primary font-bold text-sm shadow-md hover:brightness-105 active:scale-98 transition-all flex items-center gap-2 disabled:opacity-50"
  >
    {#if isSavingAllSettings}
      <svg class="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"></path></svg>
      <span>{at.savingSettings}</span>
    {:else}
      <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/></svg>
      <span>{at.saveAllSettings}</span>
    {/if}
  </button>
</div>

<style>
  .settings-recovery {
    display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:.75rem;
    padding:.75rem 1rem; border-radius:1rem; background:var(--surface-container); font-size:.9rem;
  }
  fieldset:disabled { opacity:.7; }
  fieldset:disabled :is(input,select,textarea,button,label) { cursor:not-allowed; }
  .track-fields > input { min-width: 0; width: 100%; }
  .track-fields label:focus-within { outline: 2px solid var(--primary); }
  @media (pointer: coarse), (max-width: 767px) {
    .track-list button, .track-fields label { min-height: 44px; min-width: 44px; display: inline-grid; place-items: center; }
    .track-fields input:not([type="file"]), .track-fields textarea { min-height: 44px; font-size: 16px; }
  }
  [data-navigation-settings] { border: 1px solid color-mix(in srgb,var(--outline-variant) 35%,transparent); border-radius: 1.5rem; padding: 1rem 1.3rem; background: var(--surface); font-size: .89rem; }
  [data-navigation-settings] > summary { font-weight: 650; font-size: 1.12rem; cursor: pointer; padding-block: .55rem; }
</style>

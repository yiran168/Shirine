import { fitsContentRow, tooLarge } from "../../../shared/content-size";
import { legalKey, publicLegal, storedLegal } from "../core/legal-pages";
import { legalIds, parseLegal } from "../../../shared/legal-pages";
import { Hono } from "hono";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { Env, Variables } from "../types";
import { getDb, schema } from "../db";
import { AIInputError, hasAIUpdate, prepareAIUpdate } from "../core/ai-config";
import { requireAdmin } from "../core/middleware";
import { commentTurnstileEnabled, recoveryTurnstileEnabled } from "../core/turnstile";
import { sanitizeR2Url } from "../utils/url";
import { defaultR2Origin } from "../core/r2-config";
import { readGlass, validGlass } from "../../../shared/appearance";
import { validBannerFocus } from "../../../shared/cover-focus";
import { navigationIssue, pageKey, safeNavigation } from "../../../shared/navigation";
import { canManage } from "../../../shared/workspace-access";
import { musicTrackError, trackId, validMusicReturnMode } from "../../../shared/music";
import { defaultProfileLinks } from "../../../shared/profile-links";
import { defaultCursorEffect, readCursorEffect, sameCursor, validCursorEffect, type CursorEffect } from "../../../shared/cursor-effect";
import { defaultMascotLibrary, defaultMascotModel, mascotLibraryIssue, mascotPath, readMascotLibrary } from "../../../shared/mascot-models";

export const configRouter = new Hono<{ Bindings: Env; Variables: Variables }>();

// Default Site Configs (Material 3 Expressive Dynamic Theme)
export const defaultSiteConfig = {
  site: {
    site: "",
    base: "/",
    title: "Shirine",
    subtitle: "A Material 3 Expressive dynamic blog",
    githubUrl: "https://github.com/yiran168/Shirine",
    lang: "zh_CN",
    timeZone: "Asia/Shanghai",
    publicR2Url: "",
    liquidGlassMode: "none",
    cursorEffect: defaultCursorEffect(),
    topAppBar: { contentAlign: "center" },
    displaySettings: {
      colorStyle: true,
      colorSpec: true,
      wallpaperMode: true,
      layoutMode: true,
      reduceMotion: true,
      texture: true,
    },
    themeColor: {
      hue: 240,
      fixed: false,
      style: "tonalSpot",
      spec: "2025",
    },
    wallpaperMode: { defaultMode: "banner" },
    texture: {
      enable: true,
      defaultPreset: "starlight",
      defaultOpacity: 0.12,
      allowMotion: true,
    },
    banner: {
      src: {
        desktop: ["/assets/images/banner/desktop/1.webp"],
        mobile: ["/assets/images/banner/mobile/1.webp"],
      },
      position: "center",
      dim: { enable: true, opacity: 0.24 },
      homeText: {
        enable: true,
        title: "Shirine",
        subtitle: [
          "特別なことはないけど、君がいると十分です",
          "今でもあなたは私の光",
          "君ってさ、知らないうちに我的毎日になってたよ",
          "君と話すと、なんか毎日がちょっと楽しくなるんだ",
          "今日はなんでもない日。でも、ちょっとだけいい日",
        ],
        typewriter: {
          enable: true,
          speed: 100,
          deleteSpeed: 50,
          pauseTime: 2000,
          loop: true,
        },
      },
      carousel: {
        enable: true,
        interval: 6000,
        fadeDuration: 1200,
      },
    },
  },
  profile: {
    avatar: "/assets/images/demo-avatar.webp",
    name: "Shirine",
    bio: "The rain remembers what the sky forgot to say.",
    links: defaultProfileLinks(),
  },
  announcement: {
    enable: true,
    title: "",
    content: "The only way to do great work is to love what you do",
    links: [
      { text: "GitHub", url: "https://github.com/yiran168/Shirine", external: true, enable: true },
      { text: "Steam", url: "https://store.steampowered.com", external: true, enable: true },
      { text: "Facebook", url: "https://www.facebook.com", external: true, enable: true },
    ],
    link: {
      enable: true,
      text: "GitHub",
      url: "https://github.com/yiran168/Shirine",
    },
  },
  music: {
    enable: true,
    autoplay: true,
    returnMode: "resume",
    provider: "mixed",
    defaultVolume: 0.7,
    defaultMode: "sequence",
    meting: {
      server: "netease",
      type: "playlist",
      id: "14164869977",
    },
    tracks: [
      {
        id: "dazbee",
        title: "口笛で愛は歌えない",
        artist: "Dazbee",
        cover: "/assets/images/music/dazbee.webp",
        source: "/assets/music/url/dazbee.mp3",
        duration: 241,
      },
      {
        id: "hitori",
        title: "ひとり上手",
        artist: "Kaya",
        cover: "/assets/images/music/hitori.webp",
        source: "/assets/music/url/hitori.mp3",
        duration: 253,
      },
      {
        id: "xryx",
        title: "眩耀夜行",
        artist: "スリーズブーケ",
        cover: "/assets/images/music/xryx.webp",
        source: "/assets/music/url/xryx.mp3",
        duration: 245,
      },
      {
        id: "cl",
        title: "春雷の頃",
        artist: "22/7",
        cover: "/assets/images/music/cl.webp",
        source: "/assets/music/url/cl.mp3",
        duration: 242,
      },
    ],
  },
  sidebar: {
    widgets: {
      profile: { enable: true, priority: 1 },
      announcement: {
        enable: true,
        priority: 2,
        title: "公告",
        content: "欢迎来到 Shirine！基于 Cloudflare 全栈架构的唯美动态博客。",
      },
      categories: { enable: true, priority: 3 },
      tags: { enable: true, priority: 4 },
      recentPosts: { enable: true, priority: 5, limit: 5 },
    },
  },
  footer: {
    startYear: 2026,
    enableHtmlInject: false,
    links: [],
  },
  compass: [
    {
      key: "dev",
      name: "Development",
      icon: "material-symbols:code-rounded",
      blurb: "Sites I keep open while writing code",
      entries: [
        {
          label: "GitHub",
          href: "https://github.com",
          note: "Code hosting & collaboration",
          icon: "fa6-brands:github",
        },
        {
          label: "MDN",
          href: "https://developer.mozilla.org",
          note: "Authoritative web docs",
          icon: "material-symbols:menu-book-rounded",
        },
        {
          label: "Stack Overflow",
          href: "https://stackoverflow.com",
          note: "Q&A and debugging",
          icon: "fa6-brands:stack-overflow",
        },
      ],
    },
    {
      key: "design",
      name: "Design",
      icon: "material-symbols:palette-outline-rounded",
      blurb: "Colors, icons and inspiration",
      entries: [
        {
          label: "Iconify",
          href: "https://icon-sets.iconify.design",
          note: "Searchable open-source icon sets",
        },
        {
          label: "Material Symbols",
          href: "https://fonts.google.com/icons",
          note: "Official M3 icon set",
          icon: "material-symbols:star-rounded",
        },
        {
          label: "Excalidraw",
          href: "https://excalidraw.com",
          note: "Hand-drawn whiteboard collaboration",
        },
      ],
    },
    {
      key: "tools",
      name: "Tools",
      icon: "material-symbols:build-outline-rounded",
      entries: [
        {
          label: "Squoosh",
          href: "https://squoosh.app",
          note: "Image compression & conversion",
        },
        {
          label: "Regex101",
          href: "https://regex101.com",
          note: "Regex testing & debugging",
        },
      ],
    },
    {
      key: "reads",
      name: "Reading",
      icon: "material-symbols:auto-stories-outline-rounded",
      blurb: "Tech news, essays and deep reads",
      entries: [
        { label: "Hacker News", href: "https://news.ycombinator.com", note: "Silicon Valley tech & startup discussions", icon: "fa6-brands:y-combinator" },
        { label: "V2EX", href: "https://www.v2ex.com", note: "Way to explore geek community", icon: "material-symbols:forum-rounded" },
        {
          label: "Solidot",
          href: "https://www.solidot.org",
          note: "Open source, privacy & science news",
          icon: "material-symbols:newspaper-rounded",
        },
      ],
    },
    {
      key: "community",
      name: "Community",
      icon: "material-symbols:groups-outline-rounded",
      blurb: "Developer communities and discussions",
      entries: [
        {
          label: "Reddit",
          href: "https://www.reddit.com",
          note: "The front page of the internet",
          icon: "fa6-brands:reddit",
        },
        {
          label: "Bilibili",
          href: "https://www.bilibili.com",
          note: "Video sharing and ACG community",
          icon: "fa6-brands:bilibili",
        },
        {
          label: "Discord",
          href: "https://discord.com",
          note: "Chat, voice & developer communities",
          icon: "fa6-brands:discord",
        },
        {
          label: "GitHub Trending",
          href: "https://github.com/trending",
          note: "Explore trending open source projects",
          icon: "fa6-brands:github",
        },
      ],
    },
    {
      key: "entertainment",
      name: "Entertainment",
      icon: "material-symbols:sports-esports-outline-rounded",
      blurb: "Anime, gaming, music and leisure",
      entries: [
        {
          label: "Bangumi",
          href: "https://bgm.tv",
          note: "ACG tracking & review database",
          icon: "material-symbols:tv-rounded",
        },
        {
          label: "Steam",
          href: "https://store.steampowered.com",
          note: "PC digital gaming platform",
          icon: "fa6-brands:steam",
        },
        {
          label: "NetEase Cloud Music",
          href: "https://music.163.com",
          note: "Music streaming & curated playlists",
          icon: "material-symbols:music-note-rounded",
        },
        {
          label: "YouTube",
          href: "https://www.youtube.com",
          note: "Global video sharing & livestreams",
          icon: "fa6-brands:youtube",
        },
      ],
    },
  ],
  anime: [
    {
      title: "Lycoris Recoil",
      cover: "/assets/anime/lkls.webp",
      link: "https://www.bilibili.com/bangumi/media/md28338623",
      status: "completed",
      rating: 9.8,
      progress: { watched: 12, total: 12 },
      description: "Girl's gunfight",
      year: "2022",
      studio: "A-1 Pictures",
      genres: ["Action", "Slice of Life"],
      period: { start: "2022-07", end: "2022-09" },
    },
    {
      title: "Yowamushi Pedal",
      cover: "/assets/anime/rynh.webp",
      link: "https://www.bilibili.com/bangumi/media/md2590",
      status: "watching",
      rating: 9.5,
      progress: { watched: 8, total: 12 },
      description: "Girl's daily life, sweet and healing",
      year: "2015",
      studio: "Nexus",
      genres: ["Daily life", "Healing"],
      period: { start: "2015-07", end: "2015-09" },
    },
    {
      title: "Asteroid in Love",
      cover: "/assets/anime/laxxx.webp",
      link: "https://www.bilibili.com/bangumi/media/md28224128",
      status: "watching",
      rating: 9.2,
      progress: { watched: 5, total: 12 },
      description: "Meeting girls among the stars, pure love and healing",
      year: "2020",
      studio: "Doga Kobo",
      genres: ["Romance", "Healing"],
      period: { start: "2020-01", end: "2020-03" },
    },
    {
      title: "Is the Order a Rabbit?",
      cover: "/assets/anime/tz1.webp",
      link: "https://www.bilibili.com/bangumi/media/md2762",
      status: "planned",
      rating: 9.0,
      progress: { watched: 12, total: 12 },
      description: "A group of girls' warm daily life",
      year: "2014",
      studio: "White Fox",
      genres: ["Daily life", "Healing"],
      period: { start: "2014-04", end: "2014-06" },
    },
    {
      title: "The Secret of the Magic Girl",
      cover: "/assets/anime/cmmn.webp",
      link: "https://www.bilibili.com/bangumi/media/md26625039",
      status: "watching",
      rating: 9.0,
      progress: { watched: 8, total: 12 },
      description: "Muli, Muli!",
      year: "2024",
      studio: "C2C",
      genres: ["Daily life", "Healing", "Magic"],
      period: { start: "2025-07", end: "2025-10" },
    },
  ],
  projects: [
    {
      key: "shirine",
      title: "Shirine",
      summary: "An Astro blog theme shaped around an M3E component system, expressive content, and resilient client navigation.",
      category: "theme",
      phase: "building",
      technologies: ["Astro", "Svelte", "TypeScript", "Tailwind CSS"],
      icon: "material-symbols:deployed-code-outline-rounded",
      cover: "/assets/projects/shirine.webp",
      coverAlt: "Shirine theme homepage preview",
      featured: true,
      repository: "https://github.com/yiran168/Shirine",
      year: "2026",
      enable: true,
    },
    {
      key: "folkpatch",
      title: "FolkPatch",
      summary: "A kernel-level root solution for Android, built on APatch.",
      category: "android",
      phase: "building",
      technologies: ["Kotlin", "APatch", "Android"],
      icon: "material-symbols:terminal-rounded",
      repository: "https://github.com/LyraVoid/FolkPatch",
      year: "2025",
      enable: true,
    },
    {
      key: "kernelpatch",
      title: "KernelPatch",
      summary: "A kernel patch framework that powers APatch-style root on Android by loading code into the running kernel.",
      category: "android",
      phase: "shipped",
      technologies: ["C", "Linux Kernel", "Android"],
      icon: "material-symbols:extension-outline-rounded",
      repository: "https://github.com/lyravoid/KernelPatch",
      year: "2024",
      enable: true,
    },
  ],
  devices: [
    {
      id: "macbook-pro-16",
      name: 'MacBook Pro 16"',
      brand: "Apple",
      category: "desk",
      status: "active",
      specs: "M3 Max / 64GB / 2TB",
      description: "Primary workstation for development, design, and heavy rendering workloads.",
      icon: "material-symbols:laptop-mac-rounded",
      featured: true,
      year: "2024",
      link: "https://www.apple.com/macbook-pro/",
      enable: true,
    },
    {
      id: "iphone-16-pro",
      name: "iPhone 16 Pro",
      brand: "Apple",
      category: "mobile",
      status: "active",
      specs: "Natural Titanium / 256GB",
      description: "Daily driver smartphone with outstanding cameras and a smooth 120Hz ProMotion display.",
      icon: "material-symbols:phone-iphone",
      featured: true,
      year: "2024",
      enable: true,
    },
    {
      id: "sony-wh1000xm5",
      name: "Sony WH-1000XM5",
      brand: "Sony",
      category: "audio",
      status: "active",
      specs: "Silver / ANC / LDAC",
      description: "Industry-leading noise-canceling headphones for immersive coding sessions and travels.",
      icon: "material-symbols:headphones-rounded",
      year: "2023",
      enable: true,
    },
    {
      id: "custom-keyboard-75",
      name: "Custom 75% Mechanical Keyboard",
      brand: "Custom",
      category: "peripheral",
      status: "active",
      specs: "Anodized Aluminum / Linear Switches",
      description: "Custom gasket-mounted keyboard tuned for deep, quiet typing acoustics.",
      icon: "material-symbols:keyboard-outline-rounded",
      year: "2025",
      enable: true,
    },
    {
      id: "ipad-pro-11",
      name: 'iPad Pro 11"',
      brand: "Apple",
      category: "mobile",
      status: "backup",
      specs: "Space Gray / 128GB",
      description: "Secondary mobile screen and digital notepad for sketching ideas and reading papers.",
      icon: "material-symbols:tablet-mac-rounded",
      year: "2021",
      enable: true,
    },
  ],
  skills: [
    { name: "JavaScript", description: "ES2020+ syntax, async plumbing, and event-driven browser code.", icon: "simple-icons:javascript", category: "frontend", level: "advanced", enable: true },
    { name: "TypeScript", description: "Typed application code and maintainable contracts.", icon: "simple-icons:typescript", category: "frontend", level: "expert", enable: true },
    { name: "Astro", description: "Content-focused sites with fast server-rendered output.", icon: "simple-icons:astro", category: "frontend", level: "advanced", enable: true },
    { name: "Svelte", description: "Focused interactive islands and component systems.", icon: "simple-icons:svelte", category: "frontend", level: "advanced", enable: true },
    { name: "React", description: "Composable component trees with hooks and client state.", icon: "simple-icons:react", category: "frontend", level: "intermediate", enable: true },
    { name: "Vue", description: "Progressive component authoring for rapid single-page apps.", icon: "simple-icons:vuedotjs", category: "frontend", level: "intermediate", enable: true },
    { name: "Tailwind CSS", description: "Utility-first styling for rapidly composed interfaces.", icon: "simple-icons:tailwindcss", category: "frontend", level: "advanced", enable: true },
    { name: "Sass", description: "Nesting, variables, and mixins for maintainable stylesheets.", icon: "simple-icons:sass", category: "frontend", level: "intermediate", enable: true },
    { name: "Node.js", description: "Build tooling, services, and content pipelines.", icon: "simple-icons:nodedotjs", category: "backend", level: "advanced", enable: true },
    { name: "Python", description: "Scripting, data wrangling, and service automation.", icon: "simple-icons:python", category: "backend", level: "intermediate", enable: true },
    { name: "Java", description: "Typed OO code for larger service and tooling layers.", icon: "simple-icons:openjdk", category: "backend", level: "intermediate", enable: true },
    { name: "Go", description: "Concurrent services and small high-performance tools.", icon: "simple-icons:go", category: "backend", level: "beginner", enable: true },
    { name: "Rust", description: "Memory-safe systems code and performance-critical paths.", icon: "simple-icons:rust", category: "backend", level: "beginner", enable: true },
    { name: "C++", description: "Native modules and performance-sensitive components.", icon: "simple-icons:cplusplus", category: "backend", level: "beginner", enable: true },
    { name: "C", description: "Low-level systems work close to the runtime.", icon: "simple-icons:c", category: "backend", level: "beginner", enable: true },
    { name: "Playwright", description: "User-facing regression and accessibility testing.", icon: "simple-icons:playwright", category: "tooling", level: "advanced", enable: true },
  ],
  timeline: [
    {
      title: "Shirine Theme M3E Major Architecture Upgrade",
      date: "2026.08",
      category: "milestone",
      subtitle: "Open Source Project",
      description:
        "Refactored the entire blog theme into a Material 3 Expressive atomic component system with token-driven styling, complete keyboard navigation, and full accessibility compliance.",
      highlights: [
        "Implemented dynamic HCT palette calculation and state layer tokens",
        "Added multi-page capabilities: Timeline, Skills, Projects, and Protected Albums",
        "Zero-error strict type-checking and automated visual regression locks",
      ],
      tags: ["Astro", "Svelte 5", "M3E", "Tailwind 4"],
      links: [
        {
          label: "GitHub Repository",
          url: "https://github.com/yiran168/Shirine",
          icon: "fa6-brands:github",
        },
      ],
      icon: "material-symbols:rocket-launch-rounded",
      featured: true,
      enable: true,
    },
    {
      title: "Senior Frontend Engineer",
      date: "2025.03 – Present",
      category: "career",
      subtitle: "Technology Lab",
      location: "Tokyo, Japan",
      description:
        "Leading frontend architecture, web performance optimization, and interactive design system development for modern web platforms.",
      highlights: [
        "Spearheaded design system unification across web products",
        "Reduced core bundle load times by 40% using modern SSR and asset pipelines",
      ],
      tags: ["TypeScript", "Architecture", "Performance", "Design System"],
      icon: "material-symbols:work-rounded",
      featured: true,
      enable: true,
    },
    {
      title: "Full-Stack Web Application Launch",
      date: "2024.11",
      category: "project",
      subtitle: "Independent Creation",
      description:
        "Designed and built an end-to-end creative workflow application with real-time collaboration and cloud synchronization.",
      highlights: [
        "Designed intuitive fluid canvas interface with low-latency interaction",
        "Built serverless backend APIs with edge caching and relational persistence",
      ],
      tags: ["Svelte", "Node.js", "PostgreSQL", "Cloudflare"],
      icon: "material-symbols:deployed-code-outline-rounded",
      enable: true,
    },
    {
      title: "Computer Science & Engineering Degree",
      date: "2020.09 – 2024.06",
      category: "education",
      subtitle: "University of Technology",
      location: "Hangzhou, China",
      description:
        "Focused on computer systems, software engineering, human-computer interaction, and distributed architectures.",
      highlights: [
        "Graduated with honors and outstanding graduate thesis award",
        "Led university open source student community and hackathons",
      ],
      tags: ["Computer Science", "Algorithms", "Software Engineering"],
      icon: "material-symbols:school-rounded",
      enable: true,
    },
    {
      title: "Started Personal Blog & Tech Notes",
      date: "2022.04",
      category: "life",
      subtitle: "First Step into Tech Writing",
      description:
        "Published my first article online and began documenting frontend exploration, creative coding, and personal reflections.",
      tags: ["Blogging", "Writing", "Open Web"],
      icon: "material-symbols:edit-note-rounded",
      enable: true,
    },
  ],
  friendApplyInfo: {
    name: "Shirine",
    url: "https://github.com/yiran168/Shirine",
    avatar: "/assets/images/demo-avatar.webp",
    desc: "The rain remembers what the sky forgot to say.",
  },
};

// Default System Configs
export const defaultSystemConfig = {
  registration: { enabled: true },
  checkin_rule: {
    mode: "fixed", // "fixed" | "random"
    fixedPoints: 10,
    randomMin: 5,
    randomMax: 20,
  },
  turnstile: {
    enabled: false,
    siteKey: "",
    secretKey: "",
  },
  i18n: {
    defaultLang: "zh_CN",
  },
  live2d: {
    guestEnabled: true,
    adminEnabled: true,
    lang: "zh_CN",
    model: defaultMascotModel,
    models: defaultMascotLibrary(),
    quotes: [
      "欢迎来到 Shirine！",
      "今天也是美好的一天～",
      "有什么想和我聊聊的吗？",
      "看文章累了就伸个懒腰吧！",
      "点击右下角按钮可以返回顶部哦～",
      "我会一直在这里陪着你的！",
    ],
  },
  ai_config: {
    apiUrl: "https://api.openai.com/v1",
    apiKey: "",
    model: "gpt-4o-mini",
  },
  publicR2Url: "",
};

function readMascotSettings(value: any) {
  const fallback = defaultSystemConfig.live2d;
  const lines = value?.quotes;
  return {
    guestEnabled: (value?.guestEnabled ?? value?.guestEnable) !== false,
    adminEnabled: (value?.adminEnabled ?? value?.adminEnable) !== false,
    model: mascotPath(value?.model) || defaultMascotModel,
    lang: ["zh_CN", "zh_TW", "en", "ja"].includes(value?.lang) ? String(value.lang) : fallback.lang,
    quotes: Array.isArray(lines) ? lines.filter((line): line is string => typeof line === "string")
      : typeof lines === "string" ? lines.split("\n").map(s => s.trim()).filter(Boolean) : fallback.quotes,
    models: readMascotLibrary(value?.models),
  };
}

// Check the complete model submission before writing any of the other settings.
// Older clients can send the domain as a nested object or a key/value pair.
function mascotUpdate(body: Record<string, any>) {
  const fields = ["live2dModel", "live2dModels", "live2dGuestEnable", "live2dAdminEnable", "live2dLang", "live2dQuotes"];
  if (fields.some(key => key in body)) {
    return {
      model: body.live2dModel, models: body.live2dModels, lang: body.live2dLang, quotes: body.live2dQuotes,
      guestEnabled: body.live2dGuestEnable, adminEnabled: body.live2dAdminEnable,
    };
  }
  if (body.key !== "live2d" && !("live2d" in body)) return null;
  const obj = body.key === "live2d" ? body.value : body.live2d;
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return { model: "" };
  return {
    model: obj.model, models: obj.models, lang: obj.lang, quotes: obj.quotes,
    guestEnabled: obj.guestEnabled ?? obj.guestEnable, adminEnabled: obj.adminEnabled ?? obj.adminEnable,
  };
}

export function deepMerge<T extends Record<string, any>>(target: T, source: any): T {
  if (source === undefined || source === null) return target;
  if (Array.isArray(source)) return source as unknown as T;
  if (Array.isArray(target)) return (Array.isArray(source) ? source : target) as unknown as T;
  if (typeof source !== "object" || typeof target !== "object") return source;
  const result = { ...target };
  for (const key of Object.keys(source)) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
    const sVal = source[key];
    const tVal = (target as any)[key];
    if (
      sVal &&
      typeof sVal === "object" &&
      !Array.isArray(sVal) &&
      tVal &&
      typeof tVal === "object" &&
      !Array.isArray(tVal)
    ) {
      (result as any)[key] = deepMerge(tVal, sVal);
    } else if (sVal !== undefined) {
      (result as any)[key] = sVal;
    }
  }
  return result;
}

// GET Site Configs
configRouter.get("/site", async (c) => {
  try {
    const db = getDb(c.env.DB);
    const rows = await db.query.siteConfigs.findMany();

    const merged = { ...defaultSiteConfig };
    for (const row of rows) {
      if (row.key === "__proto__" || row.key === "constructor" || row.key === "prototype") continue;
      try {
        const val = JSON.parse(row.value);
        if (row.key in merged) {
          (merged as any)[row.key] = deepMerge((defaultSiteConfig as any)[row.key], val);
        } else {
          (merged as any)[row.key] = val;
        }
      } catch {}
    }

    // Upgrade the previous template address without rewriting stored settings.
    // A service-binding request can have an internal hostname, so SSR uses the
    // frontend request URL to construct public links.
    const flatSite = { ...((merged as any).site || {}) };
    if (!flatSite.site || /^https:\/\/shirine\.(?:pages\.dev|mysqil\.com)\/?$/i.test(flatSite.site)) {
      const requestUrl = new URL(c.req.url);
      flatSite.site = requestUrl.hostname === "shirine-internal" ? "" : requestUrl.origin;
    }
    flatSite.liquidGlassMode = readGlass(flatSite.liquidGlassMode);
    flatSite.cursorEffect = readCursorEffect(flatSite.cursorEffect);
    flatSite.navigation = safeNavigation(flatSite.navigation);
    merged.site = flatSite;
    const r2Row = rows.find(row => row.key === "publicR2Url");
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
      const candidate =
        (typeof (merged as any).publicR2Url === "string" ? (merged as any).publicR2Url : "") ||
        (typeof flatSite.publicR2Url === "string" ? flatSite.publicR2Url : "");
      customPublicR2Url = sanitizeR2Url(candidate);
    }

    const fallbackR2Url = defaultR2Origin(c.env);
    const effectivePublicR2Url = customPublicR2Url || fallbackR2Url;

    // A page needs song metadata only. Never put a playlist of lyrics in SSR props.
    if (Array.isArray(merged.music?.tracks) &&
        !(c.req.query("view") === "music-editor" && canManage(c.get("user")))) {
      merged.music = { ...merged.music, tracks: merged.music.tracks.map((item: any) => {
        if (!item || typeof item !== "object") return item;
        const { lyrics, hasLyrics: _flag, ...track } = item;
        return typeof lyrics === "string" && lyrics.trim() ? { ...track, hasLyrics: true } : track;
      }) };
    }
    const responseData = {
      ...flatSite,
      ...merged,
      publicR2Url: customPublicR2Url,
      effectivePublicR2Url,
      fallbackR2Url,
      title: flatSite.title,
      subtitle: flatSite.subtitle,
      liquidGlassMode: flatSite.liquidGlassMode || "none",
      cursorEffect: flatSite.cursorEffect,
    };

    return c.json({
      success: true,
      data: responseData,
      config: responseData,
    });
  } catch (err: any) {
    const flatDefault = (defaultSiteConfig as any).site || {};
    const user = c.get("user");
    if (user?.role === "admin" || user?.role === "superadmin") {
      return c.json({ success: false, error: "Site settings are temporarily unavailable" }, 503);
    }
    const defaultData = {
      ...flatDefault,
      ...defaultSiteConfig,
      publicR2Url: c.env.PUBLIC_R2_URL || "",
      title: flatDefault.title,
      subtitle: flatDefault.subtitle,
    };
    return c.json({
      success: true,
      data: defaultData,
      config: defaultData,
    });
  }
});

// URL Sanitizer to prevent javascript: / vbscript: / data: active content injection (V8-P0-16, V10-P0-05)
function sanitizeUrl(rawUrl: unknown): string {
  if (typeof rawUrl !== "string") return "#";
  const trimmed = rawUrl.trim();
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith("javascript:") ||
    lower.startsWith("vbscript:") ||
    lower.startsWith("data:")
  ) {
    return "#";
  }
  if (
    lower.startsWith("http://") ||
    lower.startsWith("https://") ||
    lower.startsWith("mailto:") ||
    lower.startsWith("tel:") ||
    lower.startsWith("/") ||
    lower.startsWith("#")
  ) {
    return trimmed;
  }
  // Auto-prefix domains like store.steampowered.com, facebook.com, github.com
  if (/^[a-zA-Z0-9][-a-zA-Z0-9]*\.[a-zA-Z]{2,}/.test(trimmed)) {
    return "https://" + trimmed;
  }
  // Safe relative paths like assets/images/... or ./assets/... (V10-P0-05)
  if (lower.startsWith("assets/") || lower.startsWith("./assets/")) {
    return "/" + trimmed.replace(/^\.\//, "");
  }
  return "#";
}

class CursorConflict extends Error {
  constructor(readonly current: CursorEffect) {
    super("前台默认效果已在其他窗口修改");
  }
}

type ConfigDb = ReturnType<typeof getDb>;

// A domain is one JSON row. Compare the original bytes rather than the
// second-resolution timestamp. Retry against the latest row on a collision.
async function updateConfigRow(
  db: ConfigDb,
  table: typeof schema.siteConfigs | typeof schema.systemConfigs,
  key: string,
  merge: (current: Record<string, unknown>) => object | Promise<object>,
) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const [row] = await db.select({ value: table.value }).from(table).where(eq(table.key, key)).limit(1);
    const current = row ? JSON.parse(row.value) : {};
    if (!current || typeof current !== "object" || Array.isArray(current)) throw new Error("Invalid settings");
    const value = JSON.stringify(await merge(current));
    if (row?.value === value) return;
    const updatedAt = new Date();
    const written = row
      ? await db.update(table).set({ value, updatedAt })
          .where(and(eq(table.key, key), eq(table.value, row.value))).returning({ key: table.key })
      : await db.insert(table).values({ key, value, updatedAt })
          .onConflictDoNothing().returning({ key: table.key });
    if (written.length) return;
  }
  throw new Error("Settings changed while saving");
}

function patchSiteDomain(
  db: ConfigDb,
  key: "site" | "profile" | "announcement" | "music",
  patch: Record<string, unknown>,
  previousCursor?: CursorEffect,
) {
  return updateConfigRow(db, schema.siteConfigs, key, stored => {
    if (previousCursor && validCursorEffect(patch.cursorEffect)) {
      const latest = readCursorEffect(stored.cursorEffect);
      if (!sameCursor(latest, previousCursor) && !sameCursor(latest, patch.cursorEffect)) {
        throw new CursorConflict(latest);
      }
    }
    return deepMerge(deepMerge(defaultSiteConfig[key], stored), patch);
  });
}

class NavigationConflict extends Error {}
configRouter.put("/legal-pages", requireAdmin, async c => {
  const body = await c.req.json().catch(() => null);
  const next = parseLegal(body?.settings);
  const previous = parseLegal(body?.previous);
  if (!previous || !next) return c.json({success:false,error:"请检查页面选择"},400);
  const { available } = await publicLegal(c.env,next);
  if (available.size !== legalIds(next).length) return c.json({success:false,error:"请使用公开、非空且已发布的独立页面"},400);
  try {
    await updateConfigRow(getDb(c.env.DB),schema.systemConfigs,legalKey,stored => {
      const current = JSON.stringify(storedLegal(JSON.stringify(stored)));
      if (JSON.stringify(previous) !== current && JSON.stringify(next) !== current) throw new NavigationConflict();
      return next;
    });
    return c.json({success:true,data:next});
  } catch (error) {
    if (error instanceof NavigationConflict) return c.json({success:false,code:"LEGAL_CHANGED",error:"页面设置已变更，请重新加载"},409);
    return c.json({success:false,error:"保存协议与隐私页失败"},500);
  }
});

configRouter.put("/navigation", requireAdmin, async c => {
  const body = await c.req.json().catch(() => null);
  if (!body || !Array.isArray(body.previous) || !Array.isArray(body.entries)) {
    return c.json({ success: false, error: "导航格式无效" }, 400);
  }
  const db = getDb(c.env.DB);
  const pages = await db.query.pages.findMany({ columns: { slug: true }, where: eq(schema.pages.draft, 0) });
  const available = new Set(pages.filter(p => !["devices","skills","projects"].includes(p.slug)).map(p => pageKey(p.slug)));
  const issue = navigationIssue(body.entries, available);
  if (issue) return c.json({ success: false, code: issue, error: "请检查导航分组、页面及外链" }, 400);
  try {
    await updateConfigRow(db, schema.siteConfigs, "site", stored => {
      const current = JSON.stringify(safeNavigation(stored.navigation));
      if (current !== JSON.stringify(body.previous) && current !== JSON.stringify(body.entries)) throw new NavigationConflict();
      return { ...stored, navigation: body.entries };
    });
    return c.json({ success: true });
  } catch (err) {
    if (err instanceof NavigationConflict) return c.json({ success: false, code: "CONFLICT", error: "导航已更改，请重新加载" }, 409);
    return c.json({ success: false, error: "导航保存失败" }, 503);
  }
});

// Admin: Save Site Configs (supports both domain updates and flat admin form #23, #76)
configRouter.put("/site", requireAdmin, async (c) => {
  try {
    const db = getDb(c.env.DB);
    const body = await c.req.json();

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return c.json({ success: false, error: "站点配置格式不正确" }, 400);
    }
    if (Object.values(body).some(v=>!fitsContentRow({v}))) return c.json(tooLarge,413);
    // Validate every supported request shape before writing any site settings.
    for (const site of [body, body.site, body.domain === "site" ? body.config : undefined]) {
      if (site?.liquidGlassMode !== undefined && !validGlass(site.liquidGlassMode))
        return c.json({ success: false, error: "Invalid liquid glass style" }, 400);
      if (site?.bannerFocus !== undefined && !validBannerFocus(site.bannerFocus))
        return c.json({ success: false, error: "横幅焦点无效" }, 400);
      if (site?.navigation !== undefined) return c.json({ success: false, error: "请使用独立导航设置" }, 400);
      if (site && site.cursorEffect !== undefined && !validCursorEffect(site.cursorEffect)) {
        return c.json({ success: false, code: "INVALID_CURSOR_EFFECT", error: "Invalid cursor effect" }, 400);
      }
    }
    if (body.previousCursorEffect !== undefined &&
        (!validCursorEffect(body.previousCursorEffect) || !validCursorEffect(body.cursorEffect))) {
      return c.json({ success: false, code: "INVALID_CURSOR_EFFECT", error: "Invalid cursor effect" }, 400);
    }
    const music = { tracks: body.musicTracks, autoplay: body.musicAutoplay, returnMode: body.musicReturnMode };
    for (const update of [music, body.music, body.domain === "music" ? body.config : undefined]) {
      if (update === undefined) continue;
      if (!update || typeof update !== "object" || Array.isArray(update)) {
        return c.json({ success: false, error: "音乐配置格式不正确" }, 400);
      }
      if (update.returnMode !== undefined && !validMusicReturnMode(update.returnMode)) {
        return c.json({ success: false, error: "再次进入网站的音乐播放方式无效" }, 400);
      }
      if (update.autoplay !== undefined && typeof update.autoplay !== "boolean") {
        return c.json({ success: false, error: "音乐自动播放开关必须为布尔值" }, 400);
      }
      if (update.tracks !== undefined) {
        const error = musicTrackError(update.tracks);
        if (error) return c.json({ success: false, error }, 400);
        update.tracks = update.tracks.map((track: any, index: number) => ({ ...track, id: trackId(track.id, index) }));
      }
    }

    // 1. Check if flat site fields from admin settings are submitted
    if (
      "title" in body ||
      "subtitle" in body ||
      "lang" in body ||
      "defaultLang" in body ||
      "themeHue" in body ||
      "themeStyle" in body ||
      "topAppBarAlign" in body ||
      "wallpaperMode" in body ||
      "texturePreset" in body ||
      "textureOpacity" in body ||
      "textureAllowMotion" in body ||
      "bannerDesktop" in body ||
      "bannerMobile" in body ||
      "bannerSubtitles" in body ||
      "publicR2Url" in body ||
      "bannerFocus" in body || "cursorEffect" in body || "liquidGlassMode" in body || "githubUrl" in body
    ) {
      const siteUpdates: Record<string, any> = {};
      if (body.title !== undefined) {
        siteUpdates.title = body.title;
        if (!siteUpdates.banner) siteUpdates.banner = {};
        if (!siteUpdates.banner.homeText) siteUpdates.banner.homeText = {};
        siteUpdates.banner.homeText.title = body.title;
      }
      if (body.subtitle !== undefined) siteUpdates.subtitle = body.subtitle;
      if (body.lang !== undefined || body.defaultLang !== undefined) {
        siteUpdates.lang = body.lang || body.defaultLang;
      }
      if (body.bannerFocus !== undefined) siteUpdates.bannerFocus = body.bannerFocus;
      if (body.cursorEffect !== undefined) siteUpdates.cursorEffect = readCursorEffect(body.cursorEffect);
      if (body.liquidGlassMode !== undefined) siteUpdates.liquidGlassMode = body.liquidGlassMode;
      if (body.githubUrl !== undefined) {
        try {
          const link = new URL(String(body.githubUrl));
          if (link.protocol !== "https:") throw new Error("HTTPS required");
          siteUpdates.githubUrl = link.href;
        } catch { return c.json({ success: false, error: "GitHub 跳转地址必须是有效的 HTTPS 地址" }, 400); }
      }
      if (body.themeHue !== undefined || body.themeStyle !== undefined) {
        const hue = Number(body.themeHue);
        siteUpdates.themeColor = {
          ...(body.themeHue !== undefined && { hue: Number.isFinite(hue) ? hue : 240 }),
          ...(body.themeStyle && { style: body.themeStyle }),
        };
      }
      if (body.topAppBarAlign !== undefined) siteUpdates.topAppBar = { contentAlign: body.topAppBarAlign };
      if (body.wallpaperMode !== undefined) siteUpdates.wallpaperMode = { defaultMode: body.wallpaperMode };
      if (body.texturePreset !== undefined || body.textureOpacity !== undefined || body.textureAllowMotion !== undefined || body.allowMotion !== undefined) {
        const opNum = Number(body.textureOpacity);
        const motion = body.textureAllowMotion ?? body.allowMotion;
        siteUpdates.texture = {
          ...(body.texturePreset && { enable: body.texturePreset !== "none", defaultPreset: body.texturePreset }),
          ...(Number.isFinite(opNum) && { defaultOpacity: opNum }),
          ...(motion !== undefined && { allowMotion: Boolean(motion) }),
        };
      }
      if (body.bannerDesktop !== undefined || body.bannerMobile !== undefined || body.bannerSubtitles !== undefined) {
        if (!siteUpdates.banner) siteUpdates.banner = {};
        if (body.bannerDesktop !== undefined) {
          const arr = Array.isArray(body.bannerDesktop) ? body.bannerDesktop : [body.bannerDesktop].filter(Boolean);
          siteUpdates.banner.src = { ...(siteUpdates.banner.src || {}), desktop: arr.map(sanitizeUrl) };
        }
        if (body.bannerMobile !== undefined) {
          const arr = Array.isArray(body.bannerMobile) ? body.bannerMobile : [body.bannerMobile].filter(Boolean);
          siteUpdates.banner.src = { ...(siteUpdates.banner.src || {}), mobile: arr.map(sanitizeUrl) };
        }
        if (body.bannerSubtitles !== undefined) {
          const subs = Array.isArray(body.bannerSubtitles)
            ? body.bannerSubtitles
            : String(body.bannerSubtitles).split("\n").map((s: string) => s.trim()).filter(Boolean);
          if (!siteUpdates.banner.homeText) siteUpdates.banner.homeText = {};
          siteUpdates.banner.homeText.subtitle = subs;
        }
      }

      if (body.publicR2Url !== undefined) {
        siteUpdates.publicR2Url = sanitizeR2Url(body.publicR2Url);
      }

      await patchSiteDomain(db, "site", siteUpdates, body.previousCursorEffect);
    }

    // 1.5 publicR2Url standalone update (persisted directly to D1 site_configs and system_configs)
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
    }

    // 2. Profile updates
    if ("authorName" in body || "bio" in body || "avatar" in body || "profileLinks" in body) {
      const profileUpdates: Record<string, any> = {};
      if (body.authorName !== undefined) profileUpdates.name = body.authorName;
      if (body.bio !== undefined) profileUpdates.bio = body.bio;
      if (body.avatar !== undefined) profileUpdates.avatar = sanitizeUrl(body.avatar);
      if (body.profileLinks !== undefined && Array.isArray(body.profileLinks)) {
        profileUpdates.links = body.profileLinks.map((item: any) => ({
          name: String(item.name || "").trim().slice(0, 50),
          icon: String(item.icon || "").trim().slice(0, 100),
          url: sanitizeUrl(item.url),
        }));
      }

      await patchSiteDomain(db, "profile", profileUpdates);
    }

    // 3. Music updates
    if (
      "musicEnable" in body ||
      "musicAutoplay" in body ||
      "musicReturnMode" in body ||
      "musicProvider" in body ||
      "musicVolume" in body ||
      "musicTracks" in body ||
      "musicMetingId" in body ||
      "musicMetingServer" in body
    ) {
      const musicUpdates: Record<string, any> = {};
      if (body.musicEnable !== undefined) musicUpdates.enable = Boolean(body.musicEnable);
      if (music.returnMode !== undefined) musicUpdates.returnMode = music.returnMode;
      if (body.musicAutoplay !== undefined) musicUpdates.autoplay = body.musicAutoplay;
      if (body.musicProvider !== undefined) musicUpdates.provider = body.musicProvider;
      if (body.musicVolume !== undefined) musicUpdates.defaultVolume = Number(body.musicVolume);
      if (music.tracks !== undefined) {
        musicUpdates.tracks = music.tracks;
      }
      if (body.musicMetingId !== undefined || body.musicMetingServer !== undefined) {
        const server = String(body.musicMetingServer || "netease").toLowerCase().trim();
        musicUpdates.meting = {
          ...(body.musicMetingServer !== undefined && { server: server === "qq" ? "tencent" : server }),
          ...(body.musicMetingId !== undefined && { id: String(body.musicMetingId || "14164869977") }),
          type: "playlist",
        };
      }

      await patchSiteDomain(db, "music", musicUpdates);
    }

    // 4. Announcement updates
    if (
      "announcementTitle" in body ||
      "announcementContent" in body ||
      "announcementLinkText" in body ||
      "announcementLinkUrl" in body ||
      "announcementEnable" in body ||
      "announcementLinks" in body
    ) {
      const annUpdates: Record<string, any> = {};
      if (body.announcementEnable !== undefined) annUpdates.enable = Boolean(body.announcementEnable);
      if (body.announcementTitle !== undefined) annUpdates.title = body.announcementTitle;
      if (body.announcementContent !== undefined) annUpdates.content = body.announcementContent;
      if (body.announcementLinks !== undefined && Array.isArray(body.announcementLinks)) {
        annUpdates.links = body.announcementLinks
          .map((l: any) => ({
            text: String(l.text || "").trim(),
            url: sanitizeUrl(l.url),
            external: true,
            enable: l.enable !== false,
          }))
          .filter((l: any) => l.text && l.url && l.url !== "#");
        if (annUpdates.links.length > 0) {
          annUpdates.link = {
            enable: true,
            text: annUpdates.links[0].text,
            url: annUpdates.links[0].url,
          };
        } else {
          annUpdates.link = { enable: false, text: "", url: "" };
        }
      }
      if (body.announcementLinkText !== undefined || body.announcementLinkUrl !== undefined) {
        const safeUrl = sanitizeUrl(body.announcementLinkUrl);
        annUpdates.link = {
          enable: Boolean(body.announcementLinkUrl && safeUrl !== "#"),
          text: body.announcementLinkText || "链接",
          url: safeUrl,
        };
      }

      await patchSiteDomain(db, "announcement", annUpdates);
    }

    // 5. Compass updates
    if ("compass" in body && Array.isArray(body.compass)) {
      await db
        .insert(schema.siteConfigs)
        .values({
          key: "compass",
          value: JSON.stringify(body.compass),
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: schema.siteConfigs.key,
          set: { value: JSON.stringify(body.compass), updatedAt: new Date() },
        });
    }

    // 6. Anime updates
    if ("anime" in body && Array.isArray(body.anime)) {
      await db
        .insert(schema.siteConfigs)
        .values({
          key: "anime",
          value: JSON.stringify(body.anime),
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: schema.siteConfigs.key,
          set: { value: JSON.stringify(body.anime), updatedAt: new Date() },
        });
    }

    // 7. Projects updates
    if ("projects" in body && Array.isArray(body.projects)) {
      await db
        .insert(schema.siteConfigs)
        .values({
          key: "projects",
          value: JSON.stringify(body.projects),
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: schema.siteConfigs.key,
          set: { value: JSON.stringify(body.projects), updatedAt: new Date() },
        });
    }

    // 8. Devices updates
    if ("devices" in body && Array.isArray(body.devices)) {
      await db
        .insert(schema.siteConfigs)
        .values({
          key: "devices",
          value: JSON.stringify(body.devices),
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: schema.siteConfigs.key,
          set: { value: JSON.stringify(body.devices), updatedAt: new Date() },
        });
    }

    // 9. Skills updates
    if ("skills" in body && Array.isArray(body.skills)) {
      await db
        .insert(schema.siteConfigs)
        .values({
          key: "skills",
          value: JSON.stringify(body.skills),
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: schema.siteConfigs.key,
          set: { value: JSON.stringify(body.skills), updatedAt: new Date() },
        });
    }

    // 10. Friend Apply Info updates
    if ("friendApplyInfo" in body && typeof body.friendApplyInfo === "object" && body.friendApplyInfo !== null) {
      await db
        .insert(schema.siteConfigs)
        .values({
          key: "friendApplyInfo",
          value: JSON.stringify(body.friendApplyInfo),
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: schema.siteConfigs.key,
          set: { value: JSON.stringify(body.friendApplyInfo), updatedAt: new Date() },
        });
    }

    // 11. Timeline updates
    if ("timeline" in body && Array.isArray(body.timeline)) {
      await db
        .insert(schema.siteConfigs)
        .values({
          key: "timeline",
          value: JSON.stringify(body.timeline),
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: schema.siteConfigs.key,
          set: { value: JSON.stringify(body.timeline), updatedAt: new Date() },
        });
    }

    // 5. Domain updates: { domain: "...", config: {...} }
    if (typeof body.domain === "string" && "config" in body) {
      const domainKey = body.domain;
      const defaultDomain = (defaultSiteConfig as any)[domainKey] || {};
      const existingRow = await db.query.siteConfigs.findFirst({
        where: eq(schema.siteConfigs.key, domainKey),
      });
      let baseVal = defaultDomain;
      if (existingRow) {
        try {
          baseVal = deepMerge(defaultDomain, JSON.parse(existingRow.value));
        } catch {}
      }
      const mergedVal = deepMerge(baseVal, body.config);
      if (!fitsContentRow({domainKey,mergedVal})) return c.json(tooLarge,413);
      await db
        .insert(schema.siteConfigs)
        .values({
          key: domainKey,
          value: JSON.stringify(mergedVal),
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: schema.siteConfigs.key,
          set: { value: JSON.stringify(mergedVal), updatedAt: new Date() },
        });
    } else if (body.site || body.profile || body.music || body.announcement || body.sidebar || body.footer) {
      // Domain-structured full object: V10-P0-03 read existing domain before merging to preserve custom fields
      const standardDomainKeys = ["site", "profile", "music", "announcement", "sidebar", "footer"];
      for (const [key, val] of Object.entries(body)) {
        if (!standardDomainKeys.includes(key) || !(key in defaultSiteConfig)) continue;
        const defaultDomain = (defaultSiteConfig as any)[key] || {};
        const existingRow = await db.query.siteConfigs.findFirst({
          where: eq(schema.siteConfigs.key, key),
        });
        let baseDomain = defaultDomain;
        if (existingRow) {
          try {
            baseDomain = deepMerge(defaultDomain, JSON.parse(existingRow.value));
          } catch {}
        }
        const mergedVal = deepMerge(baseDomain, val);
        if (!fitsContentRow({key,mergedVal})) return c.json(tooLarge,413);
        await db
          .insert(schema.siteConfigs)
          .values({
            key,
            value: JSON.stringify(mergedVal),
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: schema.siteConfigs.key,
            set: { value: JSON.stringify(mergedVal), updatedAt: new Date() },
          });
      }
    }

    return c.json({ success: true, message: "Site configuration saved successfully" });
  } catch (err: any) {
    if (err instanceof CursorConflict) {
      return c.json({ success: false, code: "CURSOR_CONFLICT", current: err.current, error: err.message }, 409);
    }
    return c.json({ success: false, error: "Failed to save site config" }, 500);
  }
});

// GET Public System Configs (Safe, no secrets #80)
configRouter.get("/system", async (c) => {
  try {
    const db = getDb(c.env.DB);
    // Include just the glass mode for the admin shell in the same D1 read.
    // Never transfer the site document or an arbitrary system key.
    const rows = await db.all<{key:string; value:string}>(sql`
      SELECT key,value FROM system_configs WHERE key IN ('registration','turnstile','i18n','live2d',${legalKey})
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
configRouter.get("/system/admin", requireAdmin, async (c) => {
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
configRouter.put("/system", requireAdmin, async (c) => {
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

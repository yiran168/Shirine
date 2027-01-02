import { strict as assert } from "node:assert";
import { checkAdminBundles, checkAdminStyles, checkHomeBundles } from "./check-admin-bundles.mjs";
import { dictionaryCode, getTranslation } from "../client/src/i18n/translation.ts";
import { lockedScenes } from "../client/moment-previews.mjs";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { defaultMascotLibrary, isMascotSample, sampleTextureFiles } from "../shared/mascot-models.ts";

// Reuse the exact workerd and Miniflare shipped with the pinned Wrangler.
// A 200 can still contain "[object Object]" when SSR selects a Node stream.
const require = createRequire(import.meta.url);
const { unstable_readConfig } = require("wrangler");
const { Miniflare, Response } = createRequire(require.resolve("wrangler"))("miniflare");
const client = join(import.meta.dirname, "..", "client");
const dist = join(client, "dist");
const config = unstable_readConfig({ config: join(client, "wrangler.toml") });
const worker = readFileSync(join(dist, "_worker.js", "index.js"), "utf8");
const publicScenes = new Set(await lockedScenes());
// A selector inside an inline script can contain rel="stylesheet" as well.
// Compare against the actual, versioned shell link in the rendered document.
function shellOffset(html) {
  const offset = html.search(/<link\b(?=[^>]*\brel="stylesheet")(?=[^>]*\bhref="\/_astro\/(?:index|admin-shell)\.[a-f0-9]{16}\.css")[^>]*>/);
  assert.ok(offset >= 0 && offset < html.indexOf("</head>"), "Missing blocking stylesheet in head");
  return offset;
}
let checkedAdminBundles = false;

// Check the inert language payload separately so a label present only in the
// dictionary can never make a permission prompt appear to pass or fail.
function verifyReaderLabels(html, locale) {
  const code = dictionaryCode(locale);
  const payloads = [...html.matchAll(/<script\b[^>]*data-reader-messages="([^"]+)"[^>]*>([\s\S]*?)<\/script>/g)];
  assert.equal(payloads.length, code === "zh_CN" ? 0 : 1, locale + " reader dictionary count");
  for (const [tag, name, content] of payloads) {
    assert.match(tag, /^<script\b[^>]*type="application\/json"/);
    assert.equal(name, code);
    assert.ok(!content.includes("<"), "dictionary must be safe in a raw script element");
    assert.deepEqual(JSON.parse(content), getTranslation(code), locale + " must receive only its own UI text");
    html = html.replace(tag, "");
  }
  return html;
}
function verifyLockedPreview(html, kind, locked) {
  const preview = html.match(new RegExp('<span[^>]*data-locked-preview="' + kind + '"[^>]*>'))?.[0];
  assert.equal(Boolean(preview), locked, kind + " preview must follow the access decision");
  if (!locked) return;
  const source = preview.match(/data:image\/webp;base64,[\w+/=]+/)?.[0];
  assert.ok(publicScenes.has(source), "Only bundled defocused landscapes may be shown");
  assert.ok(source.length < 1024, "Locked scenes should be smaller than 1 KiB inline");
  return source;
}
async function verifyReadingImages(html) {
  const sharp = createRequire(join(client, "package.json"))("sharp");
  const built = new Map();
  for (const file of readdirSync(join(dist, "_astro"))) {
    const match = /^(banner-desktop|banner-mobile|music-cover)-(\d+)\.([a-f0-9]{16})\.webp$/.exec(file);
    if (!match) continue;
    const bytes = readFileSync(join(dist, "_astro", file));
    const meta = await sharp(bytes).metadata();
    assert.equal(meta.format, "webp", file);
    assert.equal(meta.width, Number(match[2]), file);
    assert.equal(createHash("sha256").update(bytes).digest("hex").slice(0, 16), match[3], file);
    built.set("/_astro/" + file, { group: match[1], width: meta.width });
  }
  function checkSet(value, group) {
    let last = 0;
    for (const candidate of value.split(", ")) {
      const [src, width] = candidate.split(" ");
      const info = built.get(src);
      assert.ok(info && info.group === group, "Invalid candidate " + candidate);
      assert.equal(width, info.width + "w", candidate);
      assert.ok(last < info.width, "Widths must increase within " + group);
      last = info.width;
    }
  }
  const read = key => JSON.parse(html.match(new RegExp('data-' + key + '="([^"]+)"'))[1].replaceAll("&quot;", '"'));
  const selections = read("banner-sources");
  for (const viewport of ["mobile", "desktop"]) {
    const src = read(viewport + "-images")[0];
    assert.ok(selections[src], "Missing responsive " + viewport + " banner");
    checkSet(selections[src], "banner-" + viewport);
  }
  if (html.includes("data-music-player")) {
    assert.match(html, /<div\b[^>]*data-music-player[^>]*data-music-controls/);
    const image = html.match(/class="music-player__cover\b[^>]*>[^<]*(?:<!--.*?-->)*<img\b[^>]*>/)?.[0];
    assert.ok(image?.includes('sizes="52px"'), "Sidebar cover must declare its actual slot size");
    checkSet(image.match(/\bsrcset="([^"]+)"/)[1], "music-cover");
  }
  console.log("Verified dimensions, cache keys and rendered image candidates for", built.size, "built-in images");
}
const entryArt = readFileSync(join(dist, "assets/images/furina-loading.svg"), "utf8").replaceAll("\r", "").trim();
const archives = readdirSync(join(dist, "pio", "packed")).filter(name => /^noir\.[a-f0-9]{64}\.bin$/.test(name));
assert.equal(archives.length, 1, "Expected one version of the built-in mascot package");
const packed = "/pio/packed/" + archives[0];
const hosts = readdirSync(join(dist, "pio", "packed")).filter(name => /^live2d-host-[a-f0-9]{20}\.html$/.test(name));
assert.equal(hosts.length, 1, "Expected one versioned mascot frame");
const mascotHost = "/pio/packed/" + hosts[0].slice(0, -5);
const blocked = { type: "fetcher", handler: () => new Response(null, { status: 404 }) };
// Production Pages may ignore Range on static assets. Deliberately supply
// the complete file, unlike the local development server.
const audioFixtures = new Map(["/assets/music/url/dazbee.mp3", "/assets/audio/Baka.wav"]
  .map(path => [path, readFileSync(join(dist, path))]));
const assetReads = [];
const assets = { type: "fetcher", handler: request => {
  const url = new URL(request.url);
  const data = audioFixtures.get(url.pathname);
  if (!data) return new Response(null, { status:404 });
  assetReads.push({ search:url.search, cookie:request.headers.has("cookie"), range:request.headers.get("range") });
  return new Response(data, {headers: { "Content-Type":url.pathname.endsWith(".wav") ? "audio/wav" : "audio/mpeg" }});
}};
let enabled = true;
let live2dModel;
const calls = new Map();
const contentOrigins = new Set();
const profileLinks = [
  { name: "QA Feishu", icon: "feishu", url: "https://www.feishu.cn/" },
  { name: "QA Bilibili", icon: "fa6-brands:bilibili", url: "https://www.bilibili.com/" },
  { name: "QA Rust", icon: "simple-icons:rust", url: "https://example.org/rust" },
  { name: "QA Java", icon: "simple-icons:java", url: "https://example.org/java" },
  { name: "QA Other", icon: "missing-icon", url: "https://example.org/other" },
];

// Block the layout responses until the full set of independent reads has
// started. A serialized waterfall will time out without relying on CPU timings.
const siteViews = [];
const readerViews = [];
const initialReads = new Set(["/api/config/reader", "/api/posts"]);
let layoutFixture;
let oldWorker = false;
const leakedHeaders = [];
let releaseReads;
let firstVisit;
let exportMode = false;
let maintenance = false;
let archiveFixture = false;
let listingFixture;
const listingReads = [];
const archiveWordQueries = [];
async function api(request) {
  const { pathname: path, origin, searchParams } = new URL(request.url);
  if (path === "/api/reading/account/ledger" || path === "/api/albums/17/unlock") {
    const purchase = path.endsWith("/unlock");
    const stale = request.headers.get("X-Shirine-Reader") === "17" &&
      request.headers.get("cookie") === "viewer=42" &&
      (purchase ? request.method === "POST" && request.headers.get("Origin") === origin &&
        searchParams.get("cost") === "3" && searchParams.get("by") === "id" : request.method === "GET");
    return Response.json({ success: false, code: stale ? "ACCESS_CHANGED" : "BAD_PROXY_REQUEST" }, {
      status: stale ? 409 : 400, headers: { "Cache-Control": "private, no-store" },
    });
  }
  if (path === "/api/config/site") siteViews.push(searchParams.toString());
  if (path.startsWith("/api/posts/slug/") || path === "/api/albums/qa") contentOrigins.add(origin);
  calls.set(path, (calls.get(path) || 0) + 1);
  if (firstVisit && initialReads.delete(path)) {
    if (initialReads.size === 0) releaseReads();
    await firstVisit;
  }
  if (request.method !== "GET") return new Response(null, { status: 405 });
  if (["/api/config/site", "/api/config/reader", "/api/config/system", "/api/pages"].includes(path)
      || (path === "/api/moments" && searchParams.get("view") === "count")) {
    for (const header of ["cookie","authorization","cf-connecting-ip"]) {
      if (request.headers.has(header)) leakedHeaders.push([path,header]);
    }
  }
  if (path === "/api/config/reader") {
    readerViews.push(searchParams.toString());
    if (oldWorker) return Response.json({ success:false }, { status:404 });
    const section = searchParams.get("section");
    const data = async key => (await (await fixture(key,request,searchParams)).json()).data;
    return Response.json({ success:true, data:{
      version:1,
      layout:{site:{},profile:{},announcement:{},music:{},footer:{},
        ...(section ? { [section]:section === "friendApplyInfo" ? {} : [] } : {}),
        ...await data("/api/config/site")},
      system:await data("/api/config/system"),
      navigation:await data("/api/pages"),
      ...(searchParams.get("stats") === "1" ? {momentCount:0} : {}),
    }});
  }
  const response = await fixture(path, request, searchParams);
  if (path === "/api/config/site" && searchParams.get("view") === "layout") {
    return Response.json({ ...await response.json(), policy: { readingCountsEnabled: true, registrationEnabled: false, maintenance } });
  }
  return response;
}
async function fixture(path,request,searchParams) {
  const snapshot = layoutFixture === "images" ? undefined : layoutFixture;
  if (listingFixture && path === "/api/posts") {
    const start = Number(searchParams.get("cardStart"));
    const size = Number(searchParams.get("cardSize"));
    const compact = searchParams.get("projection") === "cards";
    listingReads.push([compact ? start : null,size,searchParams.get("words")]);
    const member = request.headers.get("cookie") === "listing=member";
    const data = Array.from({length:19},(_,i)=>({
      id:i+1,slug:"sample-"+i,title:"Sample "+i,category:"Group "+i,tags:["Tag "+i],
      createdAt:new Date(1735732800000-86400000*i).toISOString(), words:1234,
    }));
    const card = row => ({ ...row, description:"Card summary "+row.id+".",isUnlocked:member,
      permissionType:"login_required", image:"/images/qa-listing-"+row.id+".webp" });
    if (!compact || listingFixture === "legacy") return Response.json({success:true,data:data.map(card)});
    const cards = data.slice(start,start+size).map(card).reverse();
    if (listingFixture === "changed") cards[0] = { ...cards[0],slug:"stale-address",description:"stale-card-marker" };
    return Response.json({ success:true, data, cards, nextOffset:null });
  }
  if (path === "/api/posts" && searchParams.get("projection") === "directory") {
    assert.equal(searchParams.get("public"), "1");
    assert.equal(searchParams.get("view"), "metadata");
    assert.equal(searchParams.get("window"), "1");
    for (const name of ["cookie","authorization","cf-connecting-ip"]) assert.equal(request.headers.has(name), false);
    if (archiveFixture) {
      archiveWordQueries.push(searchParams.get("words"));
      const item = {
        id:44, slug:"qa-directory", alias:"qa-alias", title:"Archive title", category:" Notes ",
        tags:["sky","sky"], createdAt:"2026-02-01T21:00:00Z", pinned:false,
        ...(searchParams.get("words") === "0" ? {} : { words:4000 }),
        // A previous Worker may return the entire row. Even a signed-in
        // visitor does not need these fields in the archive or calendar.
        content:"archive-body-marker", passwordHint:"archive-hint-marker", description:"archive-summary-marker",
        image:"/api/blob/uploads/archive-cover-marker.webp?signature=archive-url-marker",
        isPurchased:true, lockReason:"archive-permission-marker",
      };
      return Response.json({ success:true, data:[
        item, { ...item, id:45, slug:"qa-other", title:"Another entry", permalink:"/qa-permanent/" },
        { ...item, id:46, slug:"qa-draft", title:"archive-draft-marker", draft:true },
        { ...item, id:47, slug:"qa-excluded", title:"Omitted by tag", alias:null, tags:["other"] },
      ] });
    }
  }
  // Use a known built-in set for just this test. A custom banner, an empty
  // playlist or a disabled widget in the real site config must remain valid.
  if (path === "/api/config/site" && layoutFixture === "images") {
    return Response.json({ success: true, data: {
      site: { banner: { src: {
        desktop: ["/assets/images/banner/desktop/1.webp"], mobile: ["/assets/images/banner/mobile/1.webp"],
      } } },
      music: { enable: true, provider: "local", tracks: [{
        id: "cover", title: "Cover fixture", cover: "/assets/images/music/dazbee.webp", source: "/assets/music/url/dazbee.mp3",
      }] },
    } });
  }
  if (snapshot && path === "/api/pages") {
    return Response.json({ success: true, data: snapshot === "a" ? [
      { slug: "about", title: "QA Author", icon: "fa6-solid:star" },
      { slug: "github", title: "QA Local Github", icon: "fa6-brands:github" },
      { slug: "notebook", title: "QA Notebook", icon: "simple-icons:windows11" },
      { slug: "phone", title: "QA Phone", icon: "material-symbols:smartphone-rounded" },
      { slug: "hidden", title: "QA Hidden page", icon: "simple-icons:rust", draft: 1 },
    ] : [] });
  }
  if (snapshot && path === "/api/config/site") {
    return Response.json({ success: true, data: {
      profile: { links: snapshot === "a" ? profileLinks : profileLinks.slice(0, 1) },
      site: {
        liquidGlassMode: snapshot === "a" ? "liquid" : "none",
        themeColor: snapshot === "a" ? { hue: 183, style: "fidelity", spec: "2021" } : { hue: 240, style: "vibrant", spec: "2025", fixed: true },
        wallpaperMode: { defaultMode: snapshot === "a" ? "full" : "none" },
        texture: snapshot === "a" ? { enable: true, defaultPreset: "grid", defaultOpacity: 0.27, allowMotion: false } : { enable: false },
        readingLayout: snapshot === "a"
          ? { gap:24, radius:0, opacity:72, primary:["tags","profile","music","categories","announcement"], secondary:["calendar","toc","stats"] }
          : { gap:"8px;background:malformed-style", radius:0, opacity:72, primary:null, secondary:null },
      },
      cursorEffect: { enabled: snapshot === "a", style: snapshot === "a" ? "stars" : "ripple", intensity: 37 },
    } });
  }
  if (path === "/api/posts" && searchParams.has("search")) {
    assert.equal(searchParams.get("public"),"1");
    assert.equal(searchParams.get("snippets"),"1");
    assert.equal(searchParams.get("search"),"Signal");
    assert.equal(searchParams.get("filters"),"1");
    return Response.json({ success:true, data:[
      {id:73,title:"Signal notes",slug:"qa-hit",tags:[],description:"Signal [guide](https://private.example/not-for-index)"},
      {id:74,draft:true,title:"Nonpublic-signal",slug:"qa-draft"},
    ],searchFilters:{categories:[{label:"Travel",count:16}],tags:[{label:"Lake",count:12}]},pagination:{page:1,pageSize:15,total:16,totalPages:2} });
  }
  if (path === "/api/moments/91" || (path === "/api/moments" && searchParams.has("feed"))) {
    const row={id:91,createdAt:"2026-01-12T00:00:00Z",content:"A quiet morning",images:[
      {src:"/api/blob/uploads/qa.webp?expires=10&signature=qa-transient",alt:"morning"},
    ]};
    assert.equal(searchParams.get("public"),"1");
    if (path === "/api/moments/91") return Response.json({success:true,data:row});
    assert.equal(request.headers.get("cookie"),null,"Moment feed forwarded a staff cookie");
    return Response.json({success:true,data:[
      {...row,content:row.content+"\n::: login\nqa-private-note\n:::\n![image]("+row.images[0].src+")"},
      {...row,id:92,draft:true,content:"qa-hidden-draft"},
    ]});
  }
  if (path === "/api/moments/92") return Response.json({success:false},{status:404});
  if (exportMode && path === "/api/posts") {
    assert.equal(request.headers.get("cookie"),null,"A public feed forwarded a staff cookie");
    const offset=Number(new URL(request.url).searchParams.get("offset"));
    const row={id:1,slug:"export-1",category:"Public",permissionType:"public",isUnlocked:true,
      title:"First entry",createdAt:"2026-03-04T00:00:00Z",tags:[],content:"Before export\n\n::: login\nhidden-marker\n:::\n\nAfter export"};
    if (offset===2) return Response.json({success:true,data:[{...row,id:3,slug:"export-3",title:"Last entry",content:"Final article"}],nextOffset:null});
    return Response.json({success:true,data:[row,{...row,id:2,slug:"export-2",permissionType:"points_required",
      isUnlocked:false,title:"Subscribers",content:"never-print-this"},{...row,id:4,draft:true,title:"draft-marker"}],nextOffset:2});
  }
  if (path === "/api/posts" && request.headers.get("cookie")?.startsWith("qaIndex=")) {
    const member = request.headers.get("cookie") === "qaIndex=reader";
    const row = { id: 49, slug: "qa-protected", title: "QA card", isUnlocked: member,
      createdAt: "2026-01-08T01:00:00Z", tags: [], published: true, permissionType: "login_required",
      requiresPassword: true, hideHomeContent: true, isAuthenticated: member,
      lockReason: member ? "" : "password_required", image: "/images/qa-card-cover.webp" };
    return Response.json({ success: true, data: [row], total: 1 });
  }
  if (snapshot && path === "/api/posts") {
    const data = [{
      id: 41, slug: "qa-layout-" + snapshot, title: "Title-" + snapshot, words: snapshot === "a" ? 2034 : 103,
      createdAt: "2026-01-08T01:00:00Z", category: "Category-" + snapshot, tags: ["Tag-" + snapshot],
      published: true, isUnlocked: true, permissionType: "public",
    }];
    return Response.json({ success: true, data, total: data.length });
  }
  if (path === "/api/qa-stream") {
    const bytes = new Uint8Array([0, 255, 7, 12]);
    return new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(bytes.subarray(0, 2));
        controller.enqueue(bytes.subarray(2));
        controller.close();
      },
    }), { status: 206, headers: { "Content-Type": "application/octet-stream", "Content-Range": "bytes 0-3/8" } });
  }
  if (path === "/api/albums/qa" || path === "/api/albums") {
    // A rolling release can briefly render against the old API, which sent
    // the cover (sometimes the first photo) even while the album was locked.
    const member = request.headers.get("cookie") === "qa=reader";
    const album = {
      id: 42, slug: "qa", title: "Shirine", permissionType: "points_required", requiredPoints: 10,
      cover: "/images/qa-private-cover.webp", coverThumbnail: "/images/qa-private-thumbnail.webp",
      isUnlocked: member, isAuthenticated: member, isPurchased: member, protected: true,
      createdAt: "2026-11-12T00:00:00Z", photoCount: 1,
    };
    return Response.json({ success: true, data: path === "/api/albums" ? [album] : {
      ...album,
      photos: member ? [{ id: 9, src: "/images/qa-private-photo.webp", title: "Member photo" }] : [],
    } });
  }
  if (path === "/api/config/system") {
    return Response.json({ success: true, data: {
      maintenance, liquidGlassMode: enabled ? "liquid" : "none",
      live2dGuestEnabled: enabled, live2dAdminEnabled: enabled, live2dModel, registrationEnabled: snapshot !== "b",
    } });
  }
  if (path === "/api/auth/me") return Response.json({ success: false }, { status: 401 });
  if (path === "/api/posts/slug/qa-previous" || path === "/api/posts/slug/qa-old.html") {
    return Response.json({success:true,redirected:true,data:{id:1,slug:"qa-locked",isUnlocked:false,content:""}});
  }
  if (/^\/api\/posts\/slug\/qa-(enabled|disabled|locked|granted|public-cover)$/.test(path)) {
    const slug = path.split("/").pop();
    const locked = slug === "qa-locked";
    return Response.json({ success: true, data: {
      id: 1, slug, title: "Shirine", published: true, createdAt: "2026-11-12T00:00:00Z",
      content: locked ? "" : '## Preview heading\n\n::github{repo="yiran168/Shirine"}',
      image: locked || slug === "qa-granted" ? "/images/qa-private-article.webp"
        : slug === "qa-public-cover" ? "/images/qa-public-article.webp" : "",
      isUnlocked: !locked, permissionType: locked ? "password" : slug === "qa-granted" ? "points_required" : "public",
      commentEnabled: slug !== "qa-disabled",
      interaction: slug === "qa-enabled" ? {
        likes: 17, liked: true, comments: 31, authenticated: false, policy: "public",
      } : undefined,
    } });
  }
  const list = /\/(moments|albums|posts|pages|friends|tags|categories|anime|timeline)$/.test(path);
  return Response.json({ success: true, data: list ? [] : {}, total: 0 });
}

const runtime = new Miniflare({
  host: "127.0.0.1",
  cf: false,
  logRequests: false,
  workers: [{
    config: {
      name: "shirine-pages-check",
      compatibilityDate: config.compatibility_date,
      compatibilityFlags: config.compatibility_flags,
      manifest: { mainModule: "index.js", modules: { "index.js": { type: "esm", contents: worker } } },
      env: { ASSETS: assets, SHIRINE_SERVER: { type: "fetcher", handler: api } },
    },
    dev: { outboundService: blocked },
  }],
});

try {
  await runtime.ready;
  firstVisit = new Promise(resolve => { releaseReads = resolve; });
  let serialReads;
  const timeout = setTimeout(() => {
    serialReads = [...initialReads];
    releaseReads();
  }, 3500);
  try {
    const landing = await runtime.dispatchFetch("https://shirine.example/");
    assert.equal(landing.status, 200);
    await landing.text();
    assert.equal(serialReads, undefined, "These reads waited on earlier responses: " + serialReads);
    assert.equal(initialReads.size, 0);
    for (const [key, count] of calls) assert.equal(count, 1, key + " was requested twice on the landing page");
    assert.deepEqual([...calls.keys()].sort(), ["/api/config/reader", "/api/posts"]);
  } finally {
    clearTimeout(timeout);
    releaseReads();
    firstVisit = undefined;
    calls.clear();
  }
  console.log("Homepage overlaps a single anonymous reader snapshot and a separately authorized index");
  oldWorker = true;
  try {
    const previous = await runtime.dispatchFetch("https://shirine.example/", {
      headers:{cookie:"qa=reader", authorization:"Bearer fixture"},
    });
    assert.equal(previous.status,200);
    assert.match(await previous.text(), /id="navbar"/);
    assert.deepEqual([...calls.keys()].sort(), [
      "/api/config/reader", "/api/config/site", "/api/config/system", "/api/moments", "/api/pages", "/api/posts",
    ]);
    for (const [key,count] of calls) assert.equal(count,1,key+" duplicated on fallback");
  } finally {
    oldWorker = false;
    calls.clear();
  }
  archiveFixture = true;
  try {
    for (const partial of [false,true]) {
      calls.clear();
      const response = await runtime.dispatchFetch("https://shirine.example/archive/?tag=sky", {
        headers:{cookie:"qaLayout=a",authorization:"Bearer reader",...(partial ? {"X-Requested-With":"swup"} : {})},
      });
      assert.equal(response.status,200);
      const html = await response.text();
      const props = html.match(/<astro-island\b[^>]*ArchivePanel[^>]*>/)?.[0].match(/\bprops="([^"]+)"/)?.[1];
      assert.equal(calls.get("/api/posts"),1);
      assert.deepEqual(archiveWordQueries.splice(0), [partial ? "0" : null]);
      for (const label of ["Archive title", "Another entry", "/posts/qa-alias/", "/qa-permanent/", "2026-02-01", "sky", "Notes"]) {
        assert.ok(props?.includes(label), "Missing archive label " + label);
      }
      assert.doesNotMatch(html, /archive-(?:draft|summary|body|hint|cover|url|permission)-marker/);
      assert.doesNotMatch(props, /Omitted by tag|qa-excluded/);
      assert.doesNotMatch(html, /class="m3-blog-archive__item"[^>]+aria-label="Omitted by tag"/);
      assert.match(html, /class="archive-panel__crumb-value"[^>]*>#sky</);
      assert.ok(Buffer.byteLength(props) < 1000, "Two archive rows should not contain the original cards");
      assert.match(html, /href="\/posts\/qa-alias\/"/);
      assert.match(html, /href="\/qa-permanent\/"/);
    }
  } finally {
    archiveFixture = false;
    calls.clear();
  }
  console.log("Archive and partial visits receive only labels, dates and canonical paths");
  try {
    for (const mode of ["split","legacy","changed"]) {
      listingFixture = mode;
      for (const partial of [false,true]) {
        const response = await runtime.dispatchFetch("https://shirine.example/page/2/", {
          headers:{cookie:partial?"listing=guest":"listing=member",...(partial ? {"X-Requested-With":"swup"} : {})},
        });
        assert.equal(response.status,200);
        const html = await response.text();
        assert.deepEqual(listingReads.splice(0),[[8,8,partial ? "0" : null],...(mode==="changed" ? [[null,0,null]] : [])]);
        assert.doesNotMatch(html,/stale-card-marker|stale-address|Card summary (?:1|8|17|19)\./);
        assert.match(html,/data-current="2"/);
        const summaryIds = Array.from(html.matchAll(/Card summary (\d+)\./g),m=>Number(m[1]));
        assert.deepEqual([...new Set(summaryIds)],[9,10,11,12,13,14,15,16],mode);
        assert.equal(html.includes("/images/qa-listing-9.webp"),!partial);
        if (!partial) assert.ok(html.includes("Group 18"),"sidebar must include categories outside this page");
      }
    }
  } finally {
    listingFixture = undefined;
    calls.clear();
  }
  console.log("Home pagination joins only current authorized cards by ID and recovers from changed or legacy indexes");
  // Compare the same full document so a missing navigation shell cannot
  // masquerade as a successful reduction in the response size.
  const arrival = async headers => {
    const page = await runtime.dispatchFetch("https://shirine.example/archive/?lang=en", { headers });
    assert.equal(page.status, 200);
    assert.match(page.headers.get("cache-control") || "", /private, no-store/);
    const html = await page.text();
    assert.match(html, /data-reader-messages="en"/);
    assert.match(html, /id="navbar"/);
    assert.match(html, /id="furina-top-progress-line"/);
    assert.match(html, /data-initial-session/);
    return html;
  };
  const incoming = await arrival({ "sec-fetch-site": "cross-site" });
  assert.ok(incoming.includes('data-shirine-entry="site"'));
  assert.ok((await arrival({ "sec-fetch-site": "none" })).includes('data-shirine-entry="site"'));
  for (const headers of [
    { "sec-fetch-site": "same-origin" },
    { referer: "https://shirine.example/admin/" },
    { "sec-ch-prefers-reduced-motion": "reduce" },
  ]) {
    const internal = await arrival(headers);
    assert.doesNotMatch(internal, /data-shirine-entry=|class="shirine-tide"|#st-furina|shirine-entry__art/);
    assert.ok(incoming.length - internal.length >= entryArt.length, "The unused entry drawing was still sent");
  }
  console.log("External arrivals keep the welcome, internal full navigations skip its bytes");
  layoutFixture = "images";
  for (const lang of ["zh_CN", "zh_TW", "en-GB", "ja-JP", "es", "ko-KR", "th", "id", "tr", "vi-VN"]) {
    const response = await runtime.dispatchFetch("https://shirine.example/music/?lang=" + lang, {
      headers: { cookie: "qaImages=1", "sec-fetch-site": "same-origin" },
    });
    assert.equal(response.status, 200);
    const html = verifyReaderLabels(await response.text(), lang);
    const labels = getTranslation(lang);
    for (const area of ["<div[^>]*floating-music-wrapper", "<section[^>]*data-music-stage", "<dialog"]) {
      assert.match(html, new RegExp(area + "[^>]*data-music-controls"), lang + " music gesture ownership");
    }
    const controls = html.match(/<button\b[^>]*class="[^"]*\b(?:floating-music-btn|music-skip)\b[^"]*"[^>]*>/g) || [];
    assert.deepEqual(controls.map(tag => tag.match(/aria-label="([^"]*)"/)?.[1]),
      [labels.musicPlay, labels.musicPrevious, labels.musicNext], lang + " floating music controls");
    const stage = html.match(/<section\b[^>]*data-music-stage[^>]*>([\s\S]*?)<\/section>/)?.[1];
    assert.ok(stage && stage.includes('aria-label="' + labels.musicPlay + '"'), lang + " music room controls");
  }
  console.log("Music room and floating controls use the same labels in all ten languages");
  const imagePage = await runtime.dispatchFetch("https://shirine.example/", { headers: { cookie: "qaImages=1" } });
  assert.equal(imagePage.status, 200);
  await verifyReadingImages(await imagePage.text());
  layoutFixture = undefined;
  maintenance = true;
  for (const [path, headers] of [["/", {}], ["/moments/", {"X-Requested-With":"swup"}], ["/rss.xml", {}]]) {
    const paused = await runtime.dispatchFetch("https://shirine.example" + path, { headers });
    assert.equal(paused.status, 503, path);
    assert.equal(paused.headers.get("cache-control"), "no-store");
    assert.match(await paused.text(), /href="\/admin\/"/);
  }
  const adminDuringPause = await runtime.dispatchFetch("https://shirine.example/admin/");
  assert.equal(adminDuringPause.status, 200, "Owner must be able to exit maintenance");
  await adminDuringPause.text();
  maintenance = false;
  // Review links are standalone text previews. Their local CSS must never
  // change the blocking stylesheet or include account UI on other routes.
  const review = await runtime.dispatchFetch("https://shirine.example/review/");
  assert.equal(review.status, 200);
  assert.equal(review.headers.get("referrer-policy"), "no-referrer");
  assert.match(review.headers.get("cache-control") ?? "", /no-store/);
  assert.match(review.headers.get("x-robots-tag") ?? "", /noindex/);
  const reviewHtml = await review.text();
  assert.match(reviewHtml, /white-space:\s*pre-wrap/);
  assert.doesNotMatch(reviewHtml, /data-initial-session|site-drawer|<link\b[^>]*rel="stylesheet"/);
  calls.clear();
  for (const visible of [true, false]) {
    enabled = visible;
    const routes = visible ? ["/", "/moments/", "/albums/", "/archive/", "/about/", "/admin/",
      "/admin/write/post/new/", "/admin/write/moment/42/", "/admin/ai/",
      "/posts/qa-enabled/", "/posts/qa-disabled/", "/posts/qa-locked/"] : ["/", "/admin/"];
    for (const route of routes) {
      const mode = route.startsWith("/admin/") ? "admin" : "guest";
      const configReads = calls.get("/api/config/site") || 0;
      const systemReads = calls.get("/api/config/system") || 0;
      const readerReads = calls.get("/api/config/reader") || 0;
      const response = await runtime.dispatchFetch("https://shirine.example" + route);
      assert.equal(response.status, 200, route);
      if (mode === "admin") {
        assert.equal(calls.get("/api/config/reader") || 0,readerReads,route+" must not prefetch the reader layout");
        assert.equal(calls.get("/api/config/site") || 0, configReads, route + " should not fetch public layout data for a login");
        assert.equal(calls.get("/api/config/system") - systemReads, 1, route + " needs a single appearance read");
      }
      assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/, route);
      assert.match(response.headers.get("server-timing") ?? "", /^shirine;dur=\d+$/, route + " render timing");
      assert.equal(response.headers.get("cache-control"), "private, no-store", route + " HTML must not be shared");
      const vary = (response.headers.get("vary") ?? "").toLowerCase().split(",").map(v => v.trim());
      for (const name of ["cookie", "x-requested-with"]) {
        assert.equal(vary.filter(key => key === name).length, 1, route + " vary " + name);
      }
      const html = await response.text();
      const sheets = [...html.matchAll(/<link\b[^>]*rel="stylesheet"[^>]*href="([^"]+)"/g)]
        .map(hit => hit[1]);
      const shells = sheets.filter(path => /^\/_astro\/(?:index|admin-shell)\.[\w-]+\.css$/.test(path));
      assert.equal(shells.length, 1, route + " should have one blocking shell stylesheet");
      const [criticalCss] = shells;
      const shellCss = readFileSync(join(dist, criticalCss), "utf8");
      const sharedSelector = mode === "admin" ? ".media-replacement.svelte-" : ".site-drawer.svelte-";
      assert.ok(shellCss.includes(sharedSelector), route + " missing shared component styles");
      assert.ok(!html.includes(sharedSelector), route + " repeats static styles in personalized HTML");
      assert.ok(!html.includes("--cover-placeholder:"), route + " repeats the fallback in the response");
      const placeholder = /--cover-placeholder:\s*url\(["']?([^"')]+)["']?\)/.exec(shellCss)?.[1];
      if (mode === "guest") {
        assert.ok(publicScenes.has(placeholder), route + " must use a built-in fallback in the cached reader sheet");
        assert.ok(!sheets.some(file => /^\/_astro\/(?:fancybox-module|ProgressIndicator|IconButton)\./.test(file)),
          route + " blocks rendering on a duplicate component stylesheet");
      } else {
        assert.equal(placeholder, undefined, "Reader cover duplicated in the admin sheet");
      }
      assert.equal(response.headers.get("link"), "<" + criticalCss + ">; rel=preload; as=style",
        route + " should announce just its own blocking sheet before the document");
      if (route === "/") {
        if (visible) checkHomeBundles(join(dist, "_astro"), html);
        const styles = [...html.matchAll(/<link\b[^>]*\bhref="(\/_astro\/[\w.-]+\.css)"/g)];
        assert.equal(styles.length, 1, "The homepage drawer and cursor styles should not delay first paint");
        assert.match(criticalCss, /^\/_astro\/index\.[a-f0-9]{16}\.css$/, "The homepage must use the shared reader sheet");
        assert.ok(Buffer.byteLength(shellCss) <= 540 * 1024, "Reader shell CSS exceeded 540 KiB");
        assert.ok(shellCss.includes(".site-drawer__panel") && shellCss.includes(".cursor-layer"), "Missing drawer or cursor styles");
      }
      assert.doesNotMatch(html, /@@SHIRINE_(?:MENU|ADMIN)_PRELOAD@@/, "Unresolved login or navigation modules");
      const sessionScripts = [...html.matchAll(/<script\s+data-(admin|initial)-session\b/g)];
      assert.equal(sessionScripts.length, 1, route + " starts only one initial session");
      assert.equal(sessionScripts[0][1], mode === "admin" ? "admin" : "initial");
      assert.ok(sessionScripts[0].index < html.indexOf("</head>"));
      if (mode === "guest") {
        const menu = html.match(/component-url="(\/_astro\/UserNavMenu\.[\w-]+\.js)"/)?.[1];
        const hints = Array.from(html.matchAll(/<link\b[^>]*rel="modulepreload"[^>]*href="([^"]+)"/g), m => m[1]);
        assert.ok(menu && hints.includes(menu) && hints.some(path => path.startsWith("/_astro/auth.")), route + " should discover the user menu early");
        assert.equal(new Set(hints).size, hints.length, "Duplicate user menu module hints");
        assert.ok(hints.some(path => path.startsWith("/_astro/Live2DControl.")), "Discover the controller early");
        assert.ok(hints.some(path => path.startsWith("/_astro/Icon.")), route + " should discover toolbar icons early");
        assert.ok(!hints.some(path => path.startsWith("/_astro/reader.")), "Menu must not depend on the full reader dictionary");
        for (const path of hints) {
          assert.match(path, /^\/_astro\/[\w.-]+\.js$/);
          assert.doesNotMatch(path, /AdminEntry|AdminDashboard|Workbench|WritingList|PostStudio|MomentComposer|WritingEditor|AuthModal|OAuthButtons|TurnstileGate/);
          readFileSync(join(dist, path));
        }
      }
      assert.equal(html.includes("/_astro/AdminEntry."), mode === "admin", route + " unexpected admin code");
      assert.ok(/^<!doctype html>[\s\S]*<body\b[\s\S]*<\/body>\s*<\/html>\s*$/i.test(html), route + " incomplete HTML");
      assert.ok(html.includes("data-asset-recovery"), route + " lacks the asset recovery script");
      assert.match(html, /body:has\(dialog\[open\]\)\s*#shirine-asset-notice\s*\{\s*display:\s*none\s*!important/,
        route + " leaves a page-level retry behind an active modal");
      assert.equal(html.includes("<section data-admin-pending"), mode === "admin", route + " wrong admin fallback");
      const welcome = html.match(/<div data-admin-welcome\b/);
      assert.equal(Boolean(welcome), route === "/admin/", route + " unexpected welcome screen");
      if (welcome) {
        const image = html.split("</head>")[0].match(/data-admin-art="(\/_astro\/shirine-admin-welcome\.[\w-]+\.webp)"/)?.[1];
        assert.ok(image && readFileSync(join(dist, image)).length, "Missing admin portrait");
      } else {
        assert.ok(!html.includes("shirine-admin-welcome."), route + " should not request admin artwork");
      }
      assert.doesNotMatch(html, /(?:src|href)="[^"]*furina-loading\.svg/, route + " requires a separate entry image request");
      if (mode === "guest") {
        assert.equal(html.match(/data-shirine-entry="/g)?.length, 1, route + " needs one entry animation");
        assert.ok(html.includes('data-shirine-entry="site"'), route + " wrong entry mode");
        const drawing = html.match(/<svg\b[^>]*class="shirine-tide"[^>]*>[\s\S]*?<\/svg>/)?.[0];
        assert.ok(drawing, route + " missing inline entry drawing");
        assert.ok(drawing.replaceAll("\r", "").trim() === entryArt, route + " should embed the complete entry artwork");
        // Symbol references can outlive their definitions when a visitor changes pages.
        assert.doesNotMatch(html, /<use\b[^>]*href="#ai:/, route + " needs self-contained icons");
        assert.equal(html.match(/id="fab-comment-btn"/g)?.length, 1, route + " missing persistent comment control");
        assert.equal(html.match(/data-gallery-hydration/g)?.length, 1, route + " missing early gallery click handling");
        if (route === "/about/" || (route.startsWith("/posts/qa-") && route !== "/posts/qa-locked/")) {
          const ownerCard = html.match(/<a\b[^>]*data-github-repo="yiran168\/Shirine"[^>]*>[\s\S]*?<\/a>/i)?.[0];
          if (ownerCard || route !== "/about/") {
            assert.ok(ownerCard?.includes("data-github-local-avatar"), route + " missing local author picture");
            const picture = ownerCard.match(/<img\b[^>]*\bsrc="(\/assets\/images\/owner\/[0-9a-f]+-64\.webp)"/);
            assert.ok(picture, route + " missing thumbnail for the author's repository");
            assert.ok(readFileSync(join(dist, picture[1])).length > 0, route + " empty repository avatar");
            assert.ok(html.includes('data-swup-optional="github-card"'), route + " missing card styles");
          }
        }
        if (route.startsWith("/posts/qa-")) {
          const showThread = route === "/posts/qa-enabled/";
          assert.ok(html.includes('data-has-comments="' + showThread + '"'), route + " wrong comment visibility");
          assert.equal(html.includes('id="comments"'), showThread, route + " unexpected comment container");
          assert.equal(html.includes('id="discussion-post:1"'), showThread, route + " wrong comment target");
          if (showThread) {
            assert.match(html, /<button[^>]*class="reaction [^"]*"[^>]*aria-pressed="true"[^>]*>[\s\S]*?<span[^>]*>17<\/span>/);
            assert.match(html, /<summary[^>]*>[\s\S]*?class="count[^"]*"[^>]*>31<\/span>/);
            assert.equal(calls.has("/api/discussions/post:1"), false, "Closed comments should not fetch the full thread");
          }
          assert.equal(html.includes('data-github-repo="yiran168/Shirine"'), route !== "/posts/qa-locked/",
            route + " unexpected repository card");
        }
        // Each browser navigation replaces exactly one of each of these containers.
        for (const container of [/<main\b/g, /\bid="toc"/g, /\bid="config-carrier"/g]) {
          assert.equal(html.match(container)?.length, 1, route + " missing or duplicate " + container);
        }
        const script = html.match(/src="\/_astro\/(page\.[\w-]+\.js)"/)?.[1];
        assert.ok(script, route + " missing navigation module");
        const entry = readFileSync(join(dist, "_astro", script), "utf8");
        assert.ok(!entry.includes("requestIdleCallback"), "Navigation must start even if the browser stays busy");
        assert.ok(!html.includes('id="page-height-extend"') && !html.includes("transition-swup-fade"),
          route + " must remain readable while fetching the next page");
      } else {
        assert.doesNotMatch(html, /data-shirine-entry=|class="shirine-tide"|furina-admin-loader|id="admin-(?:account|password)"/,
          route + " must not replay the site splash or render a sign-in form before the session check");
        assert.doesNotMatch(html, /<link\b[^>]*href="\/_astro\/(dynamic-formula|mermaid|CursorEffects)\..*?\.css"/, "Wait for the actual editor or cursor settings");
        assert.ok(html.includes('data-liquid-glass="' + (visible ? "liquid" : "none") + '"'), route + " admin glass");
        assert.ok(html.includes("AdminEntry.") && /<body\b[^>]*\bdata-no-swup\b/.test(html), route);
        assert.ok(html.includes('href="' + route + '?lang='), route + " retry must reopen the original workspace");
        assert.doesNotMatch(html, /\/_astro\/(AdminDashboard|Workbench|EditionCenter|Series|Maintenance|Backup|SystemSettings|MediaLibrary|AlbumWorkspace|PageWorkspace|MemberWorkspace|FriendWorkspace|WritingList|TaxonomyManager|PostStudio|MomentComposer|WritingEditor|account-settings|DiscussionModeration|StorageSettings|NavigationSettings|MarkdownImport|WritingGuide)\./,
          "No editor scripts or styles before authentication");
        const entry = html.match(/component-url="(\/_astro\/AdminEntry\.[\w-]+\.js)"/)?.[1];
        const hints = Array.from(html.matchAll(/<link\b[^>]*rel="modulepreload"[^>]*href="([^"]+)"/g), m => m[1]);
        assert.ok(entry && hints.includes(entry) && hints.some(path => path.startsWith("/_astro/client.svelte.")),
          "Preload the admin login and Svelte renderer");
        assert.equal(new Set(hints).size, hints.length, "Duplicate admin module hints");
        const loginScript = readFileSync(join(dist, entry), "utf8");
        const workspace = loginScript.match(/import\(["'`]\.\/(AdminDashboard\.[\w-]+\.js)["'`]\)/)?.[1];
        assert.ok(workspace, "The dashboard must be dynamically imported");
        assert.match(loginScript, /import\(["'`]\.\/Workbench\.[\w-]+\.js["'`]\)/);
        assert.match(loginScript, /_astro\/Workbench\.[\w-]+\.css/);
        assert.match(loginScript, /_astro\/AdminDashboard\.[\w-]+\.css/);
        assert.ok(!loginScript.includes("config-system-ai-enabled"), "Settings are part of the private workspace");
        const dashboard = readFileSync(join(dist, "_astro", workspace), "utf8");
        assert.ok(Buffer.byteLength(dashboard) < 118 * 1024, "Keep the overview bundle below 118 KiB");
        const editions = dashboard.match(/import\(["'`]\.\/(EditionCenter\.[\w-]+\.js)["'`]\)/)?.[1];
        assert.ok(editions, "Load publishing tools only when the workspace opens");
        const editionScript = readFileSync(join(dist, "_astro", editions), "utf8");
        assert.ok(dashboard.includes("data-asset-retry") && dashboard.includes("data-asset-reload"),
          "Offer a panel retry and a separate reload after repeated failures");
        const settings = dashboard.match(/import\(["'`]\.\/(SystemSettings\.[\w-]+\.js)["'`]\)/)?.[1];
        assert.ok(settings && !dashboard.includes("config-system-ai-enabled"), "Defer system settings until selected");
        const settingsScript = readFileSync(join(dist, "_astro", settings), "utf8");
        const writingList = dashboard.match(/import\(["'`]\.\/(WritingList\.[\w-]+\.js)["'`]\)/)?.[1];
        assert.ok(writingList, "Defer the management lists on direct editor links");
        const pagePanel = dashboard.match(/import\(["'`]\.\/(PageWorkspace\.[\w-]+\.js)["'`]\)/)?.[1];
        assert.ok(pagePanel, "Defer page management");
        const pageScript = readFileSync(join(dist, "_astro", pagePanel), "utf8");
        const listScript = readFileSync(join(dist, "_astro", writingList), "utf8");
        assert.doesNotMatch(listScript, /\/admin\/editor\/draft\/|data-content-editor|data-taxonomy-review/);
        for (const [script, sections] of [
          [editionScript, ["Maintenance", "Backup", "Series"]],
          [listScript, ["TaxonomyManager"]],
          [pageScript, ["WritingEditor"]],
          [dashboard, ["AlbumWorkspace", "PageWorkspace", "MemberWorkspace", "FriendWorkspace", "WritingList",
            "MediaLibrary", "PostStudio", "MomentComposer", "MarkdownImport", "DiscussionModeration", "WritingGuide",
            "UploadReview", "PublicationChecks",
            "Projects", "Devices", "Skills", "Compass", "Anime", "Timeline"]],
          [settingsScript, ["account-settings", "StorageSettings", "NavigationSettings"]],
        ]) {
          for (const section of sections) {
            assert.ok(["'", '"', "`"].some(q => script.includes("import(" + q + "./" + section + ".")), section + " must be loaded on demand");
          }
        }
        for (const marker of ["config-adjust-points-delta","album-editor-title","page-editor-title","config-friend-form-url","data-taxonomy-review"]) {
          assert.ok(!dashboard.includes(marker), marker + " should only exist in its own workspace");
        }
        assert.ok(!dashboard.includes("/admin/editor/draft/"), "Writing tools must not be part of the overview");
        for (const path of hints) {
          assert.match(path, /^\/_astro\/[\w.-]+\.js$/);
          assert.doesNotMatch(path, /AdminDashboard|Workbench|WritingList|admin-(?:en|ja|zh_CN|zh_TW)\.|editor-markdown|video-directive|translation\.|Icon\./);
          readFileSync(join(dist, path));
        }
        checkAdminStyles(join(dist, "_astro"), html, !checkedAdminBundles);
        if (!checkedAdminBundles) {
          checkAdminBundles(join(dist, "_astro"), hints);
          checkedAdminBundles = true;
        }
      }
      const marker = 'data-mascot-mode="' + mode + '"';
      assert.equal(html.includes(marker), visible, route + " unexpected bootstrap state");
      assert.doesNotMatch(html, /data-model-connection=/, "no CDN connection for disabled or local models");
      assert.match(html, /<link\b[^>]*rel="icon"[^>]*href="\/assets\/images\/owner\/[a-f0-9]+-64\.webp"/, "use the small local favicon");
      assert.equal(html.includes("data-mascot-src="), visible, route + " unexpected frame state");
      assert.equal(html.includes("noir-preview.webp"), visible, route + " wrong guest or admin preview");
      assert.ok(!html.includes("/pio/l2d-widget.min.js"), route + " must load the renderer in the frame only");
      if (visible) {
        const stylesheet = shellOffset(html);
        assert.ok(stylesheet < html.indexOf(marker), route + " loads mascot before styles");
        const previewHints = html.match(/<link\b(?=[^>]*\bnoir-preview\.webp)[^>]*>/g) ?? [];
        assert.equal(previewHints.length, 1, route + " must hint the preview only once");
        assert.ok(html.indexOf(previewHints[0]) < stylesheet, route + " preview must be discoverable before blocking styles");
        assert.match(previewHints[0], /fetchpriority="high"/, route + " needs an early draggable preview");
        const firstFrame = html.match(/<img\b[^>]*data-preview-src="[^"]+"[^>]*>/g) ?? [];
        assert.equal(firstFrame.length, 1, route + " needs one reusable preview");
        assert.match(firstFrame[0], /data-preview-src="\/pio\/models\/NOIR\/noir-preview\.webp"/);
        assert.doesNotMatch(firstFrame[0], /\s(?:src|srcset)=/, "respect a dismissed mascot before hydration");
        assert.ok(!html.includes('class="mascot-body '), route + " cannot intercept input before the artwork loads");
        assert.ok(html.includes('data-mascot-src="' + mascotHost + '#' + packed + '"'), route + " must use the direct Pages host and matching model");
        assert.ok(html.includes('data-packed="' + packed + '"'), route + " mismatched preload");
      }
      console.log(route, "HTML verified,", html.length, "characters, mascot", visible ? "enabled" : "disabled");
    }
  }
  enabled = true;
  const samples = defaultMascotLibrary().filter(item => isMascotSample(item.url));
  assert.deepEqual(samples.map(item => item.name).sort(), ["Hiyori", "Mao"]);
  for (const { name, url } of [...samples, { name: "custom", url: "https://models.example/Mao/Mao.model3.json" }]) {
    live2dModel = url;
    for (const route of ["/", "/admin/"]) {
      const html = await (await runtime.dispatchFetch("https://shirine.example" + route)).text();
      const frame = html.match(/<iframe\b[^>]*data-mascot-src="[^"]+"[^>]*>/)?.[0];
      assert.ok(frame?.includes('data-mascot-src="' + mascotHost + '"'), route + " missing versioned frame");
      assert.ok(frame && !frame.includes("data-packed=") && !html.includes("noir-preview.webp"),
        route + " unexpected built-in assets for " + name);
      const hints = [...html.matchAll(/href="(\/pio\/models\/\w+-preview\.webp)"/g)].map(match => match[1]);
      assert.deepEqual(hints, name === "custom" ? [] : ["/pio/models/" + name.toLowerCase() + "-preview.webp"]);
      const previews = [...html.matchAll(/<img\b[^>]*\bdata-preview-src="([^"]+)"/g)].map(match => match[1]);
      assert.deepEqual(previews, hints, route + " early preview must match the model hint");
      if (name !== "custom") assert.ok(html.indexOf(hints[0]) < shellOffset(html), route + " late preview");
      assert.equal(html.includes("data-model-connection="), name !== "custom", route + " unexpected CDN fetch");
      assert.equal(html.match(/data-sample-url="([^"]*)"/)?.[1], name === "custom" ? undefined : url);
      assert.equal(html.match(/data-sample-images="([^"]*)"/)?.[1],
        name === "custom" ? undefined : sampleTextureFiles(url).join(" "), "Only pinned models get early images");
      if (name !== "custom") assert.ok(html.indexOf("data-model-connection=") < shellOffset(html));
      assert.equal(frame.match(/data-sample="([^"]*)"/)?.[1], name === "custom" ? undefined : url,
        route + " only trusted sample manifests can start before renderer init");
    }
  }
  live2dModel = undefined;
  console.log("Mao, Hiyori and custom model preload attributes verified for public and admin pages");
  calls.clear();
  const feed = await runtime.dispatchFetch("https://shirine.example/moments/rss.xml",{headers:{cookie:"qa=reader"}});
  assert.equal(feed.status,200);
  const xml=await feed.text();
  assert.deepEqual([...calls.keys()].sort(),["/api/config/site","/api/moments"]);
  assert.equal(calls.get("/api/moments"),1,"A feed should not read the timeline count");
  assert.match(xml,/A quiet morning/);
  assert.match(xml,/https:\/\/shirine\.example\/moments\/91\//);
  assert.doesNotMatch(xml,/qa-private-note|qa-hidden-draft|signature=|\/api\/blob\//);
  const missing=await runtime.dispatchFetch("https://shirine.example/moments/92/");
  assert.equal(missing.status,404,"An unpublished moment cannot return a successful page");
  await missing.text();
  let albumScene;
  for (const route of ["/", "/moments/", "/moments/91/", "/search/?q=Signal", "/music/", "/archive/", "/about/", "/posts/qa-enabled/",
    "/posts/qa-locked/", "/posts/qa-disabled/", "/albums/", "/albums/qa/"]) {
    const url = "https://shirine.example" + route;
    const direct = await runtime.dispatchFetch(url);
    assert.equal(direct.status, 200, route);
    const full = await direct.text();
    assert.doesNotMatch(full, /qa-private-(cover|thumbnail|photo|article)/, route + " guest HTML must not serialize locked covers");
    const kind = route.startsWith("/albums/") ? "album" : route === "/posts/qa-locked/" ? "post" : undefined;
    const scene = kind && verifyLockedPreview(full, kind, true);
    if (kind === "album") {
      albumScene ??= scene;
      assert.equal(scene, albumScene, "album list and detail should share the same landscape");
    }
    if (route === "/") {
      // Check the delivered rules. The optimizer can collapse the standard
      // declaration into only a vendor prefix even if both exist in source.
      const css = [...full.matchAll(/<link\b[^>]*\bhref="(\/_astro\/[\w.-]+\.css)"[^>]*>/g)]
        .map(match => readFileSync(join(dist, match[1]), "utf8")).join("\n") + full;
      assert.ok(/[{;]\s*backdrop-filter:\s*blur\(var\(--glass-blur\)\)\s+saturate\(var\(--glass-saturation\)\)/.test(css),
        "Compiled glass needs the standard backdrop-filter declaration");
      assert.ok(css.includes("-webkit-backdrop-filter:blur(var(--glass-blur))"), "Missing glass fallback for older WebKit");
      assert.ok(css.includes("--lens-reflection:") && css.includes("var(--lens-map,"), "Missing liquid lens in public styles");
      assert.doesNotMatch(css, /@keyframes progress-hop\b/, "Only the wave's tip follows the portrait vertically");
      assert.match(css, /#furina-top-progress-line \.progress-trail\s*\{[^}]*right:\s*14px/, "Start the wave at the portrait centre");
      assert.match(css, /#furina-top-progress-line \.progress-trail\s*\{[^}]*scaleX\(-1\)/, "The wave travels to the left");
      assert.match(css, /@keyframes progress-shine\b/, "Keep the progress highlights on the wave");
      assert.match(css, /#furina-top-progress-bar\.progress-finishing\s*\{[^}]*opacity:\s*0/, "Fade both the portrait and progress line before stopping their motion");
      for (const [mode, blur] of [["subtle", 12], ["vibrant", 22], ["crystal", 8], ["liquid", 18]]) {
        const rule = css.match(new RegExp('body\\[data-liquid-glass="?'+ mode +'"?\\]\\s*\\{([^}]+)\\}'))?.[1];
        assert.ok(rule?.replaceAll(" ", "").includes("--glass-blur:" + blur + "px"), "Missing glass mode " + mode);
      }
      if (full.includes('id="m3e-texture-canvas"')) assert.ok(css.includes("m3e-texture-starlight-float"));
      console.log("Shared background texture and standard glass blur rules verified");
    }
    assert.ok(full.includes('id="navbar"') && full.includes('id="fab-comment-btn"'), route + " needs a full shell");
    assert.ok(full.includes("data-drawer-start") && full.includes('aria-controls="site-navigation-drawer"'),
      route + " missing early drawer controls");
    assert.ok(full.includes("display-settings:ready") && full.includes('aria-controls="display-setting"'),
      route + " missing early palette controls");
    let position = full.indexOf('id="display-settings-switch"');
    assert.ok(position >= 0, route + " missing palette trigger");
    for (const name of ["DisplaySettings.", "LightDarkSwitch.", "UserNavMenu."]) {
      position = full.indexOf(name, position + 1);
      assert.ok(position >= 0, route + " incorrect keyboard order for " + name);
    }
    const nav = full.match(/<div\b[^>]*id="navbar"[\s\S]*?<\/nav>/)?.[0];
    assert.ok(nav?.includes('data-icon="material-symbols:home-outline-rounded"'), route + " missing inline home icon");
    assert.equal(full.match(/id="furina-top-progress-line"/g)?.length, 1, route + " needs a single navigation indicator");
    assert.match(full, /data-progress-style="(?:dual|single)"/, route + " missing progress style");
    assert.equal(full.match(/<img\b[^>]*\bprogress-mascot\b/g)?.length, 1, route + " needs one progress portrait");
    const trail = full.match(/<div\b[^>]*id="furina-top-progress-line"[^>]*>\s*(<svg\b[^>]*\bprogress-trail\b[^>]*>[\s\S]*?<\/svg>)\s*<img\b[^>]*\bprogress-mascot\b/)?.[1];
    assert.ok(trail, route + " progress trail and portrait must travel together");
    assert.equal(trail.match(/id="shirine-progress-wave"/g)?.length, 1, route + " needs one shared wave");
    assert.equal(trail.match(/href="#shirine-progress-wave"/g)?.length, full.includes('data-progress-style="dual"') ? 3 : 2, route + " one base stroke and the selected highlights");
    assert.doesNotMatch(full, /component-url="[^"]*\/RouteProgress\./, route + " duplicate route progress");
    for (const [button] of nav.matchAll(/<button\b[^>]*aria-haspopup="menu"[^>]*>/g)) {
      const id = button.match(/id="(nav-trigger-\d+)"/)?.[1];
      const panel = button.match(/aria-controls="(nav-submenu-\d+)"/)?.[1];
      assert.ok(id && panel && button.includes('aria-expanded="false"'), route + " missing menu trigger state");
      const menu = nav.match(new RegExp('<div\\b[^>]*id="' + panel + '"[^>]*>'))?.[0];
      assert.ok(menu?.includes('role="menu"') && menu.includes('aria-labelledby="' + id + '"'), route + " unlabelled navigation menu");
    }
    assert.doesNotMatch(full, /component-url="[^"]*\/FAB\./, route + " native floating controls need no extra client runtime");
    assert.doesNotMatch(full, /@keyframes m3e-texture-/, route + " background rules belong in the shared stylesheet");
    const calendarBar = full.match(/<header\b[^>]*class="m3-calendar__bar\b[^>]*>([\s\S]*?)<\/header>/)?.[1];
    if (calendarBar) {
      assert.equal(calendarBar.match(/<svg\b/g)?.length, 2, route + " calendar buttons need both offline icons");
      assert.ok((calendarBar.match(/<path\b/g)?.length || 0) >= 2, route + " calendar icons have no paths");
    }
    calls.clear();
    const response = await runtime.dispatchFetch(url, { headers: { "X-Requested-With": "swup" } });
    assert.equal(response.headers.get("link"), null, route + " must reuse existing page styles");
    assert.equal(response.status, 200, route);
    assert.match(response.headers.get("vary") || "", /X-Requested-With/i);
    assert.match(response.headers.get("vary") || "", /\bCookie\b/i);
    assert.match(response.headers.get("cache-control") || "", /private, no-store/);
    const html = await response.text();
    assert.doesNotMatch(html, /data-reader-messages=/, "Swup must reuse the shell dictionary");
    assert.match(html, /<html\b[^>]*data-count-reads="true"/, route + " lost the enabled reading counter");
    assert.match(html, /<html\b[^>]*data-registration-enabled="false"/, route + " reopened registration");
    assert.doesNotMatch(html, /<script\b[^>]*data-(?:asset-recovery|gallery-hydration|theme-init)\b/,
      route + " repeats scripts from the persistent reader shell");
    for (const selector of [/<main\b/g, /\bid="toc"/g, /\bid="config-carrier"/g]) {
      assert.equal(html.match(selector)?.length, 1, route + " expected one navigation target " + selector);
    }
    assert.doesNotMatch(html, /id="(?:navbar|fab-comment-btn|shirine-mascot|sidebar|sidebar-secondary)"/);
    assert.doesNotMatch(html, /data-shirine-entry=|class="shirine-tide"|data-drawer-start/, route + " should skip the entry animation and drawer on navigation");
    assert.doesNotMatch(html, /<use\b[^>]*href="#ai:/, route + " visit relies on stale symbol definitions");
    if (route === "/posts/qa-enabled/") {
      const heading = html.match(/<h2\b[^>]*\bid="([^"]+)"[^>]*>Preview heading/)?.[1];
      assert.ok(heading && html.includes('href="#' + heading + '"'), "Article navigation lost its TOC target");
    }
    assert.doesNotMatch(html, /<script\s+data-(?:initial|admin)-session\b|<link\b[^>]*rel="modulepreload"[^>]*UserNavMenu\./,
      route + " must reuse the session and navigation shell");
    for (const rendered of [full,html]) {
      if (route === "/moments/91/") {
        assert.match(rendered,/<title>[^<]*A quiet morning/i);
        assert.equal(rendered.match(/id="moment-91"/g)?.length,1);
        assert.doesNotMatch(rendered,/<meta\b[^>]*qa-transient/);
      }
      if (route === "/search/?q=Signal") {
        assert.ok(rendered.includes("data-search-results") && rendered.includes('rel="next"'));
        assert.match(rendered,/<mark\b[^>]*>Signal<\/mark>/);
        assert.doesNotMatch(rendered,/Nonpublic-signal|not-for-index/);
        assert.ok(rendered.includes('name="sort"') && rendered.includes('Travel (16)') && rendered.includes('Lake (12)'));
      }
      if (route === "/music/") assert.ok(rendered.includes("data-music-stage"),"Missing shared music stage");
    }
    if (route === "/moments/91/") {
      assert.equal(calls.get("/api/moments/91"),1);
      assert.equal(calls.get("/api/moments") || 0,0,"Direct navigation must not walk the timeline");
    }
    assert.ok(html.length < full.length, route + " should skip the persistent shell");
    assert.equal(html.match(/<title>.*?<\/title>/)?.[0], full.match(/<title>.*?<\/title>/)?.[0]);
    for (const marker of ['id="comments"', 'id="discussion-post:1"', 'data-has-comments="true"',
      'data-github-local-avatar', 'data-swup-optional="github-card"', "Preview heading", "data-protected-content="]) {
      assert.equal(html.includes(marker), full.includes(marker), route + " lost " + marker);
    }
    assert.equal(calls.get("/api/pages") || 0, 0, route + " loaded the navigation again");
    assert.equal(calls.get("/api/config/reader") || 0, 0, route + " repeated the full layout on Swup");
    if (kind) assert.equal(verifyLockedPreview(html, kind, true), scene, "Swup should keep the same landscape");
    assert.doesNotMatch(html, /qa-private-(cover|thumbnail|photo|article)/, route + " guest navigation must not serialize locked covers");
    assert.ok((calls.get("/api/posts") || 0) <= 1, route + " fetched the same index twice");
    assert.equal(calls.get("/api/config/site"), 1, route + " must resolve settings once");
    if (route === "/albums/qa/") {
      assert.equal(calls.get("/api/moments") || 0, 0);
      assert.equal(calls.get("/api/config/system") || 0, 0);
      assert.doesNotMatch(html, /qa-private-photo|discussion-album:42/);
    }
    console.log(route, "Swup verified,", html.length, "vs", full.length, "characters");
  }
  for (const member of [true, false, true, false]) {
    const response = await runtime.dispatchFetch("https://shirine.example/albums/qa/", {
      headers: { "X-Requested-With": "swup", cookie: member ? "qa=reader" : "qa=guest" },
    });
    const html = await response.text();
    assert.equal(response.status, 200);
    verifyLockedPreview(html, "album", !member);
    assert.equal(html.includes("qa-private-cover.webp"), member, "album cover must follow access");
    assert.equal(html.includes("qa-private-photo.webp"), member, "album access must stay request-specific");
    assert.equal(html.includes("discussion-album:42"), member, "discussion must follow album access");
  }
  for (const member of [false, true, false]) {
    const response = await runtime.dispatchFetch("https://shirine.example/albums/", {
      headers: { cookie: member ? "qa=reader" : "qa=guest" },
    });
    const html = await response.text();
    assert.equal(response.status, 200);
    verifyLockedPreview(html, "album", !member);
    assert.equal(html.includes("qa-private-cover.webp"), member, "list must omit the locked cover even in hydration data");
    assert.equal(html.includes("qa-private-thumbnail.webp"), member, "list must omit the locked preview");
    assert.ok(html.includes("data-protected-content="), "protect history after logout");
  }
  for (const member of [true, false, true]) {
    const response = await runtime.dispatchFetch("https://shirine.example/?lang=en", {
      headers: { cookie: member ? "qaIndex=reader" : "qaIndex=guest" },
    });
    assert.equal(response.status, 200);
    const full = await response.text();
    const html = verifyReaderLabels(full, "en");
    verifyLockedPreview(html, "post", !member);
    assert.equal(html.includes("Sign in to continue reading this post."), !member, "combined notice should lead with login");
    assert.doesNotMatch(html, /This post is password-protected\./, "no premature password instruction");
    assert.equal(full.includes("qa-card-cover.webp"), member, "locked cards must drop even legacy image fields");
    if (member) assert.match(html, /id="post-list"[^>]*data-protected-content="true"[^>]*data-no-swup-cache="true"/);
  }
  for (const restricted of [true, false]) {
    const slug = restricted ? "qa-granted" : "qa-public-cover";
    const response = await runtime.dispatchFetch("https://shirine.example/posts/" + slug + "/");
    const html = await response.text();
    assert.equal(response.status, 200);
    const cover = restricted ? "qa-private-article.webp" : "qa-public-article.webp";
    const [head, body] = html.split("</head>");
    assert.ok(body.includes(cover) && body.includes('id="post-cover"'), "An authorized reader should see the cover");
    assert.equal(head.includes(cover), !restricted, "A personal grant is not a social preview");
    assert.equal(body.includes("#post-cover img"), !restricted, "Keep private covers out of the poster");
  }
  console.log("Member and guest album and article permissions verified");
  assert.ok(siteViews.length && siteViews.every(view => view === "view=layout"), "ordinary pages should read only the layout");
  assert.ok(readerViews.length && readerViews.every(view=>view === "stats=1"),"ordinary documents should not request extra site sections");
  for (const section of ["projects", "devices", "skills", "anime", "compass", "timeline", "friends"]) {
    siteViews.length = 0;
    readerViews.length = 0;
    const response = await runtime.dispatchFetch("https://shirine.example/" + section + "/");
    await response.text();
    assert.equal(response.status, 200, section);
    assert.deepEqual(readerViews, ["section=" + (section === "friends" ? "friendApplyInfo" : section) + "&stats=1"], section);
    assert.deepEqual(siteViews, [], "no extra config request for " + section);
  }
  assert.deepEqual([...contentOrigins], ["https://shirine.example"], "SSR must recognize copied same-site media URLs");
  contentOrigins.clear();
  const alternate = await runtime.dispatchFetch("https://alternate.example/posts/qa-enabled/");
  assert.equal(alternate.status, 200);
  assert.deepEqual([...contentOrigins], ["https://alternate.example"], "Use each page's origin on a second hostname");
  console.log("Request-specific content origins verified");
  for (const old of ["/posts/qa-previous/", "/qa-old.html/"]) {
    const legacy = await runtime.dispatchFetch("https://shirine.example"+old+"?lang=ja&from=reader",
      {redirect:"manual"});
    assert.equal(legacy.status,302);
    const destination = new URL(legacy.headers.get("location"), "https://shirine.example");
    assert.equal(destination.href,"https://shirine.example/posts/qa-locked/?lang=ja&from=reader");
    await legacy.body?.cancel();
  }
  console.log("Historical article paths keep query parameters on same-origin redirects");
  for (const [query, cookie, locale, weekday] of [
    ["en", "zh_CN", "en", "Mon"], ["zh-TW", "ja", "zh_TW", "週一"],
    ["not_a_locale", "ja", "ja", "月"], ["", "zh_CN", "zh_CN", "周一"],
  ]) {
    const response = await runtime.dispatchFetch("https://shirine.example/?lang=" + query, {
      headers: { cookie: "shirine_lang=" + cookie, "X-Requested-With": "XMLHttpRequest" },
    });
    assert.equal(response.status, 200);
    const html = await response.text();
    verifyReaderLabels(html, locale);
    assert.ok(html.includes('data-ui-lang="' + locale + '"') && html.includes('id="navbar"'), locale);
    if (html.includes("m3-calendar__weekdays")) {
      const weekdays = html.match(/<div class="m3-calendar__weekdays\b[^>]*>([\s\S]*?)<\/div>/)?.[1];
      assert.ok(weekdays?.includes(">" + weekday + "<"), locale + " calendar weekday mismatch");
    }
    const setCookie = response.headers.get("set-cookie") || "";
    if (locale === cookie) assert.doesNotMatch(setCookie, /shirine_lang=/);
    else assert.ok(setCookie.includes("shirine_lang=" + locale), "language preference not saved");
  }
  for (const lang of ["en-GB", "ja-JP", "es", "ko-KR", "th", "id", "tr", "vi-VN"]) {
    const response = await runtime.dispatchFetch("https://shirine.example/?lang=" + lang);
    assert.equal(response.status, 200);
    verifyReaderLabels(await response.text(), lang);
  }
  const visit = await runtime.dispatchFetch("https://shirine.example/archive/", {
    headers: { "X-Requested-With": "swup", cookie: "shirine_lang=ja" },
  });
  assert.equal(visit.status, 200);
  const visitBody = await visit.text();
  assert.match(visitBody, /<html\b[^>]*data-ui-lang="ja"/);
  assert.doesNotMatch(visitBody, /data-reader-messages=|id="navbar"/, "Japanese visits must reuse the reader shell");
  console.log("Ten reader dictionaries, calendar locales, language cookies and normal XMLHttpRequest navigation verified");
  // Render different profile layouts and publication indexes on one Worker.
  // Only the formatting rules may survive between requests.
  for (const snapshot of ["a", "b", "a"]) {
    calls.clear();
    layoutFixture = snapshot;
    const other = snapshot === "a" ? "b" : "a";
    const response = await runtime.dispatchFetch("https://shirine.example/albums/qa/?lang=ja", {
      headers: { cookie: "qaLayout=" + snapshot },
    });
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.equal(calls.get("/api/posts"), 1, "sidebars and category strip must share a single post index");
    assert.equal(calls.get("/api/config/reader"), 1, "read one snapshot per request");
    for (const path of ["/api/config/site","/api/config/system","/api/pages","/api/moments"]) {
      assert.equal(calls.get(path) || 0, 0, path+" must share the existing snapshot");
    }
    assert.equal(html.includes('data-registration-enabled="false"'), snapshot === "b", "registration state must stay current across requests");
    const carrier = html.match(/<div[^>]*\bid="config-carrier"[^>]*>/)?.[0] || "";
    for (const [name, value] of Object.entries(snapshot === "a"
      ? { hue: 183, "color-style": "fidelity", "color-spec": "2021", "wallpaper-mode": "full", "texture-preset": "grid", "texture-opacity": 0.27 }
      : { hue: 240, "color-style": "vibrant", "color-spec": "2025", "wallpaper-mode": "none", "color-fixed": "true" })) {
      assert.ok(carrier.includes('data-' + name + '="' + value + '"'), "Published palette must follow this request: " + name);
    }
    assert.equal(html.includes('id="m3e-texture-canvas"'), snapshot === "a", "Honor the site texture switch at first paint");
    if (snapshot === "a") {
      assert.match(html, /id="m3e-texture-canvas"[^>]*data-motion="off"/);
      assert.match(carrier, /data-texture-motion="off"/);
    }
    assert.match(carrier, /data-palette-options="[01]{6}"/);
    assert.ok(html.includes('data-liquid-glass="' + (snapshot === "a" ? "liquid" : "none") + '"'));
    // Style values and sidebar order are request-scoped. Never interpolate invalid CSS from a legacy setting.
    const grid = html.match(/<div\b[^>]*id="main-grid"[^>]*>/)?.[0];
    assert.ok(grid && !grid.includes("malformed-style"));
    for (const attr of ['data-card-gap="24"', 'data-card-radius="0"', 'data-card-opacity="72"']) {
      assert.equal(grid.includes(attr), snapshot === "a", attr);
    }
    const widgets = [...html.matchAll(/data-sidebar-widget="(\w+)"/g)].map(match=>match[1]);
    assert.equal(widgets.length, new Set(widgets).size, "widgets cannot be duplicated");
    assert.equal(widgets[0], snapshot === "a" ? "tags" : "profile");
    assert.deepEqual(widgets.slice(-3), snapshot === "a" ? ["calendar","toc","stats"] : ["stats","calendar","toc"]);
    const pointer = html.match(/\bdata-cursor-effect="([^"]+)"/)?.[1];
    assert.ok(pointer, "the palette must receive a site preference");
    assert.deepEqual(JSON.parse(pointer.replace(/&quot;|&#34;/g, '"')), {
      enabled: snapshot === "a", style: snapshot === "a" ? "stars" : "ripple", intensity: 37,
    }, "cursor effect must be read from this request");
    assert.ok(html.includes("ホーム") && html.includes("アーカイブ"), "Japanese navigation needs translated labels");
    for (const field of ["Category-", "Tag-", "Title-"]) {
      assert.ok(html.includes(field + snapshot) && !html.includes(field + other), field + " must use the current index");
    }
    const stats = html.match(/<ul\b[^>]*class="m3-site-stats\b[^>]*>[\s\S]*?<\/ul>/)?.[0];
    assert.ok(stats?.includes(snapshot === "a" ? ">2,034<" : ">103<"), "stale word count");
    const links = html.match(/<div\b[^>]*class="profile-links\b[^>]*>[\s\S]*?<\/div>/)?.[0];
    const expected = snapshot === "a" ? profileLinks.length : 1;
    assert.ok(links, "missing profile links");
    assert.equal(links.match(/<astro-island\b/g)?.length || 0, expected > 1 ? 1 : 0);
    assert.equal(links.match(/<a\b/g)?.length, expected);
    assert.equal(links.match(/<svg\b/g)?.length, expected);
    assert.ok(links.includes('data-icon="feishu"') && links.includes('href="https://www.feishu.cn/"'));
    assert.equal(links.includes('data-icon="fa6-brands:bilibili"'), expected > 1);
    for (const icon of ["material-symbols:link-rounded", "simple-icons:rust", "simple-icons:openjdk"]) {
      assert.equal(links.includes('data-icon="' + icon + '"'), expected > 1, icon + " in current profile");
    }
    assert.doesNotMatch(html, /QA Hidden page/, "draft titles must never reach either navigation menu");
    for (const [key, title] of [["about", "QA Author"], ["page-github", "QA Local Github"], ["page-notebook", "QA Notebook"], ["page-phone", "QA Phone"]]) {
      const item = html.match(new RegExp('<a\\b[^>]*data-nav-key="' + key + '"[^>]*>[\\s\\S]*?</a>'))?.[0];
      assert.equal(html.includes(title), snapshot === "a", title + " cannot leak into a different request");
      if (snapshot === "a") {
        assert.ok(item?.includes(title), title + " needs its published title in the desktop menu");
        assert.equal(item.match(/<svg\b/g)?.length, 1, title + " needs one local icon");
      }
    }
  }
  layoutFixture = undefined;
  console.log("Shared profile island, offline icons, per-request stats, categories, tags, calendar and glass mode verified");
  const workspaces = ["/admin/", "/admin/write/post/new/", "/admin/write/moment/42/", "/admin/ai/"];
  for (const [lang, back, dashboard, editor, workbench] of [
    ["zh_CN", "返回前台", "正在打开管理后台", "正在加载编辑器", "正在打开 AI 工作台"],
    ["zh_TW", "返回前台", "正在開啟管理後台", "正在載入編輯器", "正在開啟 AI 工作台"],
    ["en", "Back to Site", "Opening the dashboard", "Loading the editor", "Opening the AI workspace"],
    ["ja", "サイトに戻る", "管理画面を開いています", "エディターを準備しています", "AI ワークスペースを開いています"],
  ]) {
    for (const path of workspaces) {
      const retry = path + "?lang=" + lang;
      const response = await runtime.dispatchFetch("https://shirine.example" + retry + "&unrelated=omit-this");
      assert.equal(response.status, 200, retry);
      const pending = (await response.text()).match(/<section data-admin-pending\b[^>]*>[\s\S]*?<\/section>/)?.[0];
      assert.ok(pending?.includes(back) && pending.includes('href="/"'), retry + " missing return link");
      assert.ok(pending.includes('href="' + retry + '"'), retry + " retry must preserve workspace and language");
      const status = pending.match(/<span\b[^>]*role="status"[^>]*>([\s\S]*?)(?=<noscript>)/)?.[1];
      const expected = path === "/admin/" ? dashboard : path === "/admin/ai/" ? workbench : editor;
      assert.ok(status?.includes(expected), retry + " wrong opening message");
      assert.ok(pending.includes("<noscript>") && pending.includes("JavaScript"), retry + " missing no-script help");
      assert.doesNotMatch(pending, /<(?:form|input)\b|omit-this/, retry + " fallback must not collect credentials or echo queries");
    }
  }
  console.log("Admin loading states, retry links and no-script help verified on four routes in four languages");
  const media = await runtime.dispatchFetch("https://shirine.example/api/qa-stream", { headers: { Range: "bytes=0-3" } });
  assert.equal(media.status, 206);
  assert.equal(media.headers.get("content-range"), "bytes 0-3/8");
  assert.deepEqual([...new Uint8Array(await media.arrayBuffer())], [0, 255, 7, 12]);
  console.log("API range response verified");
  for (const [method, path] of [["GET", "reading/account/ledger"], ["POST", "albums/17/unlock?by=id&cost=3"]]) {
    const response = await runtime.dispatchFetch("https://shirine.example/api/" + path, {
      method, headers: {
        Cookie: "viewer=42", "X-Shirine-Reader": "17", "Sec-Fetch-Site": "same-origin",
        ...(method === "POST" ? { Origin: "https://shirine.example" } : {}),
      },
    });
    assert.equal(response.status, 409, method + " " + path);
    assert.match(response.headers.get("cache-control"), /no-store/);
    assert.deepEqual(await response.json(), { success: false, code: "ACCESS_CHANGED" });
  }
  console.log("Pages forwards reader and session headers on reads and purchases and preserves private conflicts");
  const routes = JSON.parse(readFileSync(join(dist, "_routes.json"), "utf8"));
  const bypass = path => routes.exclude.some(rule => rule.endsWith("*") ? path.startsWith(rule.slice(0,-1)) : path===rule);
  assert.equal(bypass("/assets/music/cover/cl.webp"), true);
  assert.equal(bypass("/assets/images/demo-avatar.webp"), true);
  for (const [path, bytes] of audioFixtures) {
    assert(!bypass(path), "Preset must reach the worker: " + path);
    const url="https://shirine.example"+path+"?v=test";
    const before=assetReads.length;
    const head=await runtime.dispatchFetch(url,{method:"HEAD"});
    assert.equal(head.status,200);
    assert.equal(head.headers.get("content-length"),String(bytes.length));
    assert.equal(head.headers.get("accept-ranges"),"bytes");
    const missing=await runtime.dispatchFetch(url,{headers:{Range:"bytes="+bytes.length+"-"}});
    assert.equal(missing.status,416);
    assert.equal(missing.headers.get("content-range"),"bytes */"+bytes.length);
    assert.equal(assetReads.length,before);
    for (const [part,a,b] of [["0-",0,bytes.length-1],["0-1",0,1],["-1024",bytes.length-1024,bytes.length-1],
      ["23017-68000",23017,Math.min(68000,bytes.length-1)],["1024-",1024,bytes.length-1]]) {
      const res=await runtime.dispatchFetch(url,{headers:{Range:"bytes="+part,Cookie:"visit=local"}});
      assert.equal(res.status,206);
      assert.equal(res.headers.get("content-range"),"bytes "+a+"-"+b+"/"+bytes.length);
      assert.equal(res.headers.get("content-length"),String(b-a+1));
      assert.equal(res.headers.get("etag"),head.headers.get("etag"));
      assert.deepEqual(assetReads.at(-1),{search:"",cookie:false,range:"bytes="+a+"-"+b});
      assert(Buffer.from(await res.arrayBuffer()).equals(bytes.subarray(a,b+1)));
    }
  }
  console.log("Pages MP3 and WAV seek ranges verified against full-file asset responses");
  exportMode=true;
  for (const route of ["rss.xml","atom.xml","llms-full.txt"]) {
    calls.clear();
    const url="https://shirine.example/"+route;
    const pages=await runtime.dispatchFetch(url,{headers:{Cookie:"qa=staff"}});
    assert.equal(pages.status,200,route);
    const content=await pages.text();
    assert.ok(content.includes("Before export") && content.includes("After export"),route+" missing public text");
    assert.doesNotMatch(content,/hidden-marker|never-print-this|draft-marker|Final article/);
    assert.ok(content.includes(url+"?offset=2"),route+" missing continuation URL");
    assert.equal(pages.headers.get("Link"),"<"+url+'?offset=2>; rel="next"');
    const last=await runtime.dispatchFetch(url+"?offset=2");
    assert.equal(last.status,200,route);
    assert.equal(last.headers.get("Link"),null);
    assert.match(await last.text(),/Final article/);
    assert.deepEqual([...calls.keys()].sort(),["/api/config/site","/api/posts"],route);
    for (const [key, count] of calls) assert.equal(count,2,"one "+key+" per export page");
  }
  assert.deepEqual(leakedHeaders, [], "Public layout data must not receive the visitor's credentials");
  console.log("RSS, Atom and full text continuation and private fragments verified");
} finally {
  await runtime.dispose();
}

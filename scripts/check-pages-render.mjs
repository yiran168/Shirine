import { strict as assert } from "node:assert";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

// Reuse the exact workerd and Miniflare shipped with the pinned Wrangler.
// A 200 can still contain "[object Object]" when SSR selects a Node stream.
const require = createRequire(import.meta.url);
const { unstable_readConfig } = require("wrangler");
const { Miniflare, Response } = createRequire(require.resolve("wrangler"))("miniflare");
const client = join(import.meta.dirname, "..", "client");
const dist = join(client, "dist");
const config = unstable_readConfig({ config: join(client, "wrangler.toml") });
const worker = readFileSync(join(dist, "_worker.js", "index.js"), "utf8");
const archives = readdirSync(join(dist, "pio", "packed")).filter(name => /^noir\.[a-f0-9]{64}\.bin$/.test(name));
assert.equal(archives.length, 1, "Expected one version of the built-in mascot package");
const packed = "/pio/packed/" + archives[0];
const blocked = { type: "fetcher", handler: () => new Response(null, { status: 404 }) };
let enabled = true;

function api(request) {
  const path = new URL(request.url).pathname;
  if (request.method !== "GET") return new Response(null, { status: 405 });
  if (path === "/api/config/system") {
    return Response.json({ success: true, data: { live2dGuestEnabled: enabled, live2dAdminEnabled: enabled } });
  }
  if (path === "/api/auth/me") return Response.json({ success: false }, { status: 401 });
  if (/^\/api\/posts\/slug\/qa-(enabled|disabled|locked)$/.test(path)) {
    const slug = path.split("/").pop();
    const locked = slug === "qa-locked";
    return Response.json({ success: true, data: {
      id: 1, slug, title: "Shirine", published: true, createdAt: "2026-11-12T00:00:00Z",
      content: locked ? "" : 'Preview\n\n::github{repo="yiran168/Shirine"}',
      isUnlocked: !locked, permissionType: locked ? "password" : "public",
      commentEnabled: slug !== "qa-disabled",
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
      env: { ASSETS: blocked, SHIRINE_SERVER: { type: "fetcher", handler: api } },
    },
    dev: { outboundService: blocked },
  }],
});

try {
  await runtime.ready;
  for (const visible of [true, false]) {
    enabled = visible;
    const routes = visible ? ["/", "/moments/", "/albums/", "/archive/", "/about/", "/admin/",
      "/posts/qa-enabled/", "/posts/qa-disabled/", "/posts/qa-locked/"] : ["/", "/admin/"];
    for (const route of routes) {
      const mode = route === "/admin/" ? "admin" : "guest";
      const response = await runtime.dispatchFetch("https://shirine.example" + route);
      assert.equal(response.status, 200, route);
      assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/, route);
      const html = await response.text();
      assert.ok(/^<!doctype html>[\s\S]*<body\b[\s\S]*<\/body>\s*<\/html>\s*$/i.test(html), route + " incomplete HTML");
      assert.ok(html.includes("data-asset-recovery"), route + " lacks the asset recovery script");
      if (mode === "guest") {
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
        assert.ok(html.includes("AdminDashboard.") && /<body\b[^>]*\bdata-no-swup\b/.test(html), route);
      }
      const marker = 'data-mascot-mode="' + mode + '"';
      assert.equal(html.includes(marker), visible, route + " unexpected bootstrap state");
      assert.equal(html.includes("data-mascot-src="), visible, route + " unexpected frame state");
      assert.equal(html.includes("noir-preview.webp"), visible, route + " wrong guest or admin preview");
      assert.ok(!html.includes("/pio/l2d-widget.min.js"), route + " must load the renderer in the frame only");
      if (visible) {
        const stylesheet = html.indexOf('rel="stylesheet"');
        assert.ok(stylesheet >= 0 && stylesheet < html.indexOf(marker), route + " loads mascot before styles");
        assert.ok(html.includes("live2d-host.html#" + packed), route + " mismatched model URL");
        assert.ok(html.includes('data-packed="' + packed + '"'), route + " mismatched preload");
      }
      console.log(route, "HTML verified,", html.length, "characters, mascot", visible ? "enabled" : "disabled");
    }
  }
} finally {
  await runtime.dispose();
}

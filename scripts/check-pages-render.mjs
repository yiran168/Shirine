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
    for (const [route, mode] of [["/", "guest"], ["/admin/", "admin"]]) {
      const response = await runtime.dispatchFetch("https://shirine.example" + route);
      assert.equal(response.status, 200, route);
      assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/, route);
      const html = await response.text();
      assert.ok(/^<!doctype html>[\s\S]*<body\b[\s\S]*<\/body>\s*<\/html>\s*$/i.test(html), route + " incomplete HTML");
      assert.ok(html.includes("data-asset-recovery"), route + " lacks the asset recovery script");
      assert.ok(html.includes(mode === "guest" ? "<main" : "AdminDashboard."), route);
      const marker = 'data-mascot-mode="' + mode + '"';
      assert.equal(html.includes(marker), visible, route + " unexpected bootstrap state");
      assert.equal(html.includes("data-mascot-src="), visible, route + " unexpected frame state");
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

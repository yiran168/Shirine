import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

// Read the actual production domain from Wrangler's deployment URL. A Pages
// project name can differ from its assigned subdomain. No arbitrary hosts,
// custom domains, redirects, request credentials or URLs from page content.
export function productionOrigin(output, project) {
  if (!/^[a-z0-9][a-z0-9-]{0,57}$/.test(project)) return;
  const match = output.match(/https:\/\/[a-f0-9]{8,40}\.([a-z0-9-]{1,63})\.pages\.dev\/?(?=\s|$)/);
  const host = match?.[1];
  if (host && (host === project || (host.startsWith(project + "-") &&
    /^[a-z0-9]{3,8}$/.test(host.slice(project.length + 1))))) return "https://" + host + ".pages.dev";
}

// Resolve this list from the clean build, before adding any older bundles.
export function entryProbes(directory) {
  const names = readdirSync(directory);
  const bundles = [];
  // The build keeps the original Vite output for any lazy references.
  // Probe the public shell that's actually linked in the HTML.
  for (const name of names.filter(file => /^index\.[a-f0-9]{16}\.css$/.test(file))) {
    bundles.push({ name, bytes: readFileSync(join(directory, name)) });
  }
  for (const base of ["UserNavMenu", "reading", "Live2DControl", "AccountDialogs", "AuthModal",
    "AdminEntry", "AdminDashboard", "Series", "WritingEditor", "admin-shell"]) {
    for (const name of names) {
      if (!name.startsWith(base + ".") || !/^[\w-]+\.[\w-]{5,32}\.(js|css)$/.test(name)) continue;
      bundles.push({ name, bytes: readFileSync(join(directory, name)) });
    }
  }
  return bundles;
}

async function probe(origin, { name, bytes }, request) {
  try {
    const response = await request(origin + "/_astro/" + name, {
      credentials: "omit", redirect: "manual", signal: AbortSignal.timeout(7000),
    });
    const type = response.headers.get("content-type")?.split(";")[0].toLowerCase();
    const expected = name.endsWith(".css") ? type === "text/css" : /^(text|application)\/(java|ecma)script$/.test(type);
    if (response.status !== 200 || !expected) {
      await response.body?.cancel();
      return false;
    }
    return bytes.equals(new Uint8Array(await response.arrayBuffer()));
  } catch {
    return false;
  }
}

// A transient miss at a single edge must not rerun migrations, republish a
// working site or prevent the independent private R2 check.
export async function checkEntryProbes(origin, bundles, request = fetch,
  pause = ms => new Promise(resolve => setTimeout(resolve, ms))) {
  let pending = bundles;
  let attempts = 0;
  for (const delay of [0, 1500, 3500, 7000, 14000]) {
    if (!pending.length) break;
    if (delay) await pause(delay);
    attempts++;
    const ready = await Promise.all(pending.map(bundle => probe(origin, bundle, request)));
    pending = pending.filter((_, index) => !ready[index]);
  }
  return { checked: bundles.length, attempts, missing: pending.map(bundle => bundle.name) };
}

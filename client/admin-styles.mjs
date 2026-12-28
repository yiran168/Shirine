import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { transform } from "lightningcss";

// Defer only assets owned by a lazy admin chunk and explicitly requested by
// Vite on import. Preserve shared dependencies of every initially mounted island.
export function deferredAdminStyles({ login, initial, imports, lazy, css, read }) {
  const eager = new Set([login, ...initial]);
  const protectedStyles = new Set();
  for (const file of eager) {
    for (const child of imports.get(file) ?? []) eager.add(child);
    for (const sheet of css.get(file) ?? []) protectedStyles.add(sheet);
  }
  const workspace = new Set([login]);
  const offered = new Set();
  const scheduled = new Set();
  for (const file of workspace) {
    if (!imports.has(file)) continue;
    for (const child of imports.get(file)) workspace.add(child);
    const panels = lazy.get(file) ?? [];
    for (const child of panels) workspace.add(child);
    if (!eager.has(file)) {
      for (const sheet of css.get(file) ?? []) {
        if (!protectedStyles.has(sheet)) offered.add(sheet);
      }
    }
    if (panels.length) {
      for (const path of read(file).match(/_astro\/[\w.-]+\.css/g) ?? []) scheduled.add(path);
    }
  }
  return new Set([...offered].filter(sheet => scheduled.has(sheet)));
}

// The Pages adapter produces one server module, so the SSR stylesheet also
// includes every public page. Keep the server module and public cascade intact.
// Follow both graphs: client:only components aren't imported by the SSR entry,
// and an editor may still need a shared style after the first admin render.
export function adminStyles() {
  const styles = new Map();
  const imports = new Map();
  let shared;
  const plugin = {
    name: "shirine-admin-styles",
    apply: "build",
    transform: {
      filter: { id: /\.css$/ },
      handler(css, id) {
        if (this.environment.name === "ssr") styles.set(id, css);
      },
    },
    generateBundle(_, bundle) {
      if (!["ssr", "client"].includes(this.environment.name)) return;
      for (const id of this.getModuleIds()) {
        const info = this.getModuleInfo(id);
        if (!info) continue;
        const edges = imports.get(id) ?? new Set();
        for (const dep of [...info.importedIds, ...info.dynamicallyImportedIds]) edges.add(dep);
        imports.set(id, edges);
      }
      if (this.environment.name !== "ssr") return;
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== "chunk") continue;
        const ids = Object.keys(chunk.modules).filter(id => styles.has(id));
        if (!ids.some(id => id.endsWith("/src/styles/main.css"))) continue;
        const files = [...(chunk.viteMetadata?.importedCss ?? [])];
        if (files.length === 1) shared = { file: files[0], ids };
      }
    },
  };

  function install(manifest, dir) {
    const admin = manifest.routes.find(page => page.routeData.route === "/admin");
    const sheet = admin?.styles?.find(style => style.type === "external" && style.src === shared?.file);
    if (!sheet || !shared) return;
    const original = readFileSync(join(dir, shared.file), "utf8").trim();
    const css = adminStyleSubset(shared.ids, styles, imports, original);
    if (!css) return;
    const hash = createHash("sha256").update(css).digest("hex").slice(0, 16);
    const src = "_astro/admin-shell." + hash + ".css";
    writeFileSync(join(dir, src), css);
    admin.styles = admin.styles.map(style => style === sheet ? { ...style, src } : style);
    if (Array.isArray(manifest.assets)) manifest.assets.push("/" + src);
  }

  return { plugin, install };
}

export function adminStyleSubset(ids, styles, imports, original) {
  const used = new Set([...imports.keys()].filter(id =>
    /\/src\/(?:pages\/admin\/index\.astro|components\/admin\/AdminEntry\.svelte)$/.test(id)));
  if (used.size !== 2) return;
  for (const id of used) for (const dep of imports.get(id) ?? []) used.add(dep);
  const keep = ids.filter(id => used.has(id));
  if (keep.length === ids.length || !keep.some(id => id.endsWith("/src/styles/main.css"))) return;

  // Match the bundle's actual order. If the adapter ever rewrites URLs or
  // changes CSS processing, keep the complete sheet and let CI flag the drift.
  const compile = group => transform({
    filename: "admin.css", code: Buffer.from(group.map(id => styles.get(id)).join("")), minify: true,
  }).code;
  if (compile(ids).toString() !== original) return;
  return compile(keep);
}

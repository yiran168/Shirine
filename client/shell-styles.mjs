import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { transform } from "lightningcss";

const readerSheet = /^_astro\/index\.[\w-]+\.css$/;
const componentSheet = /^_astro\/(?:fancybox-module|IconButton|ProgressIndicator)\.[\w-]+\.css$/;

// The client and SSR graphs can list the same component before OR after
// index.css. Keep the files themselves available to lazy imports.
function plainLink(style) {
  return style.type === "external" && Object.keys(style).every(k => k === "type" || k === "src");
}

// Only count whole top-level rules. A textual hit inside @media, a comment
// or a more specific selector cannot replace a standalone component sheet.
function coverage(css) {
  const offsets = new Set([css.length]);
  let position = 0;
  const lines = css.split("\n").map(line => {
    const start = position;
    position += line.length + 1;
    return start;
  });
  transform({ code: Buffer.from(css), visitor: {
    StyleSheet(sheet) {
      for (const rule of sheet.rules) {
        const loc = rule.value?.loc;
        if (loc) offsets.add(lines[loc.line] + loc.column - 1);
      }
    },
  } });
  return rules => {
    if (!rules || /@(?:layer|import|namespace|charset)\b/i.test(rules)) return false;
    const start = css.indexOf(rules);
    return offsets.has(start) && offsets.has(start + rules.length);
  };
}

export function readerStyleFilter(read) {
  const cache = new Map();
  return styles => {
    const base = styles.find(s => plainLink(s) && readerSheet.test(s.src));
    if (!base) return styles;
    return styles.filter(style => {
      if (!plainLink(style) || !componentSheet.test(style.src)) return true;
      if (!cache.has(base.src)) cache.set(base.src, coverage(read(base.src).trim()));
      return !cache.get(base.src)(read(style.src).trim());
    });
  };
}

// Only move build-time CSS from the manifest. Relative URLs would resolve
// against a different document in an external file. Other descriptors, e.g.
// media-restricted styles or injected request data, must stay as supplied.
function movable(style) {
  if (style.type !== "inline" || typeof style.content !== "string" ||
      Object.keys(style).some(key => key !== "type" && key !== "content")) return false;
  const css = style.content;
  return css.trimEnd().endsWith("}") &&
    !/@(?:import|charset|namespace|layer)\b|__VITE_|\\|\/\*|(?:image-set|src)\s*\(|url\s*\((?!\s*["']?data:)/i.test(css);
}

// An inline block may contain several components. Use the common prefix
// of *whole blocks* after the shared sheet. Never move a rule past another
// rule, conditional sheet or link. Stop at the first unknown descriptor.
export function stylePrefix(styles, src, budget = Infinity) {
  const i = styles.findIndex(s => plainLink(s) && s.src === src);
  if (i < 0) return [];
  const shared = [];
  let size = 0;
  for (const style of styles.slice(i + 1)) {
    if (!movable(style)) break;
    size += Buffer.byteLength(style.content) + 1;
    if (size > budget) break;
    shared.push(style.content);
  }
  return shared;
}

// Astro joins adjacent components in different blocks for Markdown routes.
// Only the scoped UI can cross the separate code, diagram and dialog rules.
// Treat a new global selector, overlapping scope or at-rule as a barrier.
function scopes(css, markdown) {
  const ids = new Set();
  let safe = true;
  transform({ code: Buffer.from(css), visitor: {
    Rule(rule) {
      if (!["style", "media", "container"].includes(rule.type) &&
          !(markdown && rule.type === "keyframes")) safe = false;
    },
    Selector(parts) {
      const local = parts.filter(p => p.type === "class" && p.name.startsWith("svelte-"));
      if (!local.length && !(markdown && parts.some(p =>
        p.type === "class" && /^(?:shirine-code(?:__|$)|mermaid-viewer__)/.test(p.name)))) safe = false;
      for (const part of local) ids.add(part.name);
    },
  } });
  return safe ? ids : undefined;
}

export function remainingStyles(after, extra) {
  if (extra.every((css, i) => after[i]?.content === css && movable(after[i]))) {
    return after.slice(extra.length);
  }
  if (!after.every(movable)) return;
  const all = after.map(style => style.content).join("");
  const shared = extra.join("");
  if (all === shared) return [];
  if (!all.endsWith("\n" + shared)) return;
  const prefix = all.slice(0, -shared.length);
  const ui = scopes(shared, false);
  const page = scopes(prefix, true);
  if (!ui || !page || [...ui].some(id => page.has(id))) return;
  return [{ type: "inline", content: prefix }];
}

export function emitShell(manifest, dir, name, original, anchor, src, limit) {
  const extra = stylePrefix(anchor.styles, src, limit - Buffer.byteLength(original));
  if (!extra.length && name === "index") return;
  // Prepare the whole graph before committing any changes. If a new route
  // cannot reuse the shell, keep the original CSS order and URLs everywhere.
  const changes = [];
  for (const page of name === "index" ? manifest.routes : [anchor]) {
    const i = page.styles?.findIndex(s => s.type === "external" && s.src === src);
    if (i == null || i < 0) continue;
    if (!plainLink(page.styles[i])) return;
    const rest = remainingStyles(page.styles.slice(i + 1), extra);
    if (!rest) return;
    changes.push({ page, i, rest });
  }
  const css = [original, ...extra].join("\n");
  const hash = createHash("sha256").update(css).digest("hex").slice(0, 16);
  const output = "_astro/" + name + "." + hash + ".css";
  writeFileSync(join(dir, output), css);
  for (const { page, i, rest } of changes) {
    page.styles = [...page.styles.slice(0, i), { ...page.styles[i], src: output }, ...rest];
  }
  if (Array.isArray(manifest.assets)) manifest.assets.push("/" + output);
  return output;
}

// A single URL allows Swup to reuse the sheet on every partial visit.
export function installReaderStyles(manifest, dir) {
  const home = manifest.routes.find(page => page.routeData.route === "/");
  const src = home?.styles?.find(s => s.type === "external" && readerSheet.test(s.src))?.src;
  if (!src) return;
  const original = readFileSync(join(dir, src), "utf8");
  const output = emitShell(manifest, dir, "index", original, home, src, 540 * 1024);
  if (output) return { src, output };
}

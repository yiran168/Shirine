import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const ts = createRequire(new URL("../client/package.json", import.meta.url))("typescript");

// Count the static import closure, including re-exports and shared chunks
// once. A filename or preload-table reference alone does not load a module.
export function moduleGraph(read) {
  const modules = new Map();
  function parse(name) {
    if (modules.has(name)) return modules.get(name);
    const source = read(name);
    const imports = [];
    const dynamic = [];
    const tree = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
    function collect(node) {
      let target;
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) target = node.moduleSpecifier;
      const lazy = ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword;
      if (lazy) target = node.arguments[0];
      if (target && ts.isStringLiteralLike(target) && /^\.\/[\w.-]+\.js$/.test(target.text)) {
        (lazy ? dynamic : imports).push(target.text.slice(2));
      }
      ts.forEachChild(node, collect);
    }
    collect(tree);
    const entry = { size: Buffer.byteLength(source), imports, dynamic };
    modules.set(name, entry);
    return entry;
  }
  return entries => {
    let bytes = 0;
    const loaded = new Set(entries);
    const deferred = new Set();
    for (const name of loaded) {
      const { size, imports, dynamic } = parse(name);
      bytes += size;
      for (const dep of imports) loaded.add(dep);
      for (const dep of dynamic) deferred.add(dep);
    }
    for (const name of loaded) deferred.delete(name);
    return { bytes, loaded: [...loaded], deferred: [...deferred] };
  };
}

// Discover what the page needs without the hints. Counting <link> elements as
// entry points would let preloading a lazy panel accidentally justify itself.
export function documentModules(graph, html) {
  const entries = [...html.matchAll(/\b(?:component-url|renderer-url|src)="\/_astro\/([\w.-]+\.js)"/g)].map(match => match[1]);
  const result = graph(entries);
  for (const [, file] of html.matchAll(/<link\b[^>]*\bhref="\/_astro\/([\w.-]+\.js)"/g)) {
    assert.ok(result.loaded.includes(file), "Preload outside the initial module graph: " + file);
  }
  return result;
}

// A request count catches tiny split helpers that easily fit a byte budget
// but can add several round trips to hydration on a cold mobile connection.
export function checkHomeBundles(dir, html) {
  const graph = moduleGraph(name => readFileSync(join(dir, name), "utf8"));
  const { loaded, bytes } = documentModules(graph, html);
  for (const name of ["UserNavMenu", "Live2DControl", "TopAppBar"]) {
    assert.ok(loaded.some(file => file.startsWith(name + ".")), "Missing home script " + name);
  }
  for (const name of loaded) {
    assert.doesNotMatch(name, /^(?:AdminEntry|AdminDashboard|Workbench|WritingList|PostStudio|MomentComposer|WritingEditor|AuthModal|OAuthButtons|TurnstileGate|MediaLibrary|NavigationSettings|content-icons|workspace-icons|admin-(?:zh_CN|zh_TW|en|ja))\./);
  }
  console.log("Home static module count and bytes", loaded.length, bytes);
  assert.ok(loaded.length <= 45, "The homepage needs more than 45 initial modules");
  assert.ok(bytes < 600 * 1024, "Initial homepage scripts exceeded 600 KiB");
}

export function checkAdminStyles(dir, html, inspect) {
  const styles = [...html.matchAll(/<link\b[^>]*\bhref="\/_astro\/([\w.-]+\.css)"/g)].map(m => m[1]);
  assert.equal(styles.length, 1, "Keep the initial admin stylesheet separate from deferred panels");
  assert.match(styles[0], /^admin-shell\.[a-f0-9]{16}\.css$/, "The admin style split fell back to the public bundle");
  if (!inspect) return;
  const css = readFileSync(join(dir, styles[0]), "utf8");
  for (const marker of ["--m3e-font-sans:", "--on-surface:", ".m3-state-layer", ".mascot-body", ".m3-dialog",
    ".turnstile-gate", "[data-admin-welcome]", ".admin-record-table", "--lens-reflection:", "var(--lens-map,"]) {
    assert.ok(css.includes(marker), "Missing admin or shared style " + marker);
  }
  assert.doesNotMatch(css, /\.album-detail__hero|\.fancybox__container|\.top-app-bar__submenu-item|__VITE_/);
  const bytes = Buffer.byteLength(css);
  assert.ok(bytes < 260 * 1024, "Admin shell CSS exceeded 260 KiB");
  console.log("Admin shell stylesheet bytes", bytes);
}

export function checkAdminBundles(dir, hints) {
  const graph = moduleGraph(name => readFileSync(join(dir, name), "utf8"));
  const login = graph(hints.map(path => path.slice("/_astro/".length)));
  assert.ok(!login.loaded.some(name => name.startsWith("toolbar.")), "Reader toolbar leaked into sign-in");
  const dashboard = login.deferred.find(name => name.startsWith("AdminDashboard."));
  const workbench = login.deferred.find(name => name.startsWith("Workbench."));
  assert.ok(dashboard && workbench, "Keep the dashboard and workbench off the sign-in path");
  const locales = ["zh_CN", "zh_TW", "en", "ja"].map(lang => {
    const chunk = login.deferred.find(name => name.startsWith("admin-" + lang + "."));
    assert.ok(chunk, "Missing on-demand dashboard language " + lang);
    return chunk;
  });
  const ai = graph([...login.loaded, workbench]);
  const overviews = locales.map(file => graph([...login.loaded, dashboard, file]));
  for (const entry of [login, ai, ...overviews]) {
    const loaded = new Set(entry.loaded);
    assert.ok(!entry.loaded.some(name => name.startsWith("palette-controls.")), "Reader palette leaked into the admin entry");
    const expected = overviews.includes(entry) ? 1 : 0;
    assert.equal(locales.filter(file => loaded.has(file)).length, expected, "Unexpected admin dictionary");
    assert.equal(loaded.has(dashboard), expected === 1, "Dashboard leaked into another workspace");
    assert.equal(loaded.has(workbench), entry === ai, "AI workspace must only load after selection");
    for (const name of loaded) {
      assert.doesNotMatch(name, /^(?:AlbumWorkspace|PageWorkspace|MemberWorkspace|FriendWorkspace|WritingList|TaxonomyManager|SystemSettings|MediaLibrary|DiscussionModeration|PostStudio|MomentComposer|WritingEditor|MarkdownImport|WritingGuide|NavigationSettings|content-icons|workspace-icons|reader)\./);
    }
  }
  for (const overview of overviews) {
    const deferred = ["WritingList", "PostStudio", "MomentComposer", "PageWorkspace"];
    const surfaces = deferred.map(name => {
      const entry = overview.deferred.find(file => file.startsWith(name + "."));
      assert.ok(entry, name + " must be loaded on demand");
      return entry;
    });
    for (const entry of surfaces) {
      const surface = graph([entry]);
      assert.deepEqual(surfaces.filter(file => surface.loaded.includes(file)), [entry],
        entry + " must not download a different writing surface");
    }
  }
  const overviewBytes = Math.max(...overviews.map(entry => entry.bytes));
  assert.ok(login.bytes < 200 * 1024, "Admin sign-in scripts exceeded 200 KiB");
  assert.ok(ai.bytes < 275 * 1024, "AI entry scripts exceeded 275 KiB");
  assert.ok(overviewBytes < 390 * 1024, "Admin overview scripts exceeded 390 KiB");
  console.log("Admin module bytes (login, AI, largest overview)", login.bytes, ai.bytes, overviewBytes);
}

import { posix as path } from "node:path";

function targetOf(file, source) {
  const specifier = source.split(/[?#]/, 1)[0].replaceAll("\\", "/");
  if (specifier.startsWith(".")) return path.join(path.dirname(file), specifier);
  if (file.startsWith("client/src/")) {
    if (specifier.startsWith("@/")) return path.join("client/src", specifier.slice(2));
    if (/^@(components|services|layouts|utils|i18n|constants|assets)\//.test(specifier))
      return path.join("client/src", specifier.slice(1));
    if (specifier.startsWith("/src/") || specifier.startsWith("src/"))
      return path.join("client", specifier);
  }
  return specifier;
}

function serverOnly(target) {
  return /^(?:client\/src\/services\/(?:ssr-api|reader-api|post-reader)(?:\.|$)|node:async_hooks$|cloudflare:|astro:content$)/.test(target);
}

export function boundaryIssue(file, source, browser = false) {
  const to = targetOf(file, source);
  if (file.startsWith("shared/") && /^(client\/|server\/|node:|cloudflare:)/.test(to))
    return "Shared code must be independent of both runtimes";
  if (file.startsWith("client/src/") && to.startsWith("server/"))
    return "Move the API contract to shared/";
  if (file.startsWith("server/src/") && to.startsWith("client/"))
    return "Worker code must not import the frontend";
  if (/^server\/src\/(core|db)\//.test(file) && /^server\/src\/routes(?:[/.]|$)/.test(to))
    return "Route handlers must depend on core services, never the reverse";
  if (browser && serverOnly(to))
    return "A browser component cannot access request-scoped server bindings";
}

const suffixes = [".ts", ".tsx", ".mts", ".js", ".jsx", ".mjs", ".cjs", ".svelte", ".astro"];
function resolveModule(graph, target) {
  if (graph.has(target)) return target;
  // TypeScript resolves an explicit .js specifier back to its .ts source.
  const stem = target.replace(/\.(?:m?js|jsx)$/, "");
  for (const base of [stem, stem + "/index"]) {
    for (const suffix of suffixes) if (graph.has(base + suffix)) return base + suffix;
  }
}

/** Follow runtime imports only, starting in Svelte and the browser scripts
 * of Astro pages. Breadth-first traversal keeps the shortest failure trace
 * and visits shared modules once even when they are in a cycle. */
export function browserDependencies(graph) {
  const parents = new Map();
  const pending = [];
  const failures = new Map();
  function follow(file, edge) {
    if (edge.typeOnly || /[?&](?:raw|url)(?:[=&]|$)/.test(edge.source)) return;
    const target = targetOf(file, edge.source);
    if (serverOnly(target)) {
      if (!failures.has(file)) failures.set(file, target);
      return;
    }
    if (!/^(?:client\/src|shared)\//.test(target)) return;
    const next = resolveModule(graph, target);
    if (next && !next.endsWith(".astro") && !parents.has(next)) {
      parents.set(next, file);
      pending.push(next);
    }
  }
  for (const [file, edges] of graph) {
    if (edges.some(edge => edge.browser)) {
      parents.set(file, null);
      pending.push(file);
    }
  }
  const roots = parents.size;
  for (const file of pending) {
    for (const edge of graph.get(file)) {
      if (!file.endsWith(".astro") || edge.browser) follow(file, edge);
    }
  }
  const traces = [];
  for (const [file, target] of failures) {
    const trace = [target];
    for (let node = file; node; node = parents.get(node)) trace.push(node);
    traces.push(trace.reverse());
  }
  return { roots, modules: parents.size, traces };
}

// The existing source audit already parses each language. Use its syntax
// trees so comments, literal Markdown snippets and string contents are ignored.
export function typescriptImports(ts, node, visit) {
  function walk(n) {
    let source;
    let typeOnly = false;
    if (ts.isImportDeclaration(n)) {
      source = n.moduleSpecifier;
      const clause = n.importClause;
      const items = clause?.namedBindings?.elements;
      typeOnly = !!clause?.isTypeOnly || !!(!clause?.name && items?.length && items.every(item => item.isTypeOnly));
    } else if (ts.isExportDeclaration(n)) {
      source = n.moduleSpecifier;
      const items = n.exportClause?.elements;
      typeOnly = n.isTypeOnly || !!(items?.length && items.every(item => item.isTypeOnly));
    } else if (ts.isImportTypeNode(n)) {
      source = n.argument.literal;
      typeOnly = true;
    } else if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword) source = n.arguments[0];
    if (source && ts.isStringLiteralLike(source)) visit(source.text, false, typeOnly);
    ts.forEachChild(n, walk);
  }
  walk(node);
}

export function componentImports(tree, visit, browser = false) {
  if (!tree || typeof tree !== "object") return;
  const client = browser || tree.type === "AstroScript";
  if (["ImportDeclaration", "ExportNamedDeclaration", "ExportAllDeclaration", "ImportExpression"].includes(tree.type)
      && typeof tree.source?.value === "string") {
    const typeOnly = tree.importKind === "type" || tree.exportKind === "type" ||
      !!(tree.specifiers?.length && tree.specifiers.every(s => s.importKind === "type" || s.exportKind === "type"));
    visit(tree.source.value, client, typeOnly);
  }
  for (const child of Object.values(tree)) componentImports(child, visit, client);
}

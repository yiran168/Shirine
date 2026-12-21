import { posix as path } from "node:path";

function targetOf(file, source) {
  const specifier = source.split(/[?#]/, 1)[0];
  if (specifier.startsWith(".")) return path.normalize(path.join(path.dirname(file), specifier));
  if (file.startsWith("client/src/")) {
    if (specifier.startsWith("@/")) return "client/src/" + specifier.slice(2);
    if (/^@(components|services|layouts|utils|i18n|constants|assets)\//.test(specifier))
      return "client/src/" + specifier.slice(1);
  }
  return specifier;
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
  if (browser && /^(client\/src\/services\/ssr-api(?:\.|$)|node:async_hooks|cloudflare:)/.test(to))
    return "A browser component cannot access request-scoped server bindings";
}

// The existing source audit already parses each language. Use its syntax
// trees so comments, literal Markdown snippets and string contents are ignored.
export function typescriptImports(ts, node, visit) {
  function walk(n) {
    let source;
    if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) source = n.moduleSpecifier;
    else if (ts.isImportTypeNode(n)) source = n.argument.literal;
    else if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword) source = n.arguments[0];
    if (source && ts.isStringLiteralLike(source)) visit(source.text);
    ts.forEachChild(n, walk);
  }
  walk(node);
}

export function componentImports(tree, visit, browser = false) {
  if (!tree || typeof tree !== "object") return;
  const client = browser || tree.type === "AstroScript";
  if (["ImportDeclaration", "ExportNamedDeclaration", "ExportAllDeclaration", "ImportExpression"].includes(tree.type)
      && typeof tree.source?.value === "string") visit(tree.source.value, client);
  for (const child of Object.values(tree)) componentImports(child, visit, client);
}

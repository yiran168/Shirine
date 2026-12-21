import { expect, test } from "bun:test";
import { boundaryIssue, componentImports, typescriptImports } from "../../scripts/architecture.mjs";
import { createRequire } from "node:module";

const ts = createRequire(import.meta.resolve("../../client/package.json"))("typescript");

test("shared contracts cannot import an application, and services cannot depend on HTTP handlers", () => {
  for (const [from, to] of [
    ["shared/dto.ts", "../client/src/types"],
    ["shared/site-sections.ts", "../server/src/index"],
    ["server/src/core/config/store.ts", "../../routes/config"],
    ["server/src/db/seed.ts", "../routes/config.ts"],
    ["server/src/routes/posts.ts", "../../../client/src/types/dto"],
    ["client/src/services/api.ts", "../../../server/src/types/dto"],
  ]) expect(boundaryIssue(from, to)).toBeTruthy();
  expect(boundaryIssue("client/src/types/dto.ts", "../../../shared/dto")).toBeUndefined();
  expect(boundaryIssue("server/src/routes/config/site.ts", "../../core/config/read-site")).toBeUndefined();
});

test("component imports keep request context on the server, including re-exports and dynamic imports", () => {
  const page = "client/src/pages/about.astro";
  const source = { value: "@services/ssr-api" };
  const declaration = { type: "ImportDeclaration", source };
  const tree = { frontmatter: declaration, body: [{ type: "AstroScript", program: { body: [
    { type: "ExportNamedDeclaration", source }, { type: "ImportExpression", source },
  ] } }] };
  const denied: boolean[] = [];
  componentImports(tree, (s: string, browser: boolean) => denied.push(!!boundaryIssue(page, s, browser)));
  expect(denied).toEqual([false, true, true]);
  expect(boundaryIssue("client/src/components/Page.svelte", "@/services/ssr-api.ts", true)).toBeTruthy();
  expect(boundaryIssue("client/src/components/Page.svelte", "@services/api", true)).toBeUndefined();
  const imports: string[] = [];
  const ast = ts.createSourceFile("entry.ts", `
    import { a } from "./one";
    export * from "./two";
    let hint: import("./three").Type;
    const fn = () => import("./four");
    // import("./comment")
    const example = 'import("./text")';
  `, ts.ScriptTarget.Latest);
  typescriptImports(ts, ast, (s: string) => imports.push(s));
  expect(imports).toEqual(["./one", "./two", "./three", "./four"]);
});

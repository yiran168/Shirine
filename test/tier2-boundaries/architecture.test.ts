import { expect, test } from "bun:test";
import { boundaryIssue, browserDependencies, componentImports, typescriptImports } from "../../scripts/architecture.mjs";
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

type Edge = { source: string; browser?: boolean; typeOnly?: boolean };
function edges(code: string) {
  const result:Edge[] = [];
  typescriptImports(ts,ts.createSourceFile("view.ts",code,ts.ScriptTarget.Latest),
    (source:string,browser:boolean,typeOnly:boolean)=>result.push({source,browser,typeOnly}));
  return result;
}

test("browser paths across aliases, index exports, cycles and lazy imports stop at server modules", () => {
  const entry = "client/src/pages/view.astro";
  const helper = "client/src/utils/labels/index.ts";
  const lazy = "client/src/utils/context.ts";
  const graph = new Map<string,Edge[]>([
    [entry, [{ source:"@services/post-reader" }, { source:"@/utils/labels", browser:true }]],
    [helper, edges('export * from "../context.js"')],
    [lazy, edges('import "./labels"; const data = () => import("@utils/../services/reader-api.ts?v=2");')],
    ["client/src/utils/server.ts", edges('import "node:async_hooks"')],
  ]);
  expect(browserDependencies(graph)).toEqual({
    roots:1, modules:3, traces:[[entry,helper,lazy,"client/src/services/reader-api.ts"]],
  });
  graph.set(lazy, edges('export { type Data, render } from "astro:content"'));
  expect(browserDependencies(graph).traces).toEqual([[entry,helper,lazy,"astro:content"]]);
  graph.set(lazy, edges('export * from "cloudflare:workers"'));
  expect(browserDependencies(graph).traces).toEqual([[entry,helper,lazy,"cloudflare:workers"]]);
  expect(boundaryIssue(entry,"@utils/../../../server/src/core",true)).toBeTruthy();
  expect(boundaryIssue(entry,"/src/services/ssr-api.ts",true)).toBeTruthy();
});

test("the browser graph excludes type-only imports, raw examples and Astro frontmatter", () => {
  const source = { value: "@services/reader-api" };
  const component:Edge[] = [];
  componentImports({ type:"AstroScript", body:[
    {type:"ImportDeclaration", source, importKind:"type"},
    {type:"ImportDeclaration", source, specifiers:[{importKind:"type"}]},
    {type:"ExportNamedDeclaration", source, specifiers:[{exportKind:"type"}]},
    {type:"ImportExpression", source:{value:"@utils/client"}},
  ]}, (source:string,browser:boolean,typeOnly:boolean)=>component.push({ source,browser,typeOnly }));
  expect(component.map(edge => edge.typeOnly)).toEqual([true,true,true,false]);
  const helper = edges(`
    import type { Data } from "@services/reader-api";
    import { type Parser } from "astro:content";
    export type * from "cloudflare:workers";
    export { type Article } from "@services/post-reader";
    const text = import("@services/reader-api?raw");
    const url = import("@services/post-reader?url");
    let item: import("node:async_hooks").Info;
  `);
  expect(helper.map(edge => edge.typeOnly)).toEqual([true,true,true,true,false,false,true]);
  const graph = new Map([
    ["client/src/pages/view.astro", [...component,{source:"astro:content"}]],
    ["client/src/utils/client.ts", helper],
  ]);
  expect(browserDependencies(graph)).toEqual({roots:1, modules:2, traces:[]});
  helper.push(...edges('import client, { type Entry } from "@services/reader-api"'));
  expect(browserDependencies(graph).traces).toHaveLength(1);
});

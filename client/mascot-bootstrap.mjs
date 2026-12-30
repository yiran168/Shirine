import { buildSync } from "esbuild";
import { fileURLToPath } from "node:url";

// Inline a small, dependency-free script in the SSR response. In particular
// it must not create a new request or depend on Svelte finishing hydration.
export function mascotBootstrap() {
  const { outputFiles } = buildSync({
    entryPoints: [fileURLToPath(new URL("./src/utils/mascot-bootstrap.ts", import.meta.url))],
    platform: "browser",
    target: "es2020",
    format: "iife",
    bundle: true,
    write: false,
    minify: true,
    legalComments: "none",
  });
  const { text, contents } = outputFiles[0];
  if (contents.length > 4096 || /<\/?script\b|<!--/i.test(text)) {
    throw new Error("Check mascot startup size and safety before inlining.");
  }
  return text;
}

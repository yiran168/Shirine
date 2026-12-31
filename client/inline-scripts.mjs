import { buildSync } from "esbuild";
import { fileURLToPath } from "node:url";

// Keep critical scripts independent from client bundles and hydration.
// Neither script should need an extra request to start.
function inlineScript(entry, budget) {
  const { outputFiles } = buildSync({
    entryPoints: [fileURLToPath(new URL("./src/utils/" + entry, import.meta.url))],
    platform: "browser",
    target: "es2020",
    format: "iife",
    bundle: true,
    write: false,
    minify: true,
    legalComments: "none",
  });
  const { text, contents } = outputFiles[0];
  if (contents.length > budget || /<\/?script\b|<!--/i.test(text)) {
    throw new Error("Check " + entry + " size and safety before inlining.");
  }
  return text;
}

export const mascotBootstrap = () => inlineScript("mascot-bootstrap.ts", 4096);
export const assetRecovery = () => inlineScript("asset-recovery.js", 5120);

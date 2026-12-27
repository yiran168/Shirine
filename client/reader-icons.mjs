import { selectIcons } from "./src/utils/icon-subset.ts";
import workspaceNames from "./src/generated/workspace-icon-manifest.json" with { type: "json" };
import readerNames from "./src/generated/reader-icon-manifest.json" with { type: "json" };

export function readerIcons(collections) {
  const ids = new Map([
    ["virtual:shirine-reader-icons", [readerNames, true]],
    ["virtual:shirine-content-icons", [readerNames, false]],
    ["virtual:shirine-workspace-icons", [workspaceNames, true]],
  ]);
  return {
    name: "shirine-reader-icons",
    resolveId(source) {
      if (ids.has(source)) return "\0" + source;
    },
    load(id) {
      if (id[0] !== "\0" || !ids.has(id.slice(1))) return;
      const [names, include] = ids.get(id.slice(1));
      // The Worker already uses the full offline set for Markdown and SVG
      // rendering. Reuse it on SSR so the split doesn't duplicate any paths.
      if (this.environment.name !== "client") {
        return include
          ? 'export { default } from "@/generated/local-icon-collections";'
          : "export default [];";
      }
      const icons = selectIcons(Object.values(collections), names, include);
      return "export default " + JSON.stringify(icons) + ";";
    },
  };
}

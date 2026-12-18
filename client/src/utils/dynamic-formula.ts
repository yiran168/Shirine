import katex from "katex";
import "katex/dist/katex.min.css";
import "../styles/markdown/math.css";

export function renderFormulas(root: ParentNode) {
  const equations = root.querySelectorAll<HTMLElement>("[data-shirine-math]");
  for (const el of equations) {
    if (!el.isConnected || el.children.length || el.closest("code,pre")) continue;
    const raw = el.textContent || "";
    const displayMode = el.dataset.shirineMath === "block";
    const marker = displayMode ? "$$" : "$";
    if (raw.length > 8196 || !raw.startsWith(marker) || !raw.endsWith(marker)) continue;
    const expression = raw.slice(marker.length, -marker.length);
    try {
      katex.render(expression, el, {
        displayMode, trust: false, throwOnError: true, strict: "ignore",
        maxExpand: 400, maxSize: 15, output: "htmlAndMathml",
      });
      if (displayMode) el.classList.add("katex-display-container");
    } catch {
      el.textContent = raw;
    }
  }
}

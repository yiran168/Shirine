// Use the same progressive enhancement in articles, live previews and
// timeline cards. The fallback is readable with scripting or imports off.
export async function initFormulas(root: ParentNode) {
  if (!root.querySelector("[data-shirine-math]")) return;
  try {
    const { renderFormulas } = await import("./dynamic-formula");
    renderFormulas(root);
  } catch { /* Source text is already present. */ }
}

export function enhancePreview(root: HTMLElement) {
  void initFormulas(root);
  if (root.querySelector("code[data-shirine-code]")) {
    void import("./dynamic-code").then(module => module.enhanceCode(root)).catch(() => {});
  }
  if (root.querySelector(".markdown-mermaid[data-mermaid]")) {
    void Promise.all([import("./mermaid"), import("../styles/mermaid.css")])
      .then(([module]) => { if (root.isConnected) return module.initMermaidDiagrams(); }).catch(() => {});
  }
}

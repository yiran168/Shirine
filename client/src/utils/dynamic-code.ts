import { tokenize, type ShjLanguage } from "@speed-highlight/core";
import { i18n } from "@i18n/translation";
import I18nKey from "@i18n/i18nKey";
import { showSnackbar } from "./snackbar";
import "../styles/markdown/dynamic-code.css";

const languages = new Set(["asm","bash","c","css","csv","diff","docker","git","go","html","http","ini",
  "java","js","json","log","lua","make","md","pl","py","regex","rs","sql","toml","ts","xml","yaml"]);
const aliases = new Map(Object.entries({
  javascript: "js", typescript: "ts", jsx: "js", tsx: "ts", shell: "bash", sh: "bash", zsh: "bash",
  python: "py", rust: "rs", golang: "go", markdown: "md", yml: "yaml", dockerfile: "docker",
  cpp: "c", "c++": "c", svg: "xml", vue: "html", svelte: "html", astro: "html",
}));
const seen = new WeakSet<HTMLElement>();

async function highlight(code: HTMLElement, language: string, raw: string) {
  const lang = aliases.get(language) ?? language;
  if (!languages.has(lang) || raw.length > 50000) return;
  const fragment = document.createDocumentFragment();
  try {
    await tokenize(raw, lang as ShjLanguage, (text, category) => {
      if (!category) fragment.append(text);
      else {
        const span = document.createElement("span");
        span.className = "syntax-" + category;
        span.textContent = text;
        fragment.append(span);
      }
    });
    if (code.isConnected && raw === fragment.textContent && raw === code.textContent) code.replaceChildren(fragment);
  } catch { /* Keep the untouched code as a readable fallback. */ }
}

export function enhanceCode(root: ParentNode) {
  for (const code of root.querySelectorAll<HTMLElement>("pre > code[data-shirine-code]")) {
    if (seen.has(code) || !code.isConnected) continue;
    seen.add(code);
    const pre = code.parentElement!;
    const raw = code.textContent || "";
    const language = code.dataset.shirineCode || "text";
    const section = document.createElement("div");
    section.className = "shirine-code";
    const bar = document.createElement("div");
    bar.className = "shirine-code__tools";
    const copy = document.createElement("button");
    copy.type = "button";
    copy.className = "m3-state-layer";
    copy.textContent = i18n(I18nKey.copySelection);
    copy.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(raw);
        showSnackbar(i18n(I18nKey.copySuccess));
      } catch {
        showSnackbar(i18n(I18nKey.copyFailed));
      }
    });
    bar.append(language, copy);
    pre.before(section);
    section.append(bar, pre);
    void highlight(code, language, raw);
  }
}

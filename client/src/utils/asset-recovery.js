import { resumeStalledShell } from "./shell-style";

// Kept inline so it runs even when the new deployment's bundles are unavailable.
(() => {
  if (window.__shirineAssetWatch) return;
  window.__shirineAssetWatch = true;
  const labels = document.currentScript.dataset;
  const start = location.href;
  let interacted = false;
  let failed = false;
  let recovery;
  const pending = new Set();
  const protect = () => { interacted = true; };
  for (const event of ["pointerdown", "keydown", "input", "change", "submit", "swup:visit:start"]) {
    document.addEventListener(event, protect, { once: true, capture: true, passive: true });
  }

  function isBundle(source) {
    try {
      const url = new URL(source, document.baseURI);
      return url.origin === location.origin && /^\/_astro\/[\w./-]+\.(?:css|m?js)$/.test(url.pathname);
    } catch { return false; }
  }

  function canReload() {
    if (interacted || location.href !== start || performance.now() > 20000 ||
        document.visibilityState === "hidden" || navigator.onLine === false ||
        document.querySelector("dialog[open], [data-content-editor], form:focus-within")) return false;
    const navigation = performance.getEntriesByType("navigation")[0];
    if (navigation?.type !== "navigate") return false;
    try {
      const key = "shirine:asset-reload";
      const last = Number(sessionStorage.getItem(key));
      const now = Date.now();
      if (last && now - last < 120000) return false;
      sessionStorage.setItem(key, String(now));
      return sessionStorage.getItem(key) === String(now);
    } catch { return false; }
  }

  // A stalled HTML stream can stop inside <head> without an error event.
  // Never retry an already rendered page, a completed response or a back/forward visit.
  if (!document.body && document.readyState === "loading") {
    // A pending stylesheet can block the parser even after <body> arrived.
    // Race only that file once. Never reload or replace the document for it.
    const waiting = () => !failed && !interacted && location.href === start && document.readyState === "loading";
    const style = setTimeout(() => {
      if (waiting()) resumeStalledShell(waiting);
    }, 5000);
    const stalled = setTimeout(() => {
      if (failed || document.body || document.readyState !== "loading") return;
      const navigation = performance.getEntriesByType("navigation")[0];
      if (navigation?.responseEnd === 0 && canReload()) {
        failed = true;
        location.reload();
      }
    }, 12000);
    document.addEventListener("readystatechange", () => {
      clearTimeout(style);
      clearTimeout(stalled);
    }, { once: true });
  }

  function notice() {
    const box = document.createElement("div");
    box.setAttribute("role", "alert");
    box.id = "shirine-asset-notice";
    box.style.cssText = "position:fixed;inset:auto 12px 12px;z-index:2147483647;box-sizing:border-box;margin:auto;max-width:560px;display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:12px 16px;background:#252733;color:white;border-radius:18px;font:14px/1.5 system-ui;box-shadow:0 4px 22px #0003";
    const message = document.createElement("span");
    message.style.cssText = "flex:1 1 230px;overflow-wrap:anywhere";
    message.textContent = labels.message;
    box.append(message);
    const dismiss = () => {
      box.remove();
      failed = false;
    };
    for (const [text, action] of [[labels.reload, () => location.reload()], [labels.close, dismiss]]) {
      const button = document.createElement("button");
      button.type = "button";
      button.style.cssText = "min-height:44px;min-width:44px;padding:6px 12px;border:0;border-radius:22px;background:#f2f3ff;color:#212439;font:inherit;cursor:pointer";
      button.textContent = text;
      button.addEventListener("click", action);
      box.append(button);
    }
    document.body.append(box);
  }

  function recover(source) {
    if (!source || !isBundle(source)) return;
    if (failed && recovery === undefined) return;
    pending.add(new URL(source, document.baseURI).pathname);
    if (failed) return;
    failed = true;
    // Group simultaneous CSS and JS failures.
    recovery = setTimeout(() => {
      recovery = undefined;
      pending.clear();
      if (canReload()) location.reload();
      else if (document.body) notice();
      else document.addEventListener("DOMContentLoaded", notice, { once: true });
    }, 1600);
  }

  // A lazy view owns its own retry UI, even if the user already closed it.
  // Only consume the matching failed import, never a concurrent page asset.
  document.addEventListener("shirine:asset-handled", event => {
    const message = event.detail?.message;
    if (recovery === undefined || typeof message !== "string") return;
    for (const path of pending) if (message.includes(path)) pending.delete(path);
    if (pending.size) return;
    clearTimeout(recovery);
    recovery = undefined;
    failed = false;
  });

  window.addEventListener("error", event => {
    const node = event.target;
    if (node?.tagName === "SCRIPT") recover(node.src);
    // An open retry button says nothing about a different failed stylesheet.
    // Ignore only links whose owner can repair them independently.
    if (node?.tagName === "LINK" && node.rel === "stylesheet" &&
        !node.hasAttribute("data-swup-optional") && !node.hasAttribute("data-shirine-panel-style")) {
      recover(node.href);
    }
  }, true);
  const importFailure = /failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed|failed to load module script/i;
  document.addEventListener("astro:hydration-error", event => {
    if (importFailure.test(event.detail?.error?.message)) recover(event.detail.componentUrl);
  });
  window.addEventListener("vite:preloadError", event => {
    const message = event.payload?.message || "";
    if (importFailure.test(message)) recover(message.match(/https?:\/\/[^\s"']+/)?.[0]);
  });
})();

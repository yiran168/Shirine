// Start only same-origin, read-only checks during HTML parsing. The entry
// module takes each response once. Nothing is placed in HTML or storage.
(() => {
  const key = Symbol.for("shirine.initial-session");
  if (window[key] || !window.fetch) return;
  const events = new AbortController();
  const pending = new Map();
  const clear = () => {
    clearTimeout(timer);
    for (const check of pending.values()) check.controller.abort();
    pending.clear();
    events.abort();
    delete window[key];
  };
  const timer = setTimeout(clear, 15000);
  const read = path => {
    const controller = new AbortController();
    const response = fetch("/api" + path, {
      credentials: "include",
      mode: "same-origin",
      cache: "no-store",
      headers: { "X-Shirine-Session": "cookie" },
      signal: controller.signal,
    }).catch(() => null);
    pending.set(path, { controller, response });
  };
  read("/auth/me");
  if (document.currentScript.hasAttribute("data-admin-session")) read("/auth/setup/status");
  window[key] = path => {
    const response = pending.get(path)?.response;
    pending.delete(path);
    if (!pending.size) {
      // The caller owns any pending requests now. Leave their signals intact.
      clearTimeout(timer);
      delete window[key];
      window.removeEventListener("pagehide", clear);
      window.removeEventListener("storage", changed);
    }
    return response;
  };
  function changed(event) {
    if (!event.key || event.key === "shirine-session-change" || event.key === "shirine_token") clear();
  }
  window.addEventListener("pagehide", clear, { signal: events.signal });
  window.addEventListener("storage", changed, { signal: events.signal });
})();

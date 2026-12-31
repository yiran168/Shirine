// Only the immutable, self-hosted reader and admin shells can use a second
// cache key. Never retry a page stylesheet, editor import or user-supplied URL.
const shell = /^\/_astro\/(?:index|admin-shell)\.[a-f0-9]{16}\.css$/;
const retry = "?retry=1";

export function resumeStalledShell(canSwitch: () => boolean) {
  const network = (navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string };
  }).connection;
  const navigation = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
  if (document.visibilityState !== "visible" || ("prerendering" in document && document.prerendering) ||
      navigator.onLine === false || network?.saveData ||
      ["slow-2g", "2g", "3g"].includes(network?.effectiveType ?? "") ||
      navigation?.type !== "navigate") return;
  try {
    if (localStorage.getItem("shirine:network") === "save") return;
  } catch { return; }

  const links = document.head.querySelectorAll<HTMLLinkElement>(
    'link[rel="stylesheet"]:not([media],[disabled],[data-swup-optional],[data-shirine-panel-style])',
  );
  for (const link of links) {
    const path = link.getAttribute("href");
    if (!path || !shell.test(path) || link.href !== location.origin + path || link.sheet || link.disabled) continue;
    // Preload without applying a second stylesheet. Keep the parser's
    // original link, its position, and its security attributes in place.
    const hint = link.cloneNode(false) as HTMLLinkElement;
    hint.rel = "preload";
    hint.as = "style";
    hint.fetchPriority = "high";
    hint.href = path + retry;
    const done = () => {
      hint.onload = hint.onerror = null;
      link.removeEventListener("load", done);
      link.removeEventListener("error", done);
      hint.remove();
    };
    hint.onerror = done;
    hint.onload = () => {
      if (canSwitch() && link.isConnected && !link.sheet && !link.disabled &&
          link.href === location.origin + path) link.href = path + retry;
      done();
    };
    link.addEventListener("load", done);
    link.addEventListener("error", done);
    link.after(hint);
    return;
  }
}

// The Swup head plugin compares outerHTML. Match only the exact same build
// so a recovered sheet survives navigation without requesting the old URL.
export function reuseRecoveredShell(current: Document, next: Document) {
  const link = current.head.querySelector<HTMLLinkElement>('link[rel="stylesheet"][href^="/_astro/index."][href$="' + retry + '"]');
  const href = link?.getAttribute("href");
  if (!link?.sheet || link.disabled || !href) return;
  const path = href.slice(0, -retry.length);
  if (!shell.test(path)) return;
  const target = next.head.querySelector<HTMLLinkElement>('link[rel="stylesheet"][href="' + path + '"]');
  if (!target) return;
  const trial = target.cloneNode(false) as HTMLLinkElement;
  trial.setAttribute("href", href);
  if (trial.outerHTML === link.outerHTML) target.setAttribute("href", href);
}

/** Shared keyboard and dismissal behavior for navigation menus. */
export function navigationMenu(root: HTMLElement, dismiss: () => void) {
  const trigger = root.querySelector<HTMLButtonElement>(":scope > button");
  if (!trigger) return;

  function outside(event: Event) {
    if (event.target instanceof Node && !root.contains(event.target)) dismiss();
  }

  function keydown(event: KeyboardEvent) {
    if (event.defaultPrevented || event.metaKey || event.altKey || event.ctrlKey) return;
    if (!trigger?.hasAttribute("aria-expanded") || event.isComposing) return;
    const open = trigger.getAttribute("aria-expanded") === "true";
    if (event.key === "Escape" && open) {
      event.preventDefault();
      dismiss();
      if (root.contains(document.activeElement)) trigger.focus({ preventScroll: true });
      return;
    }
    if (!root.contains(event.target as Node)) return;
    const onButton = event.target === trigger;
    const key = event.key;
    const activate = onButton && (key === "Enter" || key === " ");
    if (!activate && key !== "ArrowDown" && key !== "ArrowUp" &&
        !(open && (key === "Home" || key === "End"))) return;
    event.preventDefault();
    if (!open) trigger.click();
    queueMicrotask(() => {
      if (trigger.getAttribute("aria-expanded") !== "true") return;
      const items = Array.from(root.querySelectorAll<HTMLElement>(':is([role="menuitem"],[role="menuitemradio"]):not(:disabled,[aria-disabled="true"],[hidden],[inert] *)'));
      if (!items.length) return;
      const index = items.indexOf(document.activeElement as HTMLElement);
      const up = key === "ArrowUp";
      if (key === "End" || (index < 0 && up)) items.at(-1)?.focus();
      else if (key === "Home" || index < 0) items[0].focus();
      else items[(index + (up ? -1 : 1) + items.length) % items.length].focus();
    });
  }

  document.addEventListener("click", outside);
  document.addEventListener("swup:visit:start", dismiss);
  document.addEventListener("focusin", outside);
  document.addEventListener("keydown", keydown);
  return {
    destroy() {
      document.removeEventListener("click", outside);
      document.removeEventListener("swup:visit:start", dismiss);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", keydown);
    },
  };
}

// Match the visible dropdown, keyboard focus and aria-expanded to one state.
// Hover previews can be pinned with a click. A second click or Escape closes
// them even if the pointer is still over the trigger.
export function bindNavigationGroups(nav: HTMLElement) {
  const groups = nav.querySelectorAll<HTMLElement>("[data-nav-group]");
  let active: HTMLElement | null = null;
  let pinned = false;
  let pending: HTMLElement | null = null;
  let timer: number | undefined;

  function cancelIntent() {
    window.clearTimeout(timer);
    pending = null;
  }

  function close() {
    cancelIntent();
    if (!active) return;
    active.classList.remove("top-app-bar__nav-group--open");
    active.querySelector("button")?.setAttribute("aria-expanded", "false");
    active.querySelector(".top-app-bar__submenu")?.setAttribute("inert", "");
    active = null;
    pinned = false;
  }

  for (const group of groups) {
    const button = group.querySelector<HTMLButtonElement>(":scope > button");
    const menu = group.querySelector<HTMLElement>(":scope > .top-app-bar__submenu");
    if (!button || !menu) continue;
    group.dataset.menuReady = "";
    menu.inert = true;
    const show = (lock: boolean) => {
      if (active !== group) close();
      cancelIntent();
      active = group;
      pinned = lock;
      group.classList.add("top-app-bar__nav-group--open");
      button.setAttribute("aria-expanded", "true");
      menu.inert = false;
    };
    navigationMenu(group, () => {
      if (active === group) close();
      else if (pending === group) cancelIntent();
    });
    button.addEventListener("click", () => {
      if (active === group && pinned) close();
      else show(true);
    });
    group.addEventListener("pointerenter", event => {
      if (event.pointerType !== "mouse" || event.buttons) return;
      if (active === group) return cancelIntent();
      if (pinned || nav.closest("#navbar")?.querySelector(".top-app-bar__actions [aria-expanded=true]")) return;
      cancelIntent();
      pending = group;
      timer = window.setTimeout(() => show(false), 70);
    });
    group.addEventListener("pointerleave", () => {
      if (pending === group) cancelIntent();
      if (active === group && !pinned && !menu.contains(document.activeElement)) {
        timer = window.setTimeout(close, 105);
      }
    });
    menu.addEventListener("focusin", () => {
      if (active === group) show(true);
    });
    menu.addEventListener("click", close);
  }
  document.addEventListener("keydown", event => {
    if (pending && event.key === "Escape") cancelIntent();
  });
  window.addEventListener("blur", close);
  window.addEventListener("pagehide", close);
  document.addEventListener("swup:visit:start", close);
  return close;
}

/** Shared keyboard and dismissal behavior for the navbar's two menu buttons. */
export function navigationMenu(root: HTMLElement, dismiss: () => void) {
  const trigger = root.querySelector<HTMLButtonElement>(":scope > button");
  if (!trigger) return;

  function outside(event: Event) {
    if (event.target instanceof Node && !root.contains(event.target)) dismiss();
  }

  function keydown(event: KeyboardEvent) {
    if (event.defaultPrevented || event.metaKey || event.altKey || event.ctrlKey) return;
    if (!trigger) return;
    const open = trigger.getAttribute("aria-expanded") === "true";
    if (event.key === "Escape" && open) {
      event.preventDefault();
      dismiss();
      trigger.focus({ preventScroll: true });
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
      const items = Array.from(root.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)'));
      if (!items.length) return;
      const index = items.indexOf(document.activeElement as HTMLElement);
      const up = key === "ArrowUp";
      if (key === "End" || (index < 0 && up)) items.at(-1)?.focus();
      else if (key === "Home" || index < 0) items[0].focus();
      else items[(index + (up ? -1 : 1) + items.length) % items.length].focus();
    });
  }

  document.addEventListener("click", outside);
  document.addEventListener("focusin", outside);
  document.addEventListener("keydown", keydown);
  return {
    destroy() {
      document.removeEventListener("click", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", keydown);
    },
  };
}

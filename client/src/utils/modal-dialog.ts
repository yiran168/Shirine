import { prefersReducedMotion } from "./motion";

/** A short local outro retains native focus containment until close. No
 * form fields, credentials or uploaded images are cloned for animation. */
export function dialogExit(node: HTMLDialogElement) {
  return {
    duration: node.open && !prefersReducedMotion() ? 115 : 0,
    easing: (t: number) => t * (2 - t),
    css: (t: number) => `opacity:${t};--dialog-veil:${t}`,
  };
}

/** Keep dialogs above the fixed navbar and restore focus on dismissal. */
export function showModalDialog(node: HTMLDialogElement) {
  const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  // A transparent navbar can override the page's theme colors.
  document.body.appendChild(node);
  node.dataset.shirineDialog = "";
  // Let the component handle Escape/light-dismiss and any discard prompt.
  const cancel = (event: Event) => event.preventDefault();
  node.addEventListener("cancel", cancel);
  node.showModal();
  node.querySelector<HTMLButtonElement>("[data-dialog-close]")?.focus({ preventScroll: true });
  return {
    destroy() {
      node.removeEventListener("cancel", cancel);
      node.close();
      node.remove();
      if (opener?.isConnected && !opener.closest("[hidden], [inert]") &&
          (!document.querySelector("dialog:modal") || opener.closest("dialog:modal"))) {
        opener.focus({ preventScroll: true });
      }
    },
  };
}

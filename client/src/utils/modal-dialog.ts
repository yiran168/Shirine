/** Keep dialogs above the fixed navbar and restore focus on dismissal. */
export function showModalDialog(node: HTMLDialogElement) {
  const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  // A transparent navbar can override the page's theme colors.
  document.body.appendChild(node);
  node.showModal();
  node.querySelector<HTMLButtonElement>("[data-dialog-close]")?.focus({ preventScroll: true });
  return {
    destroy() {
      node.close();
      node.remove();
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    },
  };
}

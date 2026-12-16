/**
 * Mobile keyboards can shrink and pan the visual viewport while 100dvh
 * still measures the layout viewport. Keep the dialog in the visible area.
 * Let the browser handle pinch zoom without moving content under the fingers.
 */
export function fitAuthViewport(dialog: HTMLDialogElement) {
  const win = dialog.ownerDocument.defaultView;
  const viewport = win?.visualViewport;
  if (!win || !viewport) return;

  let frame = 0;
  const update = () => {
    frame = 0;
    if (viewport.scale !== 1 || viewport.height <= 0) return;
    dialog.style.setProperty("--auth-top", `${Math.max(0, viewport.offsetTop)}px`);
    dialog.style.setProperty("--auth-height", `${viewport.height}px`);

    const field = dialog.ownerDocument.activeElement;
    if (!(field instanceof win.HTMLInputElement) || !dialog.contains(field)) return;
    const panel = field.closest<HTMLElement>(".auth-scroll");
    if (!panel) return;
    const bounds = panel.getBoundingClientRect();
    const input = field.getBoundingClientRect();
    if (input.bottom > bounds.bottom) panel.scrollTop += input.bottom - bounds.bottom + 12;
    else if (input.top < bounds.top) panel.scrollTop -= bounds.top - input.top + 12;
  };

  const schedule = () => {
    if (!frame) frame = win.requestAnimationFrame(update);
  };

  update();
  dialog.addEventListener("focusin", schedule);
  viewport.addEventListener("resize", schedule);
  viewport.addEventListener("scroll", schedule);
  return {
    destroy() {
      dialog.removeEventListener("focusin", schedule);
      viewport.removeEventListener("resize", schedule);
      viewport.removeEventListener("scroll", schedule);
      if (frame) win.cancelAnimationFrame(frame);
    },
  };
}

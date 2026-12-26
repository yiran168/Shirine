/** Keep an open search panel above a software keyboard, including panned
 * viewports. CSS handles the initial frame and browsers without this API. */
export function fitSearchViewport(panel: HTMLElement) {
  const win = panel.ownerDocument.defaultView;
  const viewport = win?.visualViewport;
  if (!win || !viewport) return;

  let frame: number | undefined;
  const clear = () => {
    panel.style.removeProperty("--search-view-top");
    panel.style.removeProperty("--search-view-height");
  };
  const update = () => {
    frame = undefined;
    if (viewport.scale !== 1) return clear();
    if (viewport.height <= 0) return;
    panel.style.setProperty("--search-view-top", Math.max(0, viewport.offsetTop) + "px");
    panel.style.setProperty("--search-view-height", viewport.height + "px");
  };
  const schedule = () => {
    if (frame === undefined) frame = win.requestAnimationFrame(update);
  };

  update();
  viewport.addEventListener("resize", schedule);
  viewport.addEventListener("scroll", schedule);
  return () => {
    viewport.removeEventListener("resize", schedule);
    viewport.removeEventListener("scroll", schedule);
    if (frame !== undefined) win.cancelAnimationFrame(frame);
    clear();
  };
}

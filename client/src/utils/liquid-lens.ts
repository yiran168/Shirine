// Build a tiny vector field for a pill. Red and green carry the horizontal
// and vertical sampling offsets. Never read pixels from the page or images.
export function lensPixels(width: number, height: number) {
  const pixels = new Uint8ClampedArray(width * height * 4);
  const radius = height / 2;
  const rim = Math.min(11, radius * .4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = x + .5 - Math.max(radius, Math.min(width - radius, x + .5));
      const dy = y + .5 - radius;
      const distance = Math.sqrt(dx * dx + dy * dy);
      const t = Math.max(0, Math.min(1, (radius - distance) / rim));
      // Bend rays inward most at the rounded edge, never under the labels.
      const strength = distance ? 126 * (1 - t) ** 2 / distance : 0;
      const index = (y * width + x) * 4;
      pixels[index] = 128 - dx * strength;
      pixels[index + 1] = 128 - dy * strength;
      pixels[index + 3] = 255;
    }
  }
  return pixels;
}

const ns = "http://www.w3.org/2000/svg";
function element<K extends keyof SVGElementTagNameMap>(name: K, attrs: Record<string, string>) {
  const el = document.createElementNS(ns, name);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
  return el;
}

// Only the narrow top bar gets displacement. The CSS material remains
// usable while the map is being prepared and without SVG backdrop support.
function refract(bar: HTMLElement) {
  const canvas = document.createElement("canvas");
  let context: CanvasRenderingContext2D | null;
  try {
    context = canvas.getContext("2d");
  } catch {
    return;
  }
  if (!context) return;
  const svg = element("svg", { width: "0", height: "0", "aria-hidden": "true", focusable: "false" });
  svg.style.cssText = "position:fixed;inset:0;pointer-events:none";
  const id = "shirine-liquid-bar";
  const bounds = { x: "0%", y: "0%", width: "100%", height: "100%" };
  const filter = element("filter", { ...bounds, id, "color-interpolation-filters": "sRGB" });
  const map = element("feImage", { x: "0", y: "0", preserveAspectRatio: "none", result: "rim" });
  const lens = element("feDisplacementMap", {
    in: "SourceGraphic", in2: "rim", scale: "19", xChannelSelector: "R", yChannelSelector: "G",
  });
  filter.append(map, lens);
  svg.append(filter);
  document.body.append(svg);
  let timer: number | undefined;
  function remove() {
    window.clearTimeout(timer);
    observer.disconnect();
    bar.style.removeProperty("--lens-map");
    svg.remove();
  }
  const observer = new ResizeObserver(() => {
    const { offsetWidth: width, offsetHeight: height } = bar;
    window.clearTimeout(timer);
    bar.style.removeProperty("--lens-map");
    if (!width || !height || width > 2560 || height > 96 || width < height) return;
    const draw = () => {
      if (!svg.isConnected) return;
      if (!map.hasAttribute("href") || canvas.width !== width || canvas.height !== height) {
        // Some privacy settings permit 2D drawing but block canvas export.
        // Keep the CSS lens and pointer feedback in that case.
        try {
          canvas.width = width;
          canvas.height = height;
          context.putImageData(new ImageData(lensPixels(width, height), width, height), 0, 0);
          const source = canvas.toDataURL();
          if (!source.startsWith("data:image/")) return remove();
          // Percentage sizes can resolve against the SVG viewport, shifting
          // the whole backdrop instead of just its rim.
          map.setAttribute("width", String(width));
          map.setAttribute("height", String(height));
          map.setAttribute("href", source);
        } catch {
          return remove();
        }
      }
      bar.style.setProperty("--lens-map", "url(#" + id + ")");
    };
    if (map.hasAttribute("href")) timer = window.setTimeout(draw, 100);
    else draw();
  });
  observer.observe(bar, { box: "border-box" });
  return remove;
}

export function mountLens() {
  const bar = document.querySelector<HTMLElement>("#navbar, [data-admin-header]");
  // Keep the CSS rim and blur on touch devices. No continuous rendering loop.
  const unmap = bar && matchMedia("(pointer:fine)").matches && typeof ResizeObserver !== "undefined"
    && typeof SVGFEDisplacementMapElement !== "undefined" && CSS.supports("backdrop-filter", "url(#lens)")
    ? refract(bar) : undefined;
  const events = new AbortController();
  const options = { passive: true, signal: events.signal };
  let active: HTMLElement | null = null;
  let pending: Element | null = null;
  let frame = 0;
  let x = 0, y = 0;
  let lastX = NaN, lastY = NaN;

  function resetLight() {
    active?.style.removeProperty("--lens-x");
    active?.style.removeProperty("--lens-y");
    active = null;
    lastX = lastY = NaN;
  }
  function clear() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    pending = null;
    resetLight();
  }
  function reflect() {
    frame = 0;
    const receiver = pending;
    pending = null;
    if (!receiver?.isConnected) return resetLight();
    const target = receiver.closest<HTMLElement>(
      "#navbar, [data-admin-header], [data-lens-sample], .music-info-pill, .floating-music-btn, .m3-fab-item .m3-fab, .admin-navigation > button[aria-current=page]"
    );
    if (target !== active) resetLight();
    if (!target) return;
    if (target === bar && receiver.closest(".float-panel, .shirine-dropdown, .top-app-bar__submenu, [role=menu]")) return resetLight();
    const box = target.getBoundingClientRect();
    if (x < box.left || x > box.right || y < box.top || y > box.bottom) return resetLight();
    active = target;
    const dx = Math.round(x - box.left);
    const dy = Math.round(y - box.top);
    if (dx !== lastX) target.style.setProperty("--lens-x", dx + "px");
    if (dy !== lastY) target.style.setProperty("--lens-y", dy + "px");
    lastX = dx;
    lastY = dy;
  }
  // Resolve only the latest event in each frame, including its DOM queries.
  function light(event: PointerEvent) {
    if (!event.isPrimary || !(event.target instanceof Element)) return;
    pending = event.target;
    x = event.clientX;
    y = event.clientY;
    if (!frame) frame = requestAnimationFrame(reflect);
  }
  document.addEventListener("pointerdown", light, options);
  document.addEventListener("pointermove", event => {
    if (event.pointerType === "mouse" && !event.buttons) light(event);
  }, options);
  document.documentElement.addEventListener("pointerleave", clear, options);
  document.addEventListener("swup:visit:start", clear, options);
  document.addEventListener("visibilitychange", clear, options);
  for (const name of ["pointercancel", "pointerup", "blur", "pagehide"]) window.addEventListener(name, clear, options);
  return () => { events.abort(); clear(); unmap?.(); };
}

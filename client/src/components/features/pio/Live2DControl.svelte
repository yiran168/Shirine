<script lang="ts">
  import { onMount, tick } from "svelte";
  import { configApi } from "../../../services/api";
  import { clampMascotPosition, guestMascotPosition, guestMascotScale, mascotToolbarTop, scaledMascotBounds } from "@utils/mascot-position";
  import { keepReadingClear, keepTappable, mascotRootMargin, observeMascotOverlap } from "@utils/mascot-avoidance";
  import { WALLPAPER_MODE_CHANGE_EVENT } from "@constants/constants";
  import { isMascotEnabled, readMascotVisibility, saveMascotVisibility } from "../../../utils/mascot-visibility";
  import type { PublicSystemConfig } from "../../../utils/system-config";

  let { mode = "guest", initialConfig = null }: { mode?: "guest" | "admin"; initialConfig?: PublicSystemConfig | null } = $props();
  // The inline bootstrap starts the frame before hydration if this tab wants it.
  const packed = __SHIRINE_PACKED_MASCOT__;
  // Pages redirects the .html URL before starting the frame. Vite serves the file directly.
  const framePath = import.meta.env.DEV ? "/pio/live2d-host.html" : "/pio/live2d-host";
  const host = framePath + (packed ? "#" + packed : "");
  const builtIn = "/pio/models/NOIR/noir.model3.json";
  let mounted = $state(false);
  let enabled = $state(isMascotEnabled(initialConfig, mode));
  let visible = $state(true);
  let started = $state(isMascotEnabled(initialConfig, mode));
  let loaded = $state(false);
  let failed = $state(false);
  let frame: HTMLIFrameElement | undefined = $state();
  let model = $state(initialConfig?.live2dModel || builtIn);
  let previewFailed = $state(false);
  const preview = $derived(mounted && visible && model === builtIn && !previewFailed && !failed && !loaded);
  let lang = $state("zh_CN");
  let quotes: string[] = [];
  let height = $state(360);
  // The preview was rendered from the built-in model on the same 280 × 360 canvas.
  let measured = $state({ x: 68, y: 138, width: 156, height: 156 });
  let x = $state(0);
  let y = $state(44);
  let viewport = $state({ width: 1280, height: 800 });
  const scale = $derived(mode === "admin" ? 1 : guestMascotScale(viewport));
  const bounds = $derived(scaledMascotBounds(measured, scale));
  let speech = $state("");
  let speechVisible = $state(false);
  let speechHeight = $state(52);
  let speechTimer: ReturnType<typeof setTimeout>;
  let stopDrag = () => {};
  let dragging = $state(false);
  let overlapping = $state(false);
  let summoned = $state(false);
  let summonTimer: ReturnType<typeof setTimeout>;
  const yielding = $derived(overlapping && !summoned && !dragging);
  const shown = $derived(visible && !yielding);
  const width = 280;
  const positionKey = $derived(mode === "admin" ? "shirine_live2d_admin_pos" : "shirine_live2d_pos");
  let manuallyPositioned = false;
  // Keep the character above page content, below navigation and account dialogs.
  const layer = $derived(mode === "admin" ? 25 : 45);
  const characterTop = $derived(viewport.height - y - height + bounds.y);
  const actionsTop = $derived(mascotToolbarTop(characterTop, bounds.height, viewport.height) - characterTop + bounds.y);
  const actionsLeft = $derived(x + bounds.x + bounds.width + 50 <= viewport.width
    ? bounds.x + bounds.width : bounds.x - 50);
  $effect(() => {
    if (!enabled || !visible || (!loaded && !preview) || dragging) return;
    const margin = mascotRootMargin({ ...bounds, x: x + bounds.x, y: characterTop }, x + actionsLeft, viewport);
    return observeMascotOverlap(margin, value => { overlapping = value; });
  });
  const speechWidth = $derived(Math.min(220, viewport.width - 16));
  const speechLeft = $derived(Math.max(8, Math.min(viewport.width - speechWidth - 8, x + bounds.x + bounds.width / 2 - speechWidth / 2)));
  const speechTop = $derived(characterTop >= speechHeight + 8
    ? characterTop - speechHeight - 8
    : Math.min(viewport.height - speechHeight - 8, characterTop + bounds.height + 8));
  const labels = $derived(lang === "en"
    ? { show: "Show mascot", hide: "Hide mascot", loading: "Loading mascot…", retry: "Retry mascot", move: "Drag mascot", talk: "Talk", top: "Back to top" }
    : lang === "ja"
    ? { show: "看板娘を表示", hide: "看板娘を隠す", loading: "読み込み中…", retry: "再読み込み", move: "看板娘を移動", talk: "話す", top: "トップへ" }
    : lang === "zh_TW"
    ? { show: "顯示看板娘", hide: "收起看板娘", loading: "看板娘載入中…", retry: "重試載入看板娘", move: "拖曳看板娘", talk: "互動", top: "回到頂部" }
    : { show: "显示看板娘", hide: "收起看板娘", loading: "看板娘加载中…", retry: "重试加载看板娘", move: "拖动看板娘", talk: "互动", top: "返回顶部" });

  function send(type: string, extra: Record<string, unknown> = {}) {
    frame?.contentWindow?.postMessage({ type, ...extra }, window.location.origin);
  }
  function init(force = false) {
    if (!mounted || !enabled || !visible || !frame) return;
    // A user can reveal a previously dismissed model, or enable one after the
    // initial page response. The frame's load event will finish initialization.
    if (!frame.hasAttribute("src")) { frame.src = host; return; }
    send("l2d-init", {
      force, lang, quotes,
      config: {
        model: { path: model }, position: "bottom-left", size: { width, height: 360 },
        transitionDuration: 180, transitionType: "fade", _hideAbout: true,
        menus: { items: [] },
      },
    });
  }
  function clampPosition() {
    viewport = { width: document.documentElement.clientWidth || window.innerWidth, height: window.innerHeight };
    // Wait for the model's measured silhouette before clamping a restored position.
    if (!loaded && model !== builtIn) return;
    if (!manuallyPositioned && mode === "admin") {
      // A left-aligned character covers the dashboard's last navigation items.
      x = viewport.width - bounds.x - bounds.width - 18;
      y = bounds.y + bounds.height - height + 12;
    } else if (!manuallyPositioned) {
      const contentTop = document.getElementById("main-layout")?.offsetTop ?? 0;
      const gutter = document.getElementById("main-grid")?.getBoundingClientRect().left ?? 0;
      ({ x, y } = guestMascotPosition(bounds, height, viewport, contentTop, gutter));
    }
    ({ x, y } = clampMascotPosition({ x, y }, bounds, height, viewport));
  }
  function persist() {
    saveMascotVisibility(mode, visible);
  }
  function endSummon() {
    clearTimeout(summonTimer);
    summoned = false;
  }
  // A long article may fill the entire screen. The corner button must still
  // let the visitor reach the character and drag it somewhere else.
  function summon() {
    endSummon();
    summoned = true;
    summonTimer = setTimeout(endSummon, 8000);
  }
  async function toggle() {
    if (visible && yielding) {
      summon();
      return;
    }
    if (failed) {
      failed = false; loaded = false; visible = true; started = true;
      await tick(); init(true);
    } else {
      visible = !visible;
      if (visible) {
        summon();
        started = true; await tick();
        if (loaded) send("l2d-wake"); else init();
      } else endSummon();
    }
    persist();
  }
  function talk() { send("l2d-talk"); }
  function scrollToTop() {
    const scroller = mode === "admin" ? document.querySelector<HTMLElement>("[data-admin-scroll]") : null;
    (scroller ?? window).scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  }
  function savePosition() {
    try { localStorage.setItem(positionKey, JSON.stringify({ x, y })); } catch {}
  }
  function modelPoint(clientX: number, clientY: number) {
    const rect = frame?.getBoundingClientRect();
    if (!rect?.width || !rect.height) return;
    return { x: (clientX - rect.left) * width / rect.width, y: (clientY - rect.top) * height / rect.height };
  }
  function drag(event: PointerEvent) {
    if (event.button !== 0) return;
    event.preventDefault();
    stopDrag();
    const target = event.currentTarget as HTMLElement;
    target.focus({ preventScroll: true });
    target.setPointerCapture(event.pointerId);
    dragging = true;
    const startX = event.clientX, startY = event.clientY;
    const originX = x, originY = y;
    let moved = false;
    const move = (e: PointerEvent) => {
      if (e.pointerId !== event.pointerId) return;
      const dx = e.clientX - startX, dy = e.clientY - startY;
      if (Math.hypot(dx, dy) > 4) moved = true;
      if (moved) { manuallyPositioned = true; x = originX + dx; y = originY - dy; clampPosition(); }
    };
    const finish = (e: PointerEvent) => {
      if (e.pointerId !== event.pointerId) return;
      stopDrag();
      if (moved) savePosition(); else if (e.type === "pointerup") {
        const point = modelPoint(e.clientX, e.clientY);
        if (point) send("l2d-tap", point);
        talk();
      }
    };
    stopDrag = () => {
      dragging = false;
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", finish, true);
      window.removeEventListener("pointercancel", finish, true);
      if (target.hasPointerCapture(event.pointerId)) target.releasePointerCapture(event.pointerId);
    };
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", finish, true);
    window.addEventListener("pointercancel", finish, true);
  }
  function moveWithKeyboard(event: KeyboardEvent) {
    if (event.key === "Enter" || event.key === " ") { event.preventDefault(); send("l2d-talk"); }
    const moves: Record<string, number[]> = { ArrowLeft: [-10,0], ArrowRight: [10,0], ArrowUp: [0,10], ArrowDown: [0,-10] };
    if (moves[event.key]) { event.preventDefault(); manuallyPositioned = true; x += moves[event.key][0]; y += moves[event.key][1]; clampPosition(); savePosition(); }
  }
  onMount(() => {
    let alive = true;
    visible = readMascotVisibility(mode);
    mounted = true;
    try {
      const pos = JSON.parse(localStorage.getItem(positionKey) || "null");
      if (Number.isFinite(pos?.x) && Number.isFinite(pos?.y)) { manuallyPositioned = true; x = pos.x; y = pos.y; }
    } catch {}
    lang = (document.documentElement.dataset.uiLang || document.documentElement.lang).replace("-", "_");
    // These controls persist outside Swup's content container. Observe only the
    // actual targets so a tall sidebar never hides the character permanently.
    const controls = mode === "guest"
      ? Array.from(document.querySelectorAll<HTMLElement>("[data-mascot-avoid]"), keepTappable)
      : [];
    const column = mode === "guest" ? document.getElementById("main-content-column") : null;
    const reading = column && keepReadingClear(column);
    const layout = mode === "guest" ? document.getElementById("main-layout") : null;
    let placementFrame = 0;
    const reposition = () => {
      if (!layout || placementFrame || manuallyPositioned) return;
      placementFrame = requestAnimationFrame(() => {
        placementFrame = 0;
        if (!manuallyPositioned) clampPosition();
      });
    };
    const layoutReady = (event: TransitionEvent) => {
      if (event.target === layout && event.propertyName === "top") reposition();
    };
    layout?.addEventListener("transitionend", layoutReady);
    document.addEventListener("swup:page:view", reposition);
    document.addEventListener("swup:content:replace", endSummon);
    window.addEventListener(WALLPAPER_MODE_CHANGE_EVENT, reposition);
    clampPosition();
    const applyConfig = async (conf: PublicSystemConfig) => {
      if (!alive) return;
      enabled = isMascotEnabled(conf, mode);
      const next = conf.live2dModel || builtIn;
      if (model !== next || !enabled) {
        loaded = false;
        failed = false;
        previewFailed = false;
        model = next;
      }
      const configuredQuotes = conf.live2dQuotes;
      // Hydrated props may be Svelte proxies; postMessage needs a plain array.
      quotes = Array.isArray(configuredQuotes) ? Array.from(configuredQuotes, String) : typeof configuredQuotes === "string" ? configuredQuotes.split("\n").filter(Boolean) : [];
      started = started || (enabled && visible);
      await tick(); if (started) init();
    };
    const refresh = async () => {
      const res = await configApi.getSystem();
      if (res.success) await applyConfig(res.data || res.config || {});
    };
    let pointerFrame = 0;
    let pointerX = 0, pointerY = 0;
    const pointer = (event: PointerEvent) => {
      if (!loaded || !visible || event.pointerType === "touch") return;
      pointerX = event.clientX; pointerY = event.clientY;
      if (pointerFrame) return;
      pointerFrame = requestAnimationFrame(() => {
        pointerFrame = 0;
        const point = modelPoint(pointerX, pointerY);
        if (point && visible) send("l2d-pointer", point);
      });
    };
    const pointerExit = () => { cancelAnimationFrame(pointerFrame); pointerFrame = 0; send("l2d-pointer", { exit: true }); };
    const message = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.source !== frame?.contentWindow) return;
      if (e.data?.type === "l2d-ready") init();
      if (e.data?.type === "l2d-bounds") {
        const b = e.data.bounds;
        if ([b?.x, b?.y, b?.width, b?.height].every(Number.isFinite) && b.width > 0 && b.height > 0) { measured = b; clampPosition(); }
      }
      if (e.data?.type === "l2d-loaded") { loaded = true; failed = false; height = Math.min(600, Number(e.data.contentHeight) || 400); clampPosition(); }
      if (e.data?.type === "l2d-speech" && typeof e.data.text === "string") {
        speech = e.data.text.slice(0, 300); speechVisible = true;
        clearTimeout(speechTimer);
        speechTimer = setTimeout(() => { speechVisible = false; }, 3500);
      }
      if (e.data?.type === "l2d-error") { failed = true; loaded = false; }
      if (e.data?.type === "l2d-sleep") { visible = false; persist(); }
      if (e.data?.type === "l2d-drag") { manuallyPositioned = true; x += Number(e.data.dx) || 0; y -= Number(e.data.dy) || 0; clampPosition(); }
      if (e.data?.type === "l2d-action" && e.data.action === "scrollToTop") window.scrollTo({ top: 0, behavior: "smooth" });
    };
    const language = (e: Event) => { lang = (e as CustomEvent).detail?.lang || lang; init(); };
    window.addEventListener("message", message);
    window.addEventListener("resize", clampPosition);
    window.addEventListener("shirine-lang-change", language);
    window.addEventListener("shirine-config-updated", refresh);
    window.addEventListener("pointermove", pointer, { passive: true });
    document.documentElement.addEventListener("pointerleave", pointerExit);
    window.addEventListener("blur", pointerExit);
    if (initialConfig) void applyConfig(initialConfig); else void refresh();
    return () => {
      mounted = false;
      alive = false;
      stopDrag();
      clearTimeout(speechTimer);
      endSummon();
      reading?.destroy();
      document.removeEventListener("swup:content:replace", endSummon);
      cancelAnimationFrame(pointerFrame);
      cancelAnimationFrame(placementFrame);
      layout?.removeEventListener("transitionend", layoutReady);
      document.removeEventListener("swup:page:view", reposition);
      window.removeEventListener(WALLPAPER_MODE_CHANGE_EVENT, reposition);
      for (const control of controls) control.destroy();
      window.removeEventListener("pointermove", pointer);
      document.documentElement.removeEventListener("pointerleave", pointerExit);
      window.removeEventListener("blur", pointerExit);
      window.removeEventListener("message", message);
      window.removeEventListener("resize", clampPosition);
      window.removeEventListener("shirine-lang-change", language);
      window.removeEventListener("shirine-config-updated", refresh);
    };
  });
</script>

{#if enabled}
  <button type="button" class="mascot-toggle" onclick={toggle} style:z-index={layer + 1}
    aria-expanded={shown} aria-controls="shirine-mascot" aria-label={failed ? labels.retry : shown ? labels.hide : labels.show}
    title={failed ? labels.retry : shown ? labels.hide : labels.show}>
    <span aria-hidden="true">✦</span>
  </button>
  {#if started}
    <div id="shirine-mascot" class="mascot" class:mascot-hidden={!visible} class:yielding={yielding}
      inert={!shown} style:z-index={layer} style:left={x + "px"} style:bottom={y + "px"} aria-hidden={!shown}>
      <iframe bind:this={frame} data-mascot-src={host} data-packed={model === builtIn ? packed : undefined} loading="eager" onload={() => init()} title="Shirine Live2D" tabindex="-1"
        style:transform={"scale(" + scale + ")"} style:transform-origin={measured.x + measured.width / 2 + "px " + (measured.y + measured.height / 2) + "px"}
        style:width={width + "px"} style:height={height + "px"} style:opacity={loaded ? 1 : 0}></iframe>
      {#if preview}
        <img class="mascot-preview" src="/pio/models/NOIR/noir-preview.webp" alt={labels.loading}
          width="280" height="360" onerror={() => { previewFailed = true; }}
          style:transform={"scale(" + scale + ")"} style:transform-origin={measured.x + measured.width / 2 + "px " + (measured.y + measured.height / 2) + "px"} />
      {:else if !loaded}
        <p role="status">{failed ? labels.retry : labels.loading}</p>
      {/if}
      {#if loaded}
        <div class="mascot-body" role="img" aria-label={labels.move} title={labels.move}
          tabindex={visible ? 0 : -1} onpointerdown={drag} onkeydown={moveWithKeyboard}
          style:left={bounds.x + "px"} style:top={bounds.y + "px"} style:width={bounds.width + "px"} style:height={bounds.height + "px"}></div>
        <div class="mascot-actions" style:left={actionsLeft + "px"} style:top={actionsTop + "px"}>
          <button type="button" class="m3-state-layer" tabindex={visible ? 0 : -1} onclick={talk} aria-label={labels.talk} title={labels.talk}><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 3h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H8l-5 4V4a1 1 0 0 1 1-1Z" /></svg></button>
          <button type="button" class="m3-state-layer" tabindex={visible ? 0 : -1} onclick={scrollToTop} aria-label={labels.top} title={labels.top}><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 4h14M12 20V8m-6 6 6-6 6 6" /></svg></button>
          <button type="button" class="m3-state-layer" tabindex={visible ? 0 : -1} onclick={toggle} aria-label={labels.hide} title={labels.hide}><svg aria-hidden="true" viewBox="0 0 24 24"><path d="m6 6 12 12M18 6 6 18" /></svg></button>
        </div>
      {/if}
    </div>
    {#if speech && shown && loaded}
      <div class="mascot-speech" class:speech-visible={speechVisible} role="status"
        style:z-index={layer + 1}
        bind:clientHeight={speechHeight} style:left={speechLeft + "px"} style:top={speechTop + "px"} style:width={speechWidth + "px"}>{speech}</div>
    {/if}
  {/if}
{/if}

<style>
  .mascot-toggle { position: fixed; left: 0; bottom: env(safe-area-inset-bottom, 0px); z-index: 90; width: 44px; height: 44px; display: grid; place-items: center; border: 0; border-radius: 50%; background: transparent; color: var(--on-surface, #444); opacity: .28; cursor: pointer; transition: opacity 450ms ease, transform 220ms ease; }
  .mascot-toggle span { font-size: 21px; }
  .mascot-toggle:hover, .mascot-toggle:focus-visible { opacity: .6; }
  .mascot-toggle:active { transform: scale(.92); }
  .mascot { position: fixed; z-index: 89; pointer-events: none; opacity: 1; visibility: visible; transition: opacity 350ms ease, visibility 0s; }
  .mascot-hidden { opacity: 0; visibility: hidden; transition: opacity 350ms ease, visibility 0s 350ms; }
  .mascot.yielding:not(.mascot-hidden) { opacity: .09; }
  .mascot.yielding :is(.mascot-body, .mascot-actions) { pointer-events: none; }
  .mascot.yielding .mascot-actions { visibility: hidden; opacity: 0; }
  iframe { border: 0; display: block; pointer-events: none; }
  .mascot-preview { position: absolute; inset: 0; width: 280px; height: 360px; max-width: none; pointer-events: none; }
  p { position: absolute; bottom: 10px; padding: 8px; border-radius: 12px; background: var(--surface-container-high); color: var(--on-surface); font-size: 12px; }
  .mascot-body { position: absolute; pointer-events: auto; touch-action: none; cursor: grab; border: 0; outline: none !important; box-shadow: none !important; }
  .mascot-body:active { cursor: grabbing; }
  .mascot-hidden .mascot-body { pointer-events: none; }
  .mascot-actions { position: absolute; width: 50px; padding-inline: 3px; display: flex; flex-direction: column; pointer-events: auto; opacity: 0; visibility: hidden; transition: opacity 300ms ease, visibility 0s 300ms; }
  .mascot:hover .mascot-actions, .mascot:focus-within .mascot-actions { opacity: .9; visibility: visible; transition-delay: 0s; }
  .mascot-actions button { width: 44px; height: 44px; display: grid; place-items: center; border: 0; border-radius: 50%; color: var(--on-surface); background: color-mix(in oklab, var(--surface-container-high) 60%, transparent); cursor: pointer; font-size: 20px; }
  .mascot-actions button:last-child { background: transparent; opacity: .6; }
  .mascot-actions svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
  .mascot-hidden .mascot-actions { visibility: hidden; pointer-events: none; opacity: 0; }
  .mascot-speech { position: fixed; z-index: 90; pointer-events: none; padding: 8px 12px; box-sizing: border-box; border-radius: 12px; background: var(--inverse-surface, #292934); color: var(--inverse-on-surface, #fff); font-size: 12px; line-height: 1.5; text-align: center; overflow-wrap: anywhere; opacity: 0; visibility: hidden; transition: opacity 300ms ease, visibility 0s 300ms; }
  .speech-visible { opacity: 1; visibility: visible; transition-delay: 0s; }
  @media (hover: none) { .mascot-actions { opacity: .6; visibility: visible; } }
  @media (prefers-reduced-motion: reduce) { .mascot, .mascot-toggle, .mascot-actions, .mascot-speech { transition-duration: .01ms; } }
</style>

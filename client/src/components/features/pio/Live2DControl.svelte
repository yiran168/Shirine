<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import { configApi } from "../../../services/api";
  import { prefersReducedMotion } from "@utils/motion";
  import { isMascotSample, mascotSampleCredit } from "../../../../../shared/mascot-models";
  import {
    mascotViewport, placeMascot,
    mascotScale, mascotSpeechTop, mascotToolbarTop, scaledMascotBounds, writingBarResize,
  } from "@utils/mascot-position";
  import { mascotPositionKey, onMascotActivation, savedMascotPosition } from "@utils/mascot-preferences";
  import { WALLPAPER_MODE_CHANGE_EVENT } from "@constants/constants";
  import {
    defaultMascotModel as builtIn, isMascotEnabled, mascotPresentation, mascotPreview, readMascotVisibility,
    saveMascotVisibility, cancelPendingMascot, mascotConfigKey, type PreviewState,
  } from "@utils/mascot-visibility";
  import type { PublicSystemConfig } from "../../../utils/system-config";

  let { mode = "guest", initialConfig = null }: { mode?: "guest" | "admin"; initialConfig?: PublicSystemConfig | null } = $props();
  // The inline bootstrap starts the frame before hydration if this tab wants it.
  const packed = __SHIRINE_PACKED_MASCOT__;
  // Pages redirects the .html URL before starting the frame. Vite serves the file directly.
  const framePath = __SHIRINE_MASCOT_HOST__;
  let mounted = $state(false);
  const initiallyEnabled = untrack(() => isMascotEnabled(initialConfig, mode));
  let enabled = $state(initiallyEnabled);
  let visible = $state(true);
  let started = $state(initiallyEnabled);
  let loaded = $state(false);
  let quality=$state<"auto"|"light"|undefined>();
  let startedAt=0;
  $effect(()=>{
    const version=frameVersion;
    if(!mounted||!visible||!enabled||loaded||failed||model===builtIn||quality!=="auto")return;
    const timer=setTimeout(()=>{if(version===frameVersion&&!loaded&&visible)void changeFrame(builtIn)},9500);
    return ()=>clearTimeout(timer);
  });
  let failed = $state(false);
  let loadProgress = $state(0);
  let stalled = $state(false);
  let frameReady = false;
  let frame: HTMLIFrameElement | undefined = $state();
  let frameVersion = $state(0);
  let model = $state(untrack(() => initialConfig?.live2dModel || builtIn));
  const host = $derived(framePath + (model === builtIn && packed ? "#" + packed : ""));
  let requestedModel = $state(untrack(() => model));
  const usingBackup = $derived(requestedModel !== model);
  let previewState = $state<PreviewState>("pending");
  const { preview, canDrag } = $derived(mascotPresentation(visible, model, loaded, previewState));
  let lang = $state("zh_CN");
  let quotes: string[] = [];
  let quoteLanguage = "";
  let height = $state(360);
  const artwork = $derived(mascotPreview(model));
  const defaultBounds = mascotPreview(builtIn)!.bounds;
  let measured = $state(untrack(() => artwork?.bounds ?? defaultBounds));
  let x = $state(0);
  let y = $state(44);
  let viewport = $state({ width: 1280, height: 800 });
  const scale = $derived(mascotScale(viewport, mode));
  const bounds = $derived(scaledMascotBounds(measured, scale));
  let speech = $state("");
  let speechVisible = $state(false);
  let speechHeight = $state(52);
  let speechTimer: ReturnType<typeof setTimeout>;
  let stopDrag = () => {};
  const width = 280;
  const positionKey = $derived(mascotPositionKey(mode));
  let manuallyPositioned = false;
  // Keep the character above page content, below navigation and account dialogs.
  const layer = $derived(mode === "admin" ? 25 : 45);
  const characterTop = $derived(viewport.height - y - height + bounds.y);
  const canRetry = $derived(!loaded && (failed || stalled));
  const showRecovery = $derived(canRetry || (loaded && usingBackup));
  const actionsTop = $derived(mascotToolbarTop(characterTop, bounds.height, viewport.height, showRecovery) - characterTop + bounds.y);
  const actionsLeft = $derived(x + bounds.x + bounds.width + 50 <= viewport.width
    ? bounds.x + bounds.width : bounds.x - 50);
  const speechWidth = $derived(Math.min(220, viewport.width - 16));
  const speechLeft = $derived(Math.max(8, Math.min(viewport.width - speechWidth - 8, x + bounds.x + bounds.width / 2 - speechWidth / 2)));
  const speechTop = $derived(mascotSpeechTop(characterTop, bounds.height, speechHeight, viewport.height, showRecovery));
  const labels = $derived(lang === "en"
    ? { show: "Show mascot", hide: "Hide mascot", loading: "Loading mascot…", retry: "Retry mascot", move: "Drag mascot", talk: "Talk", top: "Back to top" }
    : lang === "ja"
    ? { show: "看板娘を表示", hide: "看板娘を隠す", loading: "読み込み中…", retry: "再読み込み", move: "看板娘を移動", talk: "話す", top: "トップへ" }
    : lang === "zh_TW"
    ? { show: "顯示看板娘", hide: "收起看板娘", loading: "看板娘載入中…", retry: "重試載入看板娘", move: "拖曳看板娘", talk: "互動", top: "回到頂部" }
    : { show: "显示看板娘", hide: "收起看板娘", loading: "看板娘加载中…", retry: "重试加载看板娘", move: "拖动看板娘", talk: "互动", top: "返回顶部" });

  // The inline script may have finished loading this exact element before
  // hydration. Only set src ourselves for a late start, retry or model switch.
  function attachPreview(image: HTMLImageElement, src: string) {
    $effect(() => {
      if (!mounted || !visible || !enabled || loaded) return;
      if (image.getAttribute("src") !== src) image.src = src;
      if (image.complete) previewState = image.naturalWidth ? "ready" : "error";
    });
  }
  function send(type: string, extra: Record<string, unknown> = {}) {
    frame?.contentWindow?.postMessage({ type, ...extra }, window.location.origin);
  }
  function init() {
    if (!mounted || !enabled || !visible || !frame) return;
    // A user can reveal a previously dismissed model, or enable one after the
    // initial page response. The frame's load event will finish initialization.
    if (!frame.hasAttribute("src")) { frame.src = host; return; }
    send("l2d-init", {
      lang: quoteLanguage || lang, quotes,
      config: {
        model: { path: model }, position: "bottom-left", size: { width, height: 360 },
        transitionDuration: 180, transitionType: "fade", _hideAbout: true,
        menus: { items: [] },
      },
    });
  }
  // A failed frame navigation may never send a ready or error message. Offer
  // manual recovery while keeping any visible preview draggable. A late model
  // can still finish normally without starting another download.
  $effect(() => {
    void loadProgress;
    stalled = false;
    if (!mounted || !enabled || !visible || !started || loaded || failed) return;
    const version = frameVersion;
    const timer = window.setTimeout(() => { if (version === frameVersion && !loaded) stalled = true; }, 18000);
    return () => window.clearTimeout(timer);
  });
  async function retry() {
    if (!enabled || !visible || loaded || !(failed || stalled)) return;
    cancelPendingMascot(model);
    failed = false;
    stalled = false;
    if (previewState === "error") previewState = "pending";
    // Recreate only the iframe. Its renderer script may itself have failed.
    frameReady = false;
    frameVersion++;
    await tick();
    init();
  }
  function resetFrame(path: string) {
    startedAt=performance.now();
    cancelPendingMascot(model);
    stopDrag();
    clearTimeout(speechTimer);
    speech = "";
    speechVisible = loaded = failed = stalled = false;
    model = path;
    height = 360;
    measured = artwork?.bounds ?? defaultBounds;
    previewState = "pending";
    frameReady = false;
    frameVersion++;
    clampPosition();
  }
  async function changeFrame(path: string) {
    resetFrame(path);
    await tick();
    init();
  }
  function clampPosition() {
    viewport = mascotViewport();
    // Wait for the model's measured silhouette before clamping a restored position.
    if (!loaded && !artwork) return;
    ({ x, y } = placeMascot(mode, bounds, height, viewport, manuallyPositioned ? { x, y } : null));
  }
  // Only the two explicit controls may change this tab's visibility choice.
  async function toggle() {
    visible = !visible;
    saveMascotVisibility(mode, visible);
    if (!visible) {
      stopDrag();
      previewState = "pending";
      clearTimeout(speechTimer);
      speechVisible = false;
      // An unfinished iframe can keep megabytes in flight after dismissal.
      // Remove it so its own transfers stop. A painted model can wake instantly.
      if (loaded) send("l2d-pause");
      else {
        started = false;
        resetFrame(requestedModel);
      }
      return;
    }
    started = true;
    await tick();
    if (!visible || !enabled) return;
    if (loaded) send("l2d-wake");
    else if (failed) await retry();
    else init();
  }
  function showSpeech(message: string) {
    speech = message.slice(0, 300);
    speechVisible = true;
    clearTimeout(speechTimer);
    speechTimer = setTimeout(() => { speechVisible = false; }, 3500);
  }
  function talk() {
    if (loaded || (frameReady && !failed)) send("l2d-talk");
    else showSpeech(quotes[Math.floor(Math.random() * quotes.length)] || labels.loading);
  }
  function scrollToTop() {
    const scroller = mode === "admin" ? document.querySelector<HTMLElement>("[data-admin-scroll]") : null;
    (scroller ?? window).scrollTo({ top: 0, behavior: prefersReducedMotion() ? "instant" : "smooth" });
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
    if (event.button !== 0 || !event.isPrimary) return;
    event.preventDefault();
    stopDrag();
    const target = event.currentTarget as HTMLElement;
    target.focus({ preventScroll: true });
    target.setPointerCapture(event.pointerId);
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
      if (moved) savePosition(); else if (visible && e.type === "pointerup") {
        const point = modelPoint(e.clientX, e.clientY);
        if (loaded && point) send("l2d-tap", point);
        talk();
      }
    };
    stopDrag = () => {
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
    if (event.key === "Enter" || event.key === " ") { event.preventDefault(); talk(); return; }
    const moves: Record<string, number[]> = { ArrowLeft: [-10,0], ArrowRight: [10,0], ArrowUp: [0,10], ArrowDown: [0,-10] };
    if (moves[event.key]) { event.preventDefault(); manuallyPositioned = true; x += moves[event.key][0]; y += moves[event.key][1]; clampPosition(); savePosition(); }
  }
  onMount(() => onMascotActivation(connect));
  function connect() {
    let alive = true;
    visible = readMascotVisibility(mode);
    mounted = true;
    const pos = savedMascotPosition(mode);
    if (pos) { manuallyPositioned = true; x = pos.x; y = pos.y; }
    lang = (document.documentElement.dataset.uiLang || document.documentElement.lang).replace("-", "_");
    const layout = mode === "guest" ? document.getElementById("main-layout") : null;
    let placementFrame = 0;
    const reposition = () => {
      if (placementFrame || manuallyPositioned) return;
      placementFrame = requestAnimationFrame(() => {
        placementFrame = 0;
        if (!manuallyPositioned) clampPosition();
      });
    };
    const layoutReady = (event: TransitionEvent) => {
      if (event.target === layout && event.propertyName === "top") reposition();
    };
    layout?.addEventListener("transitionend", layoutReady);
    if (mode === "admin") window.addEventListener(writingBarResize, reposition);
    document.addEventListener("swup:page:view", reposition);
    window.addEventListener(WALLPAPER_MODE_CHANGE_EVENT, reposition);
    clampPosition();
    const applyConfig = async (conf: PublicSystemConfig) => {
      if (!alive) return;
      enabled = isMascotEnabled(conf, mode);
      quality=conf.mascotQuality;
      requestedModel = quality==="light" ? builtIn : conf.live2dModel || builtIn;
      if (requestedModel !== model || !enabled || failed) resetFrame(requestedModel);
      quoteLanguage = conf.live2dLang || "";
      const configuredQuotes = conf.live2dQuotes;
      // Hydrated props may be Svelte proxies; postMessage needs a plain array.
      quotes = Array.isArray(configuredQuotes) ? Array.from(configuredQuotes, String) : typeof configuredQuotes === "string" ? configuredQuotes.split("\n").filter(Boolean) : [];
      started = started || (enabled && visible);
      await tick(); if (started) init();
    };
    let latestRead = 0;
    const refresh = async () => {
      const ticket = ++latestRead;
      const res = await configApi.getSystem();
      if (alive && ticket === latestRead && res.success) await applyConfig(res.data || res.config || {});
    };
    const storage = (e: StorageEvent) => { if (e.key === mascotConfigKey) void refresh(); };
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
      if (e.data?.type === "l2d-ready") { frameReady = true; loadProgress++; init(); }
      if (e.data?.type === "l2d-progress" && !loaded) { frameReady = true; loadProgress++; }
      if (e.data?.type === "l2d-bounds") {
        const b = e.data.bounds;
        if ([b?.x, b?.y, b?.width, b?.height].every(Number.isFinite) && b.width > 0 && b.height > 0) { measured = b; clampPosition(); }
      }
      if(e.data?.type==="l2d-loaded"&&!loaded) window.dispatchEvent(new CustomEvent("shirine:model-ready",{detail:Math.round(performance.now()-startedAt)}));
      if (e.data?.type === "l2d-loaded") { loaded = true; failed = false; height = Math.min(600, Number(e.data.contentHeight) || 400); clampPosition(); }
      if (visible && e.data?.type === "l2d-speech" && typeof e.data.text === "string") {
        showSpeech(e.data.text);
      }
      if (e.data?.type === "l2d-error" && !loaded) {
        // Only a definite error triggers fallback. Slow requests can still
        // finish. Never persist a fallback over the administrator's selection.
        if (model !== builtIn) void changeFrame(builtIn);
        else failed = true;
      }
      if (e.data?.type === "l2d-drag") { manuallyPositioned = true; x += Number(e.data.dx) || 0; y -= Number(e.data.dy) || 0; clampPosition(); }
      if (e.data?.type === "l2d-action" && e.data.action === "scrollToTop") window.scrollTo({ top: 0, behavior: "smooth" });
    };
    const language = (e: Event) => { lang = (e as CustomEvent).detail?.lang || lang; init(); };
    window.addEventListener("message", message);
    window.addEventListener("resize", clampPosition);
    window.addEventListener("shirine-lang-change", language);
    window.addEventListener("shirine-config-updated", refresh);
    window.addEventListener("storage", storage);
    window.addEventListener("pointermove", pointer, { passive: true });
    document.documentElement.addEventListener("pointerleave", pointerExit);
    window.addEventListener("blur", pointerExit);
    if (initialConfig) void applyConfig(initialConfig); else void refresh();
    return () => {
      mounted = false;
      alive = false;
      cancelPendingMascot(model);
      stopDrag();
      clearTimeout(speechTimer);
      cancelAnimationFrame(pointerFrame);
      cancelAnimationFrame(placementFrame);
      layout?.removeEventListener("transitionend", layoutReady);
      window.removeEventListener(writingBarResize, reposition);
      document.removeEventListener("swup:page:view", reposition);
      window.removeEventListener(WALLPAPER_MODE_CHANGE_EVENT, reposition);
      window.removeEventListener("pointermove", pointer);
      document.documentElement.removeEventListener("pointerleave", pointerExit);
      window.removeEventListener("blur", pointerExit);
      window.removeEventListener("message", message);
      window.removeEventListener("resize", clampPosition);
      window.removeEventListener("shirine-lang-change", language);
      window.removeEventListener("shirine-config-updated", refresh);
      window.removeEventListener("storage", storage);
    };
  }
</script>

{#if enabled}
  {#if isMascotSample(model)}
    <span id="shirine-model-credit" lang="en" hidden>{mascotSampleCredit}</span>
  {/if}
  <button type="button" class="mascot-toggle" onclick={toggle} style:z-index={layer + 1}
    aria-expanded={visible} aria-controls={started ? "shirine-mascot" : undefined} aria-label={visible ? labels.hide : labels.show}
    aria-describedby={isMascotSample(model) ? "shirine-model-credit" : undefined}
    title={(visible ? labels.hide : labels.show) + (isMascotSample(model) ? "\n" + mascotSampleCredit : "")}>
    <span aria-hidden="true">✦</span>
  </button>
  {#if started}
    <div id="shirine-mascot" data-mounted={mounted || undefined} data-fallback={usingBackup || undefined} class="mascot" class:mascot-hidden={!visible}
      inert={!visible} style:z-index={layer} style:left={x + "px"} style:bottom={y + "px"} aria-hidden={!visible}>
      {#key frameVersion}
        <iframe bind:this={frame} data-mascot-src={host} data-sample={isMascotSample(model) ? model : undefined}
          data-packed={model === builtIn ? packed : undefined} loading="eager" onload={init} title="Shirine Live2D" tabindex="-1"
          style:transform={"scale(" + scale + ")"} style:transform-origin={measured.x + measured.width / 2 + "px " + (measured.y + measured.height / 2) + "px"}
          style:width={width + "px"} style:height={height + "px"} style:opacity={loaded ? 1 : 0}></iframe>
      {/key}
      {#if preview && artwork}
        {#key artwork.src}
          <img class="mascot-preview" data-preview-src={artwork.src} data-bounds={JSON.stringify(artwork.bounds)}
            use:attachPreview={artwork.src} class:decoded={previewState === "ready"} alt={labels.loading}
            width="280" height="360" fetchpriority="high"
            onload={() => { previewState = "ready"; }} onerror={() => { previewState = "error"; }}
            style:transform={"scale(" + scale + ")"} style:transform-origin={measured.x + measured.width / 2 + "px " + (measured.y + measured.height / 2) + "px"} />
        {/key}
      {:else if !loaded && !failed}
        <p role="status">{labels.loading}</p>
      {/if}
      <!-- Keep the same pointer capture across the switch from preview to canvas.
           An empty or failed image must never intercept the form underneath. -->
      {#if canDrag}
        <button type="button" class="mascot-body" aria-label={labels.move} title={labels.move}
          tabindex={visible ? 0 : -1} onpointerdown={drag} onkeydown={moveWithKeyboard}
          onclick={event => { if (event.detail === 0) talk(); }}
          style:left={bounds.x + "px"} style:top={bounds.y + "px"} style:width={bounds.width + "px"} style:height={bounds.height + "px"}></button>
      {/if}
      {#if canRetry && !canDrag && visible}
        <button type="button" class="mascot-retry" onclick={retry} aria-label={labels.retry} title={labels.retry}>
          <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M20 10a8 8 0 1 0-.6 6M20 4v6h-6" /></svg>
        </button>
      {:else if canDrag}
        <div class="mascot-actions" style:left={actionsLeft + "px"} style:top={actionsTop + "px"}>
          {#if showRecovery}
            <button type="button" class="m3-state-layer mascot-restore" tabindex={visible ? 0 : -1}
              onclick={() => canRetry ? retry() : changeFrame(requestedModel)} aria-label={labels.retry} title={labels.retry}>
              <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M20 10a8 8 0 1 0-.6 6M20 4v6h-6" /></svg>
            </button>
          {/if}
          <button type="button" class="m3-state-layer" tabindex={visible ? 0 : -1} onclick={talk} aria-label={labels.talk} title={labels.talk}><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 3h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H8l-5 4V4a1 1 0 0 1 1-1Z" /></svg></button>
          <button type="button" class="m3-state-layer" tabindex={visible ? 0 : -1} onclick={scrollToTop} aria-label={labels.top} title={labels.top}><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 4h14M12 20V8m-6 6 6-6 6 6" /></svg></button>
          <button type="button" class="m3-state-layer" tabindex={visible ? 0 : -1} onclick={toggle} aria-label={labels.hide} title={labels.hide}><svg aria-hidden="true" viewBox="0 0 24 24"><path d="m6 6 12 12M18 6 6 18" /></svg></button>
        </div>
      {/if}
    </div>
    {#if speech && canDrag}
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
  iframe { border: 0; display: block; pointer-events: none; }
  .mascot-preview { position: absolute; inset: 0; width: 280px; height: 360px; max-width: none; pointer-events: none; }
  .mascot-preview:not(.decoded):not([data-painted]), .mascot:not([data-mounted]) p { visibility: hidden; }
  p { position: absolute; bottom: 10px; padding: 8px; border-radius: 12px; background: var(--surface-container-high); color: var(--on-surface); font-size: 12px; }
  .mascot-body { position: absolute; appearance: none; padding: 0; background: transparent; pointer-events: auto; touch-action: none; cursor: grab; border: 0; outline: none !important; box-shadow: none !important; -webkit-tap-highlight-color: transparent; }
  .mascot-body:active { cursor: grabbing; }
  .mascot-hidden .mascot-body { pointer-events: none; }
  .mascot-actions { position: absolute; width: 50px; padding-inline: 3px; display: flex; flex-direction: column; pointer-events: auto; opacity: 0; visibility: hidden; transition: opacity 300ms ease, visibility 0s 300ms; }
  .mascot:hover .mascot-actions, .mascot:focus-within .mascot-actions { opacity: .9; visibility: visible; transition-delay: 0s; }
  .mascot-retry { position: fixed; left: 46px; bottom: env(safe-area-inset-bottom, 0px); pointer-events: auto; }
  .mascot-actions button, .mascot-retry { width: 44px; height: 44px; display: grid; place-items: center; border: 0; border-radius: 50%; color: var(--on-surface); background: color-mix(in oklab, var(--surface-container-high) 60%, transparent); cursor: pointer; font-size: 20px; }
  .mascot-actions button:last-child { background: transparent; opacity: .6; }
  .mascot-actions svg, .mascot-retry svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
  .mascot-hidden .mascot-actions { visibility: hidden; pointer-events: none; opacity: 0; }
  .mascot-speech { position: fixed; z-index: 90; pointer-events: none; padding: 8px 12px; box-sizing: border-box; border-radius: 12px; background: var(--inverse-surface, #292934); color: var(--inverse-on-surface, #fff); font-size: 12px; line-height: 1.5; text-align: center; overflow-wrap: anywhere; opacity: 0; visibility: hidden; transition: opacity 300ms ease, visibility 0s 300ms; }
  .speech-visible { opacity: 1; visibility: visible; transition-delay: 0s; }
  @media (hover: none) { .mascot-actions { opacity: .6; visibility: visible; } }
  @media (prefers-reduced-motion: reduce) { .mascot, .mascot-toggle, .mascot-actions, .mascot-speech { transition-duration: .01ms; } }
</style>

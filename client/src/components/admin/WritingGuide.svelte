<script module lang="ts">
  import { adminPanel, type PanelStatus } from "@utils/admin-panel.svelte";

  const legacyGuide = adminPanel("LegacyWritingGuide", () => import("./LegacyWritingGuide.svelte"));
</script>

<script lang="ts">
  import { onMount, tick } from "svelte";
  import MarkdownContent from "@components/molecules/MarkdownContent.svelte";
  import { memberContent } from "../../../../shared/member-content";
  import { getAdminText } from "@i18n/adminI18n";
  import { writingExamples } from "@utils/writing-guide";
  import { legacyIndex } from "./legacy-guide-index";

  let { lang, copyToClipboard, moduleStatus }: {
    lang: string;
    copyToClipboard: (value: string) => Promise<void>;
    moduleStatus: PanelStatus;
  } = $props();

  const ui = $derived(getAdminText(lang));
  const text = $derived(ui.syntax);
  const examples = $derived(writingExamples(lang));
  let legacy = $state(false);
  let menuOpen = $state(false);
  let selected = $state("");
  let preview = $state("");
  let outline: HTMLElement;
  const sections = $derived(legacy ? legacyIndex : examples);

  // The guide sits below the admin header and the manual's own intro.
  // Its usable height changes while scrolling into a sticky position.
  onMount(() => {
    const main = outline.closest("main");
    if (!main) return;
    let frame = 0;
    function measure() {
      frame = 0;
      if (!main || !outline.isConnected) return;
      const viewport = window.visualViewport;
      const bottom = Math.min(main.getBoundingClientRect().bottom,
        viewport ? viewport.offsetTop + viewport.height : innerHeight);
      const room = Math.floor(bottom - outline.getBoundingClientRect().top - 12);
      outline.style.setProperty("--guide-room", Math.max(0, room) + "px");
    }
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure); };
    const observer = new ResizeObserver(schedule);
    observer.observe(main);
    observer.observe(outline.closest(".manual")!.querySelector("header")!);
    observer.observe(outline.closest(".manual")!.querySelector(".intro")!);
    main.addEventListener("scroll", schedule, { passive: true });
    window.visualViewport?.addEventListener("resize", schedule);
    measure();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      main.removeEventListener("scroll", schedule);
      window.visualViewport?.removeEventListener("resize", schedule);
    };
  });

  async function toggleMenu() {
    menuOpen = !menuOpen;
    if (!menuOpen) return;
    await tick();
    const main = outline.closest("main");
    if (main && outline.getBoundingClientRect().top > main.getBoundingClientRect().bottom - 220) {
      main.scrollTop += outline.getBoundingClientRect().top - main.getBoundingClientRect().top;
    }
    const selectedRow = outline.querySelector<HTMLElement>('[aria-current]');
    if (selectedRow) selectedRow.parentElement!.scrollTop = selectedRow.offsetTop - 64;
  }

  function setMode(value: boolean) {
    legacy = value;
    menuOpen = false;
    selected = preview = "";
    outline.querySelector("nav")?.scrollTo({ top: 0, behavior: "instant" });
  }

  async function jump(id: string) {
    menuOpen = false;
    selected = id;
    await tick();
    const target = document.getElementById(id);
    const main = target?.closest("main");
    if (!target || !main) return;
    const heading = target.querySelector("h2");
    heading?.setAttribute("tabindex", "-1");
    heading?.focus({ preventScroll: true });
    const gap = outline.querySelector<HTMLButtonElement>(".toggle")?.offsetHeight ? outline.offsetHeight + 24 : 12;
    const top = main.scrollTop + target.getBoundingClientRect().top - main.getBoundingClientRect().top - gap;
    main.scrollTo({ top: Math.max(0, top), behavior: document.documentElement.classList.contains("motion-reduced") || matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  }
</script>

{#snippet contents()}
  <nav aria-label={ui.writing.outline} id="writing-guide-nav">
    {#each sections as item (item.id)}
      <button type="button" class="m3-state-layer" aria-current={selected === item.id ? "location" : undefined}
        onclick={() => jump(item.id)}>{item.label}</button>
    {/each}
  </nav>
{/snippet}

<section class="manual" aria-labelledby="manual-title">
  <header>
    <h1 id="manual-title">{ui.guide}</h1>
    <div class="modes" role="group" aria-label={ui.guide}>
      <button type="button" class="m3-state-layer" aria-pressed={!legacy} onclick={() => setMode(false)}>{text.active}</button>
      <button type="button" class="m3-state-layer" aria-pressed={legacy} onclick={() => setMode(true)}>{text.legacy}</button>
    </div>
  </header>
  <p class="intro">{legacy ? text.legacyHint : text.intro}
    {#if legacy && lang !== "zh_CN"} {text.language}{/if}
  </p>
  <div class="layout">
    <aside class:open={menuOpen} bind:this={outline}>
      <strong>{ui.writing.outline}</strong>
      <button type="button" class="toggle m3-state-layer" aria-expanded={menuOpen} aria-controls="writing-guide-nav"
        onclick={toggleMenu}>
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M8 6h13M8 12h13M8 18h13M3 6h1M3 12h1M3 18h1"/></svg>
        {ui.writing.outline}
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
      </button>
      {@render contents()}
    </aside>

    <div class="sections">
      {#if legacy}
        {#await legacyGuide.open()}
          {@render moduleStatus(ui.guide)}
        {:then { default: LegacyGuide }}
          <div lang="zh-CN"><LegacyGuide {copyToClipboard} /></div>
        {:catch}
          {@render moduleStatus(ui.guide, legacyGuide)}
        {/await}
      {:else}
        {#each examples as item (item.id)}
          <section id={item.id} class="example" aria-labelledby={item.id + "-title"}>
            <div class="row">
              <h2 id={item.id + "-title"}>{item.label}</h2>
              <button type="button" class="copy m3-state-layer" aria-label={ui.assistant.copy + " · " + item.label}
                onclick={() => copyToClipboard(item.source)}>
                <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true"><rect x="8" y="8" width="12" height="13" rx="2"/><path d="M15 5V4q0-2-2-2H5q-2 0-2 2v9q0 2 2 2"/></svg>
                {ui.assistant.copy}
              </button>
            </div>
            {#if item.hint}<p>{item.hint}</p>{/if}
            <pre><code>{item.source}</code></pre>
            <button type="button" class="view m3-state-layer" aria-expanded={preview === item.id}
              onclick={() => preview = preview === item.id ? "" : item.id}>
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>
              {ui.composer.preview}
            </button>
            {#if preview === item.id}
              <div class="result prose dark:prose-invert max-w-none custom-md">
                {#if item.id === "guide-member"}
                  <b>{text.public}</b>
                  <MarkdownContent content={memberContent(item.source, false, false)} />
                  <hr/>
                  <b>{text.member}</b>
                {/if}
                <MarkdownContent content={memberContent(item.source, true)} />
              </div>
            {/if}
          </section>
        {/each}
      {/if}
    </div>
  </div>
</section>

<style>
  .manual { container-type: inline-size; max-width: 76rem; margin-inline: auto; overflow-wrap: anywhere; }
  header, .row, .modes, button { display: flex; align-items: center; gap: .5rem; }
  header, .row { justify-content: space-between; flex-wrap: wrap; }
  h1 { font-size: 1.5rem; font-weight: 720; }
  h2 { font-size: 1.04rem; font-weight: 660; flex: 1; min-width: 7rem; }
  p { font-size: .88rem; line-height: 1.65; color: var(--on-surface-variant); }
  .intro { max-width: 68ch; margin-block: .75rem 1.25rem; }
  button {
    min-height: 44px; padding: .5rem .85rem; border-radius: 1.5rem; font-weight: 560;
    font-size: .85rem; line-height: 1.4; text-align: start; cursor: pointer;
  }
  button:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
  .modes { flex-wrap: wrap; gap: .2rem; padding: .2rem; background: var(--surface-container); border-radius: 1.5rem; }
  .modes [aria-pressed="true"] { background: var(--primary); color: var(--on-primary); }
  .layout { display: grid; grid-template-columns: minmax(0, 1fr); gap: .9rem; align-items: start; }
  .sections { min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: 1.1rem; }
  aside, .example { border: 1px solid var(--outline-variant); border-radius: 1.4rem; background: var(--surface); }
  aside { position: sticky; top: 0; z-index: 3; min-width: 0; box-shadow: 0 3px 8px color-mix(in srgb, var(--on-surface) 6%, transparent); }
  aside strong { display: none; }
  nav { display: none; max-height: min(45dvh, 25rem); overflow-y: auto; overscroll-behavior: contain; padding: .4rem; }
  aside { display: flex; flex-direction: column; max-height: max(6rem, var(--guide-room, 60dvh)); }
  .toggle, aside strong { flex: none; }
  nav { min-height: 0; overscroll-behavior-y: auto; padding-block-end: .7rem; scroll-padding: .65rem; scrollbar-width: thin; }
  .open nav { display: block; }
  .toggle svg:last-child, .view svg { transition: transform var(--m3e-duration-short) var(--m3e-easing-standard); }
  nav button { width: 100%; border-radius: 1rem; padding: .5rem .75rem; }
  nav [aria-current] { color: var(--on-primary-container); background: var(--primary-container); }
  .toggle { width: 100%; }
  svg { fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; flex: none; }
  .toggle svg:last-child { margin-inline-start: auto; }
  .open .toggle svg:last-child { transform: rotate(180deg); }
  .example { min-width: 0; padding: .75rem clamp(.85rem, 3cqi, 1.4rem) .5rem; }
  .example p { margin-block: .5rem; }
  pre { margin-top: .65rem; font-size: .85rem; line-height: 1.65; white-space: pre; overflow-x: auto;
    border-radius: .9rem; padding: 1rem; background: var(--surface-container-low); color: var(--on-surface); }
  .copy { color: var(--on-primary-container); background: var(--primary-container); }
  .view { padding-inline: .5rem; margin-top: .25rem; color: var(--primary); }
  .view[aria-expanded="true"] svg { transform: rotate(90deg); }
  .result { border-top: 1px solid var(--outline-variant); padding: .8rem .25rem; overflow-x: auto; }
  .result :global(img) { max-height: 9rem; width: auto; }
  @container (min-width: 52rem) {
    .layout { grid-template-columns: minmax(0, 1fr) minmax(13rem, 24%); gap: 1.4rem; }
    aside { grid-column: 2; grid-row: 1; top: .5rem; padding: .5rem; }
    .toggle { display: none; }
    aside strong { display: block; padding: .5rem .75rem; }
    nav { display: block; max-height: none; }
    aside { max-height: max(7rem, var(--guide-room, 55dvh)); }
    .sections { grid-column: 1; grid-row: 1; }
  }
</style>

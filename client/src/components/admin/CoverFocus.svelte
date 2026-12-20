<script lang="ts">
  import { getAdminText } from "@i18n/adminI18n";
  import { focusAt, focusStyle } from "../../../../shared/cover-focus";
  let { lang, source, kind, value = $bindable("") }:{
    lang: string; source: string; kind: "post" | "album" | "desktop" | "mobile"; value?: string;
  } = $props();
  const t = $derived(getAdminText(lang).composer);
  const images = $derived(source.split("\n").map(s => s.trim()).filter(s => /^(?:https?:\/\/|\/(?!\/))/.test(s)));
  let index = $state(0);
  let open = $state(false);
  const selected = $derived(images[index] || images[0]);
  const position = $derived(focusStyle(value,"50% 50%"));
  const coords = $derived(position.split(" ").map(n => parseInt(n,10)));
  function pick(event: MouseEvent & {currentTarget: HTMLButtonElement}) {
    if (!event.detail) { value = "50% 50%"; return; }
    const bounds = event.currentTarget.getBoundingClientRect();
    value = focusAt((event.clientX - bounds.left) / bounds.width, (event.clientY - bounds.top) / bounds.height);
  }
  function adjust(event: KeyboardEvent) {
    if (!["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(event.key)) return;
    event.preventDefault();
    const step = event.shiftKey ? 10 : 1;
    value = focusAt((coords[0] + (event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0)) / 100,
      (coords[1] + (event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0)) / 100);
  }
</script>

{#if selected}
  <details class="focus" data-cover-focus={kind} bind:open>
    <summary>{t.focus} · {value || t.focusDefault}</summary>
    {#if open}
      <p>{t.focusHelp}</p>
      {#if images.length > 1}
        <select aria-label={t.focusPreview} bind:value={index}>
          {#each images as _, i}<option value={i}>{i + 1} / {images.length}</option>{/each}
        </select>
        <p>{t.focusCarousel}</p>
      {/if}
      <button type="button" class="pick" aria-label={t.focus + " " + position} onclick={pick} onkeydown={adjust}>
        <img src={selected} alt="" referrerpolicy="no-referrer" draggable="false" />
        <span style:left={coords[0] + "%"} style:top={coords[1] + "%"}></span>
      </button>
      <div class="examples" class:banner={kind === "desktop" || kind === "mobile"}>
        {#each [t.desktopPreview, t.mobilePreview] as label, i}
          <div>
            <img src={selected} alt="" class:fade={kind === "post" && i === 0}
              referrerpolicy="no-referrer" style:object-position={position} />
            <small>{label}</small>
          </div>
        {/each}
      </div>
      <button type="button" class="reset m3-state-layer" disabled={!value} onclick={() => value = ""}>{t.focusReset}</button>
    {/if}
  </details>
{/if}

<style>
  .focus { margin-top: .45rem; min-width: 0; color: var(--on-surface); background: var(--surface-container-low); padding: .35rem .75rem; border-radius: 1rem; }
  summary { color: var(--primary); cursor: pointer; font-size: .85rem; font-weight: 600; padding-block: .6rem; }
  p { color: var(--on-surface-variant); font-size: .8rem; margin-bottom: .55rem; }
  select { min-height: 42px; background: var(--surface); padding: .35rem .75rem; border-radius: .8rem; }
  .pick { display: block; position: relative; width: fit-content; max-width: 100%; margin: .5rem auto; cursor: crosshair; }
  .pick img { display: block; width: auto; max-width: 100%; height: auto; max-height: min(38dvh,22rem); border-radius: .9rem; }
  .pick span { position: absolute; width: 23px; height: 23px; transform: translate(-50%,-50%); border-radius: 50%; border: 3px solid white; background: #0002; box-shadow: 0 0 0 1px #0009, 0 2px 5px #0006; }
  .pick span::before { content: ""; position: absolute; inset: 6px; border-radius: 50%; background: white; box-shadow: 0 0 3px black; }
  .examples { display: grid; grid-template-columns: 1.2fr 1fr; gap: .6rem; align-items: center; text-align: center; }
  .examples img { width: 100%; aspect-ratio: 16/10; object-fit: cover; border-radius: .75rem; }
  .examples :last-child img { aspect-ratio: 1/1; }
  .examples.banner :first-child img { aspect-ratio: 3/1; }
  .examples.banner :last-child img { aspect-ratio: 4/5; }
  .fade { mask-image: linear-gradient(to right, transparent, black 36%); }
  .reset { min-height: 44px; padding: .45rem .8rem; font-weight: 550; color: var(--primary); font-size: .85rem; border-radius: 1.5rem; cursor: pointer; }
  .reset:disabled { opacity: .5; cursor: default; }
</style>

<script lang="ts">
  import { tick } from "svelte";
  import { getMascotText } from "@i18n/adminMascot";
  import { dialogExit, showModalDialog } from "@utils/modal-dialog";
  import {
    defaultMascotLibrary, defaultMascotModel, isMascotSample, mascotLibraryIssue, mascotPath, mascotSampleCredit, type MascotModel,
  } from "../../../../shared/mascot-models";

  type Settings = {
    live2dGuestEnable: boolean; live2dAdminEnable: boolean;
    live2dModel: string; live2dModels: MascotModel[];
    live2dQuotes: string; live2dLang: string;
  };
  let { settings = $bindable(), saved, lang, busy }: {
    settings: Settings; saved: string; lang: string; busy: boolean;
  } = $props();
  const t = $derived(getMascotText(lang));
  const rows = $derived(settings.live2dModels);
  const selected = $derived(settings.live2dModel.trim());
  const active = $derived(rows.findIndex(row => selected && row.url.trim() === selected));
  const presets = defaultMascotLibrary();
  const missing = $derived(presets.filter(item => !rows.some(row => row.url.trim() === item.url)));
  const invalid = $derived(mascotLibraryIssue(rows));
  const previewURL = $derived(mascotPath(selected));
  const isSample = $derived(isMascotSample(selected) || rows.some(row => isMascotSample(row.url)));
  const toggles = ["zh_CN", "zh_TW", "en", "ja"];
  const languageNames = ["简体中文", "繁體中文", "English", "日本語"];
  let library: HTMLDivElement;
  let errorShown = $state(false);
  let editing = $state(-1);
  let fallback = $state(false);
  // A selected row stays selected while its URL is temporarily empty.
  function choose(index: number) {
    editing = index;
    settings.live2dModel = rows[index].url;
  }
  function changeURL(index: number, value: string) {
    const linked = editing < 0 ? active === index : editing === index;
    rows[index].url = value;
    if (linked) choose(index);
  }
  async function add() {
    settings.live2dModels = [...rows, { name: "", url: "" }];
    await tick();
    library?.querySelector<HTMLInputElement>(".model-row:last-child .model-name")?.focus();
  }
  function remove(index: number) {
    const linked = chosen(index);
    if (linked && !window.confirm(t.confirm)) return;
    if (linked) settings.live2dModel = defaultMascotModel;
    editing = -1;
    settings.live2dModels = rows.filter((_, i) => i !== index);
  }
  function chosen(index: number) { return index === (editing < 0 ? active : editing); }
  function duplicate(index: number) {
    const path = rows[index].url.trim();
    return !!path && rows.some((row, i) => index !== i && row.url.trim() === path);
  }
  export function check() {
    errorShown = true;
    if (invalid || !previewURL) {
      void tick().then(() => library?.closest("fieldset")?.querySelector<HTMLInputElement>('[aria-invalid="true"]')?.focus());
      return t[invalid ?? "path"];
    }
    errorShown = false;
    editing = -1;
    return "";
  }

  let preview = $state("");
  let frame: HTMLIFrameElement | undefined = $state();
  let attempt = $state(0);
  let previewStatus = $state<"loaded" | "failed" | "loading" | "slow">("loading");
  const host = import.meta.env.DEV ? "/pio/live2d-host.html" : "/pio/live2d-host";
  const packed = __SHIRINE_PACKED_MASCOT__;
  const packedPreview = $derived(preview === defaultMascotModel && packed ? packed : undefined);
  function openPreview() {
    if (!previewURL) { errorShown = true; return; }
    preview = previewURL;
    attempt++;
    previewStatus = "loading";
  }
  function closePreview() { preview = ""; }
  function init() {
    if (!preview || !frame?.contentWindow) return;
    frame.contentWindow.postMessage({
      type: "l2d-init", lang: settings.live2dLang, quotes: settings.live2dQuotes,
      config: {
        model: { path: preview }, position: "bottom-left", size: { width: 280, height: 360 },
        transitionDuration: 180, transitionType: "fade", _hideAbout: true, menus: { items: [] },
      },
    }, location.origin);
  }
  $effect(() => {
    const mascot = document.getElementById("shirine-mascot");
    const update = () => { fallback = mascot?.hasAttribute("data-fallback") ?? false; };
    update();
    if (!mascot) return;
    const observer = new MutationObserver(update);
    observer.observe(mascot, { attributes: true, attributeFilter: ["data-fallback"] });
    return () => observer.disconnect();
  });
  $effect(() => {
    if (!preview || !frame) return;
    const source = frame;
    const slow = window.setTimeout(() => { if (previewStatus === "loading") previewStatus = "slow"; }, 18000);
    function receive(event: MessageEvent) {
      if (source !== frame || event.origin !== location.origin || event.source !== source.contentWindow) return;
      if (event.data?.type === "l2d-ready") init();
      if (event.data?.type === "l2d-error" && previewStatus !== "loaded") previewStatus = "failed";
      if (event.data?.type === "l2d-bounds") previewStatus = "loaded";
    }
    window.addEventListener("message", receive);
    return () => { clearTimeout(slow); window.removeEventListener("message", receive); };
  });
</script>

<fieldset class="mascot-settings" disabled={busy}>
  <h2><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 10 3 4l6 3a15 15 0 0 1 6 0l6-3-1 6a7 7 0 0 1 1 4c0 4-4 7-9 7s-9-3-9-7a7 7 0 0 1 1-4Z"/><path d="M8 12v2m8-2v2m-5 2h2"/></svg>{t.title} <small>Live2D</small></h2>
  <div class="switches">
    <label><input type="checkbox" bind:checked={settings.live2dGuestEnable} />{t.guest}</label>
    <label><input type="checkbox" bind:checked={settings.live2dAdminEnable} />{t.admin}</label>
    <label>{t.lang}
      <select id="config-system-live2d-lang" bind:value={settings.live2dLang}>
        {#each toggles as code, i}<option value={code}>{languageNames[i]}</option>{/each}
      </select>
    </label>
  </div>
  <div class="manager">
    <div class="heading">
      <h3>{t.library}</h3>
      {#if missing.length}
        <button class="m3-state-layer" type="button" onclick={() => settings.live2dModels = [...rows, ...missing]}>{t.defaults}</button>
      {/if}
      <button class="m3-state-layer" type="button" onclick={add}>
        <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>{t.add}
      </button>
    </div>
    <p>{t.help}</p>
    <div class="library" bind:this={library}>
      {#each rows as model, idx}
        {@const fixed = idx === 0 && model.url === defaultMascotModel}
        {@const marked = chosen(idx)}
        {@const valid = mascotPath(model.url)}
        {@const invalidURL = duplicate(idx) || !valid && (errorShown || !!model.url)}
        <div class="model-row" class:chosen={marked}>
          <label class="select">
            <input type="radio" name="activeLive2dModel" checked={marked} value={idx}
              aria-label={t.choose + " " + (model.name || String(idx + 1))} onchange={() => choose(idx)} />
            <span>{marked ? (selected === saved ? t.current : t.selected) : t.choose}</span>
          </label>
          {#if fixed}
            <strong>NOIR</strong>
            <small>{t.local}</small>
          {:else}
            <input type="text" class="model-name" aria-label={t.modelName + " " + (idx + 1)}
              aria-invalid={errorShown && !model.name.trim()} bind:value={model.name} placeholder={t.modelName} />
            <small>{model.url.startsWith("/") ? t.local : t.remote}</small>
            <input type="text" class="model-path" inputmode="url" spellcheck="false" autocomplete="off" aria-invalid={invalidURL}
              aria-label={t.address + " " + (idx + 1)} value={model.url} oninput={e => changeURL(idx, e.currentTarget.value)}
              placeholder={t.address} />
            <button class="m3-state-layer remove" type="button" aria-label={t.remove + " " + (model.name || String(idx + 1))}
              title={t.remove} onclick={() => remove(idx)}>
              <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 6h16m-11 0V3h6v3m3 0-.8 14H6.8L6 6m4 5v5m4-5v5"/></svg>
            </button>
          {/if}
        </div>
      {/each}
    </div>
    <div class="active-row">
      <label>{t.active}
        <input id="config-system-live2d-model" type="text" inputmode="url" spellcheck="false" autocomplete="off"
          value={settings.live2dModel} oninput={e => { editing = -1; settings.live2dModel = e.currentTarget.value; }}
          aria-invalid={!previewURL && (errorShown || !!selected)} placeholder={defaultMascotModel} />
      </label>
      <button type="button" class="m3-state-layer preview-button" onclick={openPreview} disabled={!previewURL}>
        <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M2 12c5-11 15-11 20 0-5 11-15 11-20 0Z"/><circle cx="12" cy="12" r="3"/></svg>{t.preview}
      </button>
    </div>
    {#if (invalid || !previewURL) && (errorShown || !!selected && !previewURL || invalid === "duplicate")}
      <p class="warning" role="alert">{t[invalid || "path"]}</p>
    {/if}
    {#if fallback && settings.live2dAdminEnable && selected === saved}
      <p class="warning" role="status">{t.restore}</p>
    {/if}
    <p>{t.addressHelp}</p>
    {#if isSample}
      <p class="attribution">Hiyori / Mao © Live2D Inc. ·
        <a href="https://www.live2d.com/en/learn/sample/model-terms/" target="_blank" rel="noopener noreferrer">{t.license}</a>
        <small lang="en">{mascotSampleCredit}</small>
      </p>
    {/if}
  </div>
  <label class="quotes" for="config-system-live2d-quotes">{t.dialogue}
    <textarea id="config-system-live2d-quotes" rows="4" bind:value={settings.live2dQuotes}></textarea>
  </label>
  <p>{t.quoteHelp}</p>
</fieldset>

{#if preview}
  <dialog class="mascot-dialog" use:showModalDialog out:dialogExit closedby="any" aria-labelledby="mascot-preview-title"
    oncancel={event => { event.preventDefault(); closePreview(); }}>
    <div class="heading">
      <h3 id="mascot-preview-title">{active < 0 ? t.preview : rows[active]?.name || t.preview}</h3>
      <button class="m3-state-layer close" type="button" data-dialog-close onclick={closePreview} aria-label={t.close}>
        <svg aria-hidden="true" viewBox="0 0 24 24"><path d="m6 6 12 12M18 6 6 18"/></svg>
      </button>
    </div>
    <div class="stage">
      {#key attempt}
        <iframe bind:this={frame} data-sample={isMascotSample(preview) ? preview : undefined} data-packed={packedPreview} title={t.preview} tabindex="-1"
          class:visible={previewStatus === "loaded"} src={host + (packedPreview ? "#" + packedPreview : "")} onload={init}></iframe>
      {/key}
      {#if previewStatus === "loading"}<div class="spinner" aria-hidden="true"></div>{/if}
    </div>
    <p class:warning={previewStatus === "failed"} data-state={previewStatus} role="status">{t[previewStatus]}</p>
    {#if previewStatus === "failed" || previewStatus === "slow"}
      <button type="button" class="m3-state-layer preview-button" onclick={openPreview}>{t.retry}</button>
    {/if}
  </dialog>
{/if}

<style>
  .mascot-settings, .mascot-dialog {
    min-width: 0; padding: clamp(1rem, 3vw, 1.5rem); color: var(--on-surface);
    background: var(--surface); border: 1px solid var(--outline-variant); border-radius: 1.5rem;
    font-size: .875rem; overflow-wrap: anywhere;
  }
  .mascot-settings { container-type: inline-size; }
  h2, h3, label, .heading, button, .switches, .active-row { display: flex; align-items: center; gap: .55rem; }
  h2 { font-size: 1.125rem; font-weight: 700; }
  h3 { font-weight: 650; margin-inline-end: auto; font-size: 1rem; }
  p, small { font-weight: 400; color: var(--on-surface-variant); font-size: .815rem; line-height: 1.6; }
  small { font-size: .75rem; }
  p.warning { color: var(--error); }
  svg { width: 1.25rem; height: 1.25rem; stroke: currentColor; fill: none; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
  h2 svg, a { color: var(--primary); }
  a { text-decoration: underline; text-underline-offset: .18em; }
  button, .select { cursor: pointer; color: var(--primary); min-height: 44px; font-weight: 600; }
  button { justify-content: center; border-radius: 2rem; padding-inline: .85rem; font-size: .86rem; }
  button:disabled { opacity: .5; cursor: default; }
  .remove, .close { padding-inline: 0; width: 44px; flex-shrink: 0; }
  .remove { color: var(--error); }
  .switches, .heading, .active-row { flex-wrap: wrap; }
  .switches { gap: .375rem 1.25rem; margin-block: .85rem; }
  .switches label { flex-wrap: wrap; min-height: 44px; cursor: pointer; }
  input[type="radio"], input[type="checkbox"] { width: 1.125rem; height: 1.125rem; accent-color: var(--primary); }
  input[type="text"], select, textarea {
    background: var(--surface); color: var(--on-surface); border: 1px solid var(--outline-variant);
    border-radius: .8rem; min-height: 44px; padding: .625rem .75rem; width: 100%; min-width: 0; font: inherit;
  }
  select { width: auto; }
  input[aria-invalid="true"] { border-color: var(--error); }
  :is(button, input, select, textarea):focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
  .manager {
    padding: 1rem; background: var(--surface-container-low); border-radius: 1.2rem;
    display: grid; grid-template-columns: minmax(0, 1fr); gap: .6rem;
  }
  .heading button, .preview-button { background: var(--secondary-container); color: var(--on-secondary-container); }
  .heading .close { background: transparent; color: var(--on-surface); }
  .preview-button { background: var(--primary); color: var(--on-primary); padding-inline: 1.1rem; }
  .library { display: grid; grid-template-columns: minmax(0, 1fr); gap: .55rem; }
  .model-row {
    display: grid; grid-template-columns: 6rem minmax(0, 1fr) 4rem minmax(0, 2.4fr) 44px;
    align-items: center; gap: .5rem; padding: .55rem .8rem; background: var(--surface); border: 1px solid transparent; border-radius: .95rem;
  }
  .chosen { border-color: var(--primary); background: color-mix(in oklab, var(--primary-container) 40%, var(--surface)); }
  .model-row small { text-align: center; }
  .model-row:not(.chosen) .select { color: var(--on-surface-variant); }
  .active-row { align-items: flex-end; margin-block: .375rem; }
  .active-row label, .quotes { flex-direction: column; align-items: stretch; flex: 1 1 15rem; min-width: 0; }
  input.model-path, #config-system-live2d-model { font-family: ui-monospace, monospace; font-size: .8rem; }
  .quotes { margin: 1rem 0 .375rem; }
  textarea { resize: vertical; }
  @container (max-width: 42rem) {
    .model-row { grid-template-columns: auto minmax(0, 1fr) 44px; }
    .model-row small { grid-column: 3; }
    .model-path { grid-column: 1 / 3; }
    .active-row label { flex-basis: 100%; }
  }
  @container (max-width: 28rem) {
    .manager { padding: .75rem; }
    .model-row { padding: .45rem; gap: .35rem; }
    .model-row:not(:first-child) small { display: none; }
    .model-path { grid-column: 1 / -1; }
    .remove { grid-column: 3; grid-row: 1; }
    input[type="text"], input.model-path, #config-system-live2d-model, select, textarea { font-size: 1rem; }
    .heading { gap: .375rem; }
    .heading h3 { flex-basis: 100%; }
    .preview-button { width: 100%; }
  }
  .mascot-dialog {
    margin: auto; width: min(23rem, 94vw); max-height: 94dvh; overflow-y: auto;
    text-align: center; overscroll-behavior: contain;
  }
  .mascot-dialog::backdrop { background: rgb(0 0 0 / .4); }
  .mascot-dialog button.preview-button { margin: 1rem auto 0; }
  .stage { position: relative; display: grid; place-items: center; height: 360px; overflow: hidden; }
  .stage iframe { border: none; width: 280px; height: 360px; max-width: none; opacity: 0; }
  .stage iframe.visible { opacity: 1; }
  .spinner { position: absolute; border-radius: 50%; width: 2rem; height: 2rem; border: .22rem solid var(--surface-variant); border-top-color: var(--primary); animation: spin 1s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }
  @media (prefers-reduced-motion: reduce) { .spinner { animation: none; } }
  @media (max-height: 520px) {
    .mascot-dialog { padding-block: .7rem; }
    .stage { height: 45dvh; }
    .stage iframe { position: absolute; transform: scale(.48); }
  }
</style>

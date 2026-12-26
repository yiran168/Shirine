<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { getAdminText } from "@i18n/adminI18n";
  import { canUploadTo, loadStorageChoices, storageChoices } from "@/services/storage";

  let {
    value = $bindable(""),
    canUpload = $bindable(false),
    onchange,
    label,
    lang,
    uploadOnly = false,
  }: {
    value?: string;
    canUpload?: boolean;
    onchange: () => void;
    label: string;
    lang: string;
    uploadOnly?: boolean;
  } = $props();

  const text = $derived(getAdminText(lang).storagePicker);
  const config = $derived($storageChoices.config);
  const selected = $derived(config?.channels.find(channel => channel.id === value));
  const canRead = $derived(value === "r2" ? config?.r2Available : Boolean(selected));
  const available = $derived(Boolean(config && canUploadTo(config, value)));
  const showSelection = $derived(uploadOnly ? available : canRead);

  onMount(() => { void loadStorageChoices(); });

  $effect(() => {
    canUpload = !$storageChoices.loading && available;
    if (!value && config && !$storageChoices.loading && canUploadTo(config, config.defaultId)) {
      value = config.defaultId;
      untrack(onchange);
    }
  });

  function select(id: string) {
    value = id;
    onchange();
  }
</script>

<div class="storage-picker">
  <label>
    {label}
    <select
      value={showSelection ? value : ""}
      disabled={$storageChoices.loading || !config}
      onchange={event => select(event.currentTarget.value)}
    >
      {#if !showSelection}
        <option value="" disabled>{$storageChoices.loading ? text.loading : text.choose}</option>
      {/if}
      {#if config?.r2Available}<option value="r2">Cloudflare R2</option>{/if}
      {#if config}
        {#each config.channels as channel (channel.id)}
          {@const enabled = canUploadTo(config, channel.id)}
          {#if !uploadOnly || enabled}
            <option value={channel.id}>{channel.name}{enabled ? "" : " · " + text.disabled}</option>
          {/if}
        {/each}
      {/if}
    </select>
  </label>
  {#if $storageChoices.error}
    <span role="alert">{text.failed} <button type="button" onclick={() => loadStorageChoices()}>{text.retry}</button></span>
  {:else if !$storageChoices.loading && !showSelection}
    <span role="status">{config?.r2Available || config?.channels.some(c => c.enabled) ? text.reselect : text.enable}</span>
  {:else if !uploadOnly && canRead && !available}
    <span role="status">{text.readOnly}</span>
  {/if}
</div>

<style>
  .storage-picker, label {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: .5rem;
    min-width: 0;
    max-width: 100%;
    font-size: .8rem;
  }
  .storage-picker { margin-block: .35rem; }
  select {
    min-width: 0;
    max-width: 100%;
    width: 10rem;
    padding: .55rem;
    border: 1px solid var(--outline-variant);
    border-radius: 12px;
    color: inherit;
    background: var(--surface-container);
  }
  span { white-space: normal; color: var(--on-surface-variant); }
  [role="alert"] { color: var(--error); }
  button { color: var(--primary); padding: .3rem; text-decoration: underline; }
  button:focus-visible, select:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
  @media (pointer: coarse), (max-width: 767px) {
    button, select { min-height: 44px; }
    select { font-size: 16px; }
  }
</style>

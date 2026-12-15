<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { canUploadTo, loadStorageChoices, storageChoices } from "@/services/storage";

  let {
    value = $bindable(""),
    canUpload = $bindable(false),
    onchange,
    label = "媒体库位置",
    uploadOnly = false,
  }: {
    value?: string;
    canUpload?: boolean;
    onchange: () => void;
    label?: string;
    uploadOnly?: boolean;
  } = $props();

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
        <option value="" disabled>{$storageChoices.loading ? "读取中…" : "请选择存储桶"}</option>
      {/if}
      {#if config?.r2Available}<option value="r2">Cloudflare R2</option>{/if}
      {#if config}
        {#each config.channels as channel (channel.id)}
          {@const enabled = canUploadTo(config, channel.id)}
          {#if !uploadOnly || enabled}
            <option value={channel.id}>{channel.name}{enabled ? "" : "（停用上传）"}</option>
          {/if}
        {/each}
      {/if}
    </select>
  </label>
  {#if $storageChoices.error}
    <span role="alert">存储桶读取失败 <button type="button" onclick={() => loadStorageChoices()}>重试</button></span>
  {:else if !$storageChoices.loading && !showSelection}
    <span role="status">{config?.r2Available || config?.channels.some(c => c.enabled) ? "请重新选择存储桶" : "请先在系统设置中启用存储桶"}</span>
  {:else if !uploadOnly && canRead && !available}
    <span role="status">此桶已停用上传，仍可管理已有文件。</span>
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

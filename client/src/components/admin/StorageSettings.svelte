<script lang="ts">
  import { onMount } from "svelte";
  import { workspace } from "./workspace-context";
  import { canUploadTo, managedStorage, type StorageChannel } from "@/services/storage";
  const { request, storage: { loadStorageChoices, storageChoices } } = workspace();

  let { ondefaultchange }: { ondefaultchange?: (id: string) => void } = $props();

  const presets = [
    { id: "custom", name: "自定义 S3 兼容存储", endpoint: "https://s3.example.com", region: "us-east-1", pathStyle: true },
    { id: "aws", name: "Amazon S3", endpoint: "https://s3.us-east-1.amazonaws.com", region: "us-east-1", pathStyle: false },
    { id: "r2-s3", name: "Cloudflare R2（S3 API）", endpoint: "https://<account-id>.r2.cloudflarestorage.com", region: "auto", pathStyle: true },
    { id: "b2", name: "Backblaze B2", endpoint: "https://s3.us-west-004.backblazeb2.com", region: "us-west-004", pathStyle: true },
    { id: "spaces", name: "DigitalOcean Spaces", endpoint: "https://nyc3.digitaloceanspaces.com", region: "us-east-1", pathStyle: false },
    { id: "wasabi", name: "Wasabi", endpoint: "https://s3.us-east-1.wasabisys.com", region: "us-east-1", pathStyle: true },
    { id: "minio", name: "MinIO / S3 网关", endpoint: "https://s3.example.com", region: "us-east-1", pathStyle: true },
    { id: "cos", name: "腾讯云 COS（S3 API）", endpoint: "https://cos.ap-guangzhou.myqcloud.com", region: "ap-guangzhou", pathStyle: false },
  ];
  type ChannelForm = StorageChannel & { accessKeyId: string; secretAccessKey: string };
  function blank(): ChannelForm {
    return {
      id: "", name: "", provider: "custom", endpoint: "", bucket: "", region: "us-east-1",
      pathStyle: true, enabled: true, accessKeyId: "", secretAccessKey: "", hasCredentials: false,
    };
  }

  let form = $state(blank());
  let editing = $state(false);
  let defaultId = $state("");
  let message = $state("");
  let failed = $state(false);
  let action = $state("");
  const config = $derived(managedStorage($storageChoices.config) ? $storageChoices.config : null);
  const busy = $derived(Boolean(action) || $storageChoices.loading);
  const validDefault = $derived(config && canUploadTo(config, defaultId));
  const activePreset = $derived(presets.find(preset => preset.id === form.provider) ?? presets[0]);

  onMount(() => { void loadStorageChoices(); });
  $effect(() => {
    if (config) defaultId = config.defaultId;
  });

  function edit(channel?: StorageChannel) {
    message = "";
    editing = Boolean(channel);
    form = channel ? { ...channel, accessKeyId: "", secretAccessKey: "" } : blank();
  }

  function choosePreset(provider: string) {
    const preset = presets.find(item => item.id === provider);
    if (!preset || editing) return;
    form.provider = provider;
    form.region = preset.region;
    form.pathStyle = preset.pathStyle;
    form.endpoint = "";
  }

  async function save(body: { channel: ChannelForm } | { defaultId: string }) {
    if (busy || !config) return;
    message = "";
    failed = false;
    if ("channel" in body && !editing && config.channels.some(c => c.id === form.id)) {
      failed = true;
      message = "此标识已使用。要更新该桶，请先在上方选择「编辑」。";
      return;
    }
    action = "save";
    try {
      const result = await request("/storage", { method: "PUT", body: JSON.stringify(body) });
      if (!result?.success) {
        failed = true;
        message = result?.error || "保存存储设置失败";
        return;
      }
      if ("channel" in body) edit();
      const updated = await loadStorageChoices(true);
      if (!updated) {
        failed = true;
        message = "已保存，但未能刷新存储桶列表。请重新加载后再上传。";
        return;
      }
      if ("defaultId" in body) ondefaultchange?.(updated.defaultId);
      message = "存储设置已保存";
    } finally {
      action = "";
    }
  }

  async function test(id: string, name: string) {
    if (busy) return;
    action = "test";
    failed = false;
    message = "正在测试 " + name + "…";
    try {
      const result = await request(`/storage/${encodeURIComponent(id)}/test`, { method: "POST", body: "{}" });
      failed = !result?.success;
      message = name + " · " + (failed ? result?.error || "连接失败" : result.message || "连接成功");
    } finally {
      action = "";
    }
  }
</script>

<section class="storage-settings" aria-labelledby="storage-settings-title">
  <h2 id="storage-settings-title">媒体存储桶</h2>
  <p>
    在上传时可临时选择其他存储桶。更改默认桶后，已发布的文件仍从原桶读取。
    <a href="https://yiran168.github.io/Shirine/guide/comments-storage.html" target="_blank" rel="noopener noreferrer" data-no-swup>查看接入说明 ↗</a>
  </p>
  {#if $storageChoices.error}
    <p role="alert">{$storageChoices.error}</p>
    <button type="button" onclick={() => loadStorageChoices()}>重新加载</button>
  {:else if $storageChoices.config && !config}
    <p role="alert">当前账号无法管理存储桶，请刷新页面确认权限。</p>
  {:else if !config}
    <p role="status">正在加载存储设置…</p>
  {:else}
    <fieldset disabled={busy}>
      <div class="row">
        <label>默认上传位置
          <select bind:value={defaultId}>
            {#if !validDefault}<option value={defaultId} disabled>请选择可用的存储桶</option>{/if}
            {#if config.r2Available}<option value="r2">Cloudflare R2（Worker 绑定）</option>{/if}
            {#each config.channels as channel (channel.id)}
              {#if canUploadTo(config, channel.id)}<option value={channel.id}>{channel.name}</option>{/if}
            {/each}
          </select>
        </label>
        <button class="primary" type="button" disabled={!validDefault || defaultId === config.defaultId}
          onclick={() => save({defaultId})}>保存默认桶</button>
      </div>
      {#if !config.r2Available}<p>当前环境没有绑定 R2。添加 S3 存储桶后可将其设为默认上传位置。</p>{/if}
      <div class="catalog">
        {#if config.r2Available}
          <div class="channel">
            <div><strong>Cloudflare R2</strong>{#if config.defaultId === "r2"}<span>默认</span>{/if}<small>Worker 绑定</small></div>
            <button type="button" onclick={() => test("r2","Cloudflare R2")}>测试连接</button>
          </div>
        {/if}
        {#each config.channels as channel (channel.id)}
          <div class="channel" class:active={editing && form.id === channel.id}>
            <div>
              <strong>{channel.name}</strong>
              {#if config.defaultId === channel.id}<span>默认</span>{/if}
              {#if !channel.enabled}<span>已停用上传</span>{/if}
              <small>{channel.id} · {channel.bucket} · {channel.region}</small>
            </div>
            <button type="button" onclick={() => test(channel.id,channel.name)}>测试连接</button>
            <button type="button" onclick={() => edit(channel)}>编辑</button>
          </div>
        {/each}
      </div>
      <div class="row">
        <h3>{editing ? "编辑存储桶" : "新增 S3 兼容存储"}</h3>
        {#if editing}<button type="button" onclick={() => edit()}>＋ 新增存储桶</button>{/if}
      </div>
      {#if editing}<p>桶地址固定。要迁移文件，请新增配置并保留旧桶的读取权限。凭据留空会保留已保存的值。</p>{/if}
      <form onsubmit={event => {event.preventDefault(); void save({channel:form});}}>
        <div class="fields">
          <label>服务类型
            <select value={form.provider} disabled={editing} onchange={event => choosePreset(event.currentTarget.value)}>
              {#each presets as preset}<option value={preset.id}>{preset.name}</option>{/each}
            </select>
          </label>
          <label>显示名称<input bind:value={form.name} required maxlength="60" placeholder="例如：博客图片库" /></label>
          <label>固定标识
            <input bind:value={form.id} disabled={editing} required pattern="[a-z0-9\-]+" maxlength="48" placeholder="例如：photos-s3" />
            <small>使用小写字母、数字和连字符，r2 为保留标识。</small>
          </label>
          <label>Bucket 桶名<input bind:value={form.bucket} disabled={editing} required maxlength="63" placeholder="my-blog-images" /></label>
          <label>HTTPS Endpoint<input bind:value={form.endpoint} disabled={editing} required type="url" placeholder={activePreset.endpoint} /></label>
          <label>Region 区域<input bind:value={form.region} disabled={editing} required maxlength="64" placeholder="us-east-1 / auto" /></label>
          <label>Access Key ID
            <input type="password" bind:value={form.accessKeyId} required={!form.hasCredentials} autocomplete="new-password" maxlength="256" placeholder={form.hasCredentials ? "留空保留已保存凭据" : "访问密钥 ID"} />
          </label>
          <label>Secret Access Key
            <input type="password" bind:value={form.secretAccessKey} required={!form.hasCredentials} autocomplete="new-password" maxlength="256" placeholder={form.hasCredentials ? "留空保留已保存凭据" : "访问密钥 Secret"} />
          </label>
        </div>
        <div class="row">
          <label class="check"><input type="checkbox" bind:checked={form.pathStyle} disabled={editing} />使用路径风格（Endpoint/Bucket/Key）</label>
          <label class="check"><input type="checkbox" bind:checked={form.enabled} />允许上传到此桶</label>
        </div>
        <p>使用服务商控制台提供的端点与区域，保持桶私有。密钥需有 ListBucket、GetObject、PutObject、DeleteObject 权限。保存后可在上方测试读取连接。</p>
        <button class="primary" type="submit">{action === "save" ? "正在保存…" : "保存此存储桶"}</button>
      </form>
    </fieldset>
  {/if}
  {#if message}<p role={failed ? "alert" : "status"} class="message">{message}</p>{/if}
</section>

<style>
  .storage-settings {
    min-width: 0;
    padding: 1.5rem;
    border-radius: 24px;
    background: var(--surface);
    border: 1px solid var(--outline-variant);
    overflow-wrap: anywhere;
    font-size: .85rem;
  }
  h2 { font-size: 1.1rem; font-weight: 700; }
  h3 { font-size: 1rem; font-weight: 600; }
  p, small { color: var(--on-surface-variant); font-size: .8rem; line-height: 1.7; }
  p { margin-block: .7rem; }
  small { display: block; }
  a, .message { color: var(--primary); }
  [role="alert"] { color: var(--error); }
  fieldset, label, .channel > div { min-width: 0; }
  .row, .channel, .check { display: flex; align-items: center; flex-wrap: wrap; gap: .75rem; }
  .row { margin-block: 1rem; }
  .fields { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 1rem; align-items: start; }
  label { display: grid; gap: .4rem; max-width: 100%; }
  .check { gap: .5rem; min-height: 44px; }
  input[type="checkbox"] { accent-color: var(--primary); }
  input:not([type="checkbox"]), select {
    padding: .65rem;
    border-radius: 12px;
    background: var(--surface-container-low);
    border: 1px solid var(--outline-variant);
    color: inherit;
    min-width: 0;
    max-width: 100%;
    min-height: 44px;
  }
  .catalog { display: grid; gap: .5rem; }
  .channel { border-radius: 16px; background: var(--surface-container-low); padding: .8rem; gap: .5rem; }
  .channel > div { flex: 1 1 12rem; }
  .channel.active { box-shadow: inset 0 0 0 1px var(--primary); }
  .channel span { margin-left: .5rem; font-size: .75rem; color: var(--primary); }
  button {
    min-height: 44px;
    padding: .6rem 1rem;
    border-radius: 14px;
    background: var(--surface-container-high);
    color: var(--primary);
  }
  .primary { background: var(--primary); color: var(--on-primary); }
  button:disabled, input:disabled, select:disabled { opacity: .55; }
  button:focus-visible, input:focus-visible, select:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
  @media(max-width:600px) {
    .fields { grid-template-columns: minmax(0,1fr); }
    .storage-settings { padding: 1rem; }
  }
</style>

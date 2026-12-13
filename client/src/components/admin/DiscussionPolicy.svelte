<script lang="ts">
  import { request } from "@/services/api";

  type Policy = "public" | "login_required" | "off";

  let { target, initialPolicy, onsaved }: {
    target: string;
    initialPolicy?: Policy;
    onsaved?: (policy: Policy) => void;
  } = $props();

  let policy = $state<Policy>("public");
  let busy = $state(false);
  let error = $state("");
  let loaded = $state(false);
  let saved = $state(false);
  let revision = 0;

  async function load(key: string, current?: Policy) {
    const attempt = ++revision;
    error = "";
    saved = false;
    loaded = !!current;
    busy = !current;
    if (current) {
      policy = current;
      return;
    }
    const result = await request(`/discussions/${encodeURIComponent(key)}/policy`);
    if (attempt !== revision) return;
    busy = false;
    if (!result.success) {
      error = result.error || "评论设置加载失败";
      return;
    }
    policy = result.policy;
    loaded = true;
  }

  $effect(() => {
    void load(target, initialPolicy);
    return () => { revision++; };
  });

  async function save() {
    if (!loaded || busy) return;
    const attempt = ++revision;
    busy = true;
    error = "";
    saved = false;
    const result = await request(`/discussions/${encodeURIComponent(target)}/policy`, {
      method: "PUT",
      body: JSON.stringify({ policy }),
    });
    if (attempt !== revision) return;
    busy = false;
    if (!result.success) {
      error = result.error || "保存失败";
      return;
    }
    saved = true;
    onsaved?.(policy);
  }
</script>

<div class="policy">
  <label>评论权限
    <select bind:value={policy} disabled={!loaded || busy} onchange={() => { saved = false; error = ""; }}>
      <option value="public">所有访客可评论</option>
      <option value="login_required">登录后可评论</option>
      <option value="off">关闭评论</option>
    </select>
  </label>
  {#if error && !loaded}
    <button type="button" class="m3-state-layer" onclick={() => load(target)}>重试</button>
  {:else}
    <button type="button" class="m3-state-layer" disabled={!loaded || busy} onclick={save}>保存评论设置</button>
  {/if}
  {#if error}<span role="alert">{error}</span>
  {:else if busy}<span role="status">{loaded ? "保存中…" : "读取中…"}</span>
  {:else if saved}<span role="status">评论设置已保存</span>{/if}
</div>

<style>
  .policy {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: .7rem;
    padding: 1rem;
    border: 1px solid var(--outline-variant);
    border-radius: 16px;
    font-size: .85rem;
    margin-block: 1rem;
  }
  label { display: flex; flex-wrap: wrap; gap: .5rem; align-items: center; }
  select, button {
    min-height: 44px;
    padding: .6rem;
    border-radius: 10px;
    background: var(--surface-container);
    color: var(--on-surface);
  }
  button { color: var(--primary); }
  button:disabled { opacity: .5; }
  [role="alert"] { color: var(--error); }
</style>

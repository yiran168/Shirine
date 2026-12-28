<script lang="ts">
  import { getAdminText } from "@i18n/adminI18n";
  import { workspace } from "./workspace-context";
  const { request } = workspace();

  type Policy = "public" | "login_required" | "off";

  let { target, initialPolicy, onsaved, lang = "zh_CN" }: {
    lang?: string;
    target: string;
    initialPolicy?: Policy;
    onsaved?: (policy: Policy) => void;
  } = $props();

  const tr = $derived(getAdminText(lang).inbox);
  let policy = $state<Policy>("public");
  let busy = $state(false);
  let error = $state("");
  let loaded = $state(false);
  let saved = $state(false);
  let revision = 0;

  let reading: AbortController | undefined;
  async function load(key: string, current?: Policy) {
    const attempt = ++revision;
    error = "";
    saved = false;
    reading?.abort();
    loaded = !!current;
    busy = !current;
    if (current) {
      policy = current;
      return;
    }
    reading = new AbortController();
    const result = await request(`/discussions/${encodeURIComponent(key)}/policy`, { signal: reading.signal });
    if (attempt !== revision) return;
    busy = false;
    if (!result.success) {
      error = result.error || tr.failed;
      return;
    }
    policy = result.policy;
    loaded = true;
  }

  $effect(() => {
    void load(target, initialPolicy);
    return () => { revision++; reading?.abort(); };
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
      error = result.error || tr.failed;
      return;
    }
    saved = true;
    onsaved?.(policy);
  }
</script>

<div class="policy">
  <label>{tr.permissions}
    <select bind:value={policy} disabled={!loaded || busy} onchange={() => { saved = false; error = ""; }}>
      <option value="public">{tr.public}</option>
      <option value="login_required">{tr.login_required}</option>
      <option value="off">{tr.off}</option>
    </select>
  </label>
  {#if error && !loaded}
    <button type="button" class="m3-state-layer" onclick={() => load(target)}>{tr.refresh}</button>
  {:else}
    <button type="button" class="m3-state-layer" disabled={!loaded || busy} onclick={save}>{tr.savePolicy}</button>
  {/if}
  {#if error}<span role="alert">{error}</span>
  {:else if busy}<span role="status">{tr.loading}</span>
  {:else if saved}<span role="status">{tr.policySaved}</span>{/if}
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

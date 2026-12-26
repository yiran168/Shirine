<script lang="ts">
  import DeliveryLog from "./DeliveryLog.svelte";
  import { onMount } from "svelte";
  import { request } from "@/services/api";
  import { getAdminText } from "@i18n/adminI18n";
  import { getUserMenuText } from "@i18n/userMenu";
  let { lang }: { lang: string } = $props();
  const t = $derived(getAdminText(lang).composer);
  const ui = $derived(getUserMenuText(lang));
  let busy = $state(false);
  let loaded = $state(false);
  let error = $state("");
  let saved = $state(false);
  let configured = $state(false), signed = $state(false);
  let hook = $state(""), secret = $state("");
  let comments = $state(false), friends = $state(false);
  let clear = $state(false), clearSecret = $state(false);
  const path = "/notifications/bot";
  async function load() {
    busy = true;
    error = "";
    const res = await request(path);
    if (res.success) {
      configured = res.configured; signed = res.signed;
      comments = res.comments; friends = res.friends;
      hook = secret = ""; clear = clearSecret = false;
      loaded = true;
    } else error = ui.networkError;
    busy = false;
  }
  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy || !loaded) return;
    busy = true;
    error = "";
    saved = false;
    const result = await request(path, { method: "PUT", body: JSON.stringify({
      hook: hook.trim(), secret: secret.trim(), comments: !clear && comments, friends: !clear && friends, clear, clearSecret,
    }) });
    if (!result.success) { busy = false; error = result.error || ui.networkError; return; }
    await load();
    saved = !error;
  }
  onMount(() => { void load(); });
</script>

<section class="p-5 sm:p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm" data-notify-settings>
  <h2 class="text-lg font-bold mb-2">{t.bot}</h2>
  <p>{t.botHelp}</p>
  {#if error}<p role="alert">{error}</p>{/if}
  {#if saved}<p role="status">{ui.savedMail}</p>{/if}
  {#if loaded}
    <form onsubmit={submit} oninput={() => saved = false}>
      <fieldset disabled={busy}>
        <label><input type="checkbox" bind:checked={comments} disabled={clear} />{ui.commentMail}</label>
        <label><input type="checkbox" bind:checked={friends} disabled={clear} />{ui.friendMail}</label>
        <label class="field">Webhook<input type="password" autocomplete="off" bind:value={hook} disabled={clear}
          placeholder={configured ? t.botStored : "https://open.feishu.cn/open-apis/bot/v2/hook/…"} /></label>
        <label class="field">{t.botKey}<input type="password" autocomplete="new-password" bind:value={secret}
          disabled={clear || clearSecret} placeholder={signed ? t.botStored : ""} /></label>
        {#if signed}<label><input type="checkbox" bind:checked={clearSecret} disabled={clear} />{t.botClearSecret}</label>{/if}
        {#if configured}<label><input type="checkbox" bind:checked={clear} />{t.botClear}</label>{/if}
        <button type="submit" class="m3-state-layer">{busy ? ui.busy : ui.saveMail}</button>
      </fieldset>
    </form>
  {:else if !busy}<button type="button" onclick={load}>{ui.retry}</button>{/if}
  <DeliveryLog {lang}/>
</section>

<style>
  p { font-size: .85rem; color: var(--on-surface-variant); line-height: 1.6; }
  [role=alert] { color: var(--error); }
  [role=status] { color: var(--primary); }
  label { display: flex; align-items: center; gap: .6rem; min-height: 44px; font-size: .9rem; cursor: pointer; }
  .field { align-items: stretch; flex-direction: column; margin-block: .55rem; }
  input[type=checkbox] { accent-color: var(--primary); width: 1.15rem; height: 1.15rem; }
  input[type=password] { padding: .7rem 1rem; min-width: 0; border: 1px solid var(--outline-variant); border-radius: .9rem; }
  button { padding: .65rem 1.25rem; min-height: 44px; border-radius: 2rem; font-size: .9rem; font-weight: 600; background: var(--primary); color: var(--on-primary); cursor: pointer; margin-top: .65rem; }
</style>

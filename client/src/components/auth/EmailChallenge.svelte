<script lang="ts">
  import { onDestroy } from "svelte";
  import { getCurrentLang } from "@i18n/translation";
  import { getUserMenuText } from "@i18n/userMenu";
  import { emailApi } from "../../services/email";
  import TurnstileGate from "./TurnstileGate.svelte";

  let { userId, ondone, oncancel }: {
    userId?: number; ondone: () => void; oncancel: () => void;
  } = $props();
  const t = getUserMenuText(getCurrentLang());
  const purpose = $derived(userId ? "verify" : "reset");
  let token = $state("");
  let ready = $state(false);
  let refresh = $state(0);
  let email = $state("");
  let challengeId = $state("");
  let code = $state("");
  let password = $state("");
  let repeat = $state("");
  let error = $state("");
  let busy = $state(false);
  let remaining = $state(0);
  let timer: ReturnType<typeof setInterval> | undefined;
  let active = true;
  onDestroy(() => { active = false; clearInterval(timer); });

  function resetGate() { ready = false; refresh++; }
  function details() { return { purpose, expectedUserId: userId, email: userId ? undefined : email.trim(), turnstileToken: token } as const; }
  async function send() {
    if (!ready || busy || remaining) return;
    busy = true;
    error = "";
    try {
      const result = await emailApi.requestCode(details());
      if (!active) return;
      code = "";
      challengeId = result.challengeId;
      const until = Date.now() + result.retryAfter * 1000;
      remaining = result.retryAfter;
      clearInterval(timer);
      timer = setInterval(() => {
        remaining = Math.max(0, Math.ceil((until - Date.now()) / 1000));
        if (!remaining) clearInterval(timer);
      }, 1000);
    } catch (e) { error = e instanceof Error ? e.message : t.networkError; }
    finally { busy = false; resetGate(); }
  }
  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (!challengeId) return send();
    if (busy || !ready) return;
    if (!userId && password !== repeat) { error = t.passwordMismatch; return; }
    busy = true;
    error = "";
    try {
      await emailApi.confirmCode({ ...details(), challengeId, code, newPassword: userId ? undefined : password });
      if (active) ondone();
    } catch (e) { error = e instanceof Error ? e.message : t.securityFailed; }
    finally { busy = false; resetGate(); }
  }
</script>

<form data-account-challenge={purpose} onsubmit={submit}>
  {#if !userId}
    <p>{t.resetHint}</p>
    <label>{t.email}<input type="email" autocomplete="email" required maxlength="254" disabled={busy}
      bind:value={email} oninput={() => { challengeId = ""; code = ""; error = ""; }} /></label>
  {/if}
  {#if challengeId}
    <p role="status">{t.requestHint}</p>
    <label>{t.emailCode}<input inputmode="numeric" autocomplete="one-time-code" required maxlength="6" pattern={"[0-9]{6}"}
      placeholder={t.sixDigits} bind:value={code} /></label>
    {#if !userId}
      <label>{t.passwordNext}<input type="password" autocomplete="new-password" required minlength="6" maxlength="128"
        placeholder={t.newPassword} bind:value={password} /></label>
      <label>{t.passwordRepeat}<input type="password" autocomplete="new-password" required minlength="6" maxlength="128" bind:value={repeat} /></label>
    {/if}
  {/if}
  <TurnstileGate scope="recovery" bind:token bind:ready refreshKey={refresh} />
  {#if error}<p role="alert">{error}</p>{/if}
  {#if challengeId}
    <button type="submit" class="main" disabled={busy || !ready || code.length !== 6}>{busy ? t.busy : userId ? t.verifyEmail : t.resetAction}</button>
    <button type="button" disabled={busy || !ready || remaining > 0} onclick={send}>
      {remaining ? t.resend.replace("{seconds}", String(remaining)) : t.sendCode}
    </button>
  {:else}
    <button type="submit" class="main" disabled={busy || !ready || remaining > 0}>
      {remaining ? t.resend.replace("{seconds}", String(remaining)) : busy ? t.sending : t.sendCode}
    </button>
  {/if}
  <button type="button" disabled={busy} onclick={oncancel}>{userId ? t.cancel : t.backLogin}</button>
</form>

<style>
  form { display: grid; grid-template-columns: minmax(0, 1fr); gap: .65rem; font-size: .86rem; }
  label { display: grid; gap: .25rem; font-weight: 600; }
  input, button { min-width: 0; min-height: 44px; border-radius: .95rem; padding: .55rem .9rem; }
  input { font-size: 1rem; background: var(--surface-container); border: 1px solid var(--outline-variant); font-weight: 400; }
  button { cursor: pointer; color: var(--primary); font-weight: 600; }
  button:disabled { opacity: .5; cursor: default; }
  .main { background: var(--primary); color: var(--on-primary); }
  p { color: var(--on-surface-variant); font-size: .82rem; line-height: 1.6; }
  [role="alert"] { color: var(--error); }
  form :global(.turnstile-gate:empty) { display: none; }
</style>

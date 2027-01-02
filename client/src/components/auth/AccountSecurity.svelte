<script lang="ts">
  import { getCurrentLang } from "@i18n/translation";
  import { getUserMenuText } from "@i18n/userMenu";
  import { authStore } from "../../stores/auth";
  import { userApi, request } from "../../services/api";
  import { emailApi, type AccountSecurity } from "../../services/email";
  import EmailChallenge from "./EmailChallenge.svelte";

  let { userId }: { userId: number } = $props();
  const t = getUserMenuText(getCurrentLang());
  let open = $state(false);
  let account = $state.raw<AccountSecurity>();
  let mode = $state<"home" | "password" | "verify" | "logout">("home");
  let busy = $state(false);
  let error = $state("");
  let message = $state("");
  let prefs = $state({ manager: false, replies: false, comments: false, friends: false });
  let prefsReady = $state(false);
  async function subscribe() {
    if (busy || !prefsReady) return;
    busy = true;
    error = message = "";
    try {
      const result = await request("/notifications", { method: "PUT", body: JSON.stringify({ ...prefs, userId }) });
      if (result.success) message = t.savedMail;
      else error = t.securityFailed;
    } finally { busy = false; }
  }
  let old = $state("");
  let password = $state("");
  let repeat = $state("");

  function show(next: typeof mode) {
    mode = next;
    old = password = repeat = message = error = "";
  }
  async function load() {
    busy = true;
    error = "";
    try {
      const result = await emailApi.security();
      if (result.userId !== userId) throw new Error();
      account = result;
      prefsReady = false;
      if (result.canNotify) {
        const data = await request("/notifications");
        if (!data.success || data.userId !== userId) throw new Error();
        prefs = { manager: data.manager, replies: data.replies, comments: data.comments, friends: data.friends };
        prefsReady = true;
      }
    } catch { error = t.networkError; }
    finally { busy = false; }
  }
  function toggle() {
    if (busy) return;
    show("home");
    open = !open;
    if (open) void load();
  }
  async function change(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    if (password !== repeat) { error = t.passwordMismatch; return; }
    busy = true;
    error = "";
    try {
      const result = await userApi.updateProfile({ expectedUserId: userId, oldPassword: old, newPassword: password });
      if (!result.success || result.user?.id !== userId) { error = t.securityFailed; return; }
      show("home");
      message = t.changedPassword;
      authStore.profileUpdated();
    } catch { error = t.networkError; }
    finally { busy = false; }
  }
  async function signOut() {
    if (busy) return;
    busy = true;
    try { await authStore.logoutAll(); }
    catch { error = t.securityFailed; }
    finally { busy = false; }
  }
</script>

<section data-account-security>
  <button type="button" class="trigger" aria-expanded={open} onclick={toggle} disabled={busy}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 4 6v5q0 6.5 8 10 8-3.5 8-10V6ZM8.5 12l2.3 2.3 4.9-5"/></svg>
    {t.security}
    <svg viewBox="0 0 24 24" class:open aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
  </button>
  {#if open}
    <div class="panel">
      {#if mode === "logout"}
        <p>{t.logoutWarning}</p>
        <button type="button" class="warn" onclick={signOut} disabled={busy}>{t.logoutAll}</button>
      {:else if mode === "verify"}
        <EmailChallenge {userId} oncancel={() => show("home")} ondone={() => { show("home"); void load(); }} />
      {:else if mode === "password"}
        <form onsubmit={change}>
          <label>{t.oldPassword}<input type="password" autocomplete="current-password" required maxlength="128" bind:value={old} /></label>
          <label>{t.passwordNext}<input type="password" autocomplete="new-password" required minlength="6" maxlength="128" placeholder={t.newPassword} bind:value={password} /></label>
          <label>{t.passwordRepeat}<input type="password" autocomplete="new-password" required minlength="6" maxlength="128" bind:value={repeat} /></label>
          <button type="submit" class="main" disabled={busy}>{busy ? t.busy : t.changePassword}</button>
        </form>
      {:else}
        {#if account}
          {#await import("./DeviceGuard.svelte") then { default: Guard }}<Guard />{/await}
          {#if account.maskedEmail}
            <p dir="auto">{account.maskedEmail} · {account.verified ? t.verified : t.unverified}</p>
            {#if account.canVerify}<button type="button" disabled={busy} onclick={() => show("verify")}>{t.verifyEmail}</button>{/if}
          {/if}
          {#if prefsReady}
            <fieldset disabled={busy} class="subscriptions">
              <legend>{t.subscriptions}</legend>
              <label><input type="checkbox" bind:checked={prefs.replies} />{t.replyMail}</label>
              {#if prefs.manager}
                <label><input type="checkbox" bind:checked={prefs.comments} />{t.commentMail}</label>
                <label><input type="checkbox" bind:checked={prefs.friends} />{t.friendMail}</label>
              {/if}
              <button type="button" onclick={subscribe}>{t.saveMail}</button>
            </fieldset>
          {/if}
          {#if account.canChangePassword}
            <button type="button" disabled={busy} onclick={() => show("password")}>{t.changePassword}</button>
          {:else}<p>{t.externalPassword}</p>{/if}
        {:else if busy}<p>{t.loadingPanel}</p>
        {:else}<button type="button" onclick={load}>{t.retry}</button>{/if}
        <button type="button" disabled={busy} onclick={() => show("logout")}>{t.logoutAll}</button>
      {/if}
      {#if error}<p role="alert">{error}</p>{/if}
      {#if message}<p role="status">{message}</p>{/if}
      {#if mode === "password" || mode === "logout"}
        <button type="button" onclick={() => show("home")} disabled={busy}>{t.cancel}</button>
      {/if}
    </div>
  {/if}
</section>

<style>
  section { flex-shrink: 0; margin-bottom: .8rem; font-size: .88rem; border-radius: 1.1rem; background: var(--surface-container-low); }
  button { display: flex; justify-content: center; align-items: center; color: var(--primary); min-height: 44px; padding: .45rem .9rem; border-radius: 1.2rem; font-weight: 600; cursor: pointer; }
  button:disabled { opacity: .5; cursor: default; }
  button:hover { background: var(--surface-container-highest); }
  .trigger { width: 100%; gap: .6rem; color: var(--on-surface); }
  svg { width: 1.22rem; height: 1.22rem; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linejoin: round; stroke-linecap: round; }
  svg:last-child { margin-inline-start: auto; }
  svg.open { transform: rotate(180deg); }
  form, label, .panel { display: grid; grid-template-columns: minmax(0,1fr); gap: .4rem; }
  .panel { padding: .5rem 1rem 1rem; }
  input { border: 1px solid var(--outline-variant); border-radius: .85rem; padding: .6rem .75rem; min-width: 0; min-height: 44px; font-size: 1rem; background: var(--surface); }
  .subscriptions { margin: .55rem 0; border: 1px solid var(--outline-variant); padding: .4rem .65rem; border-radius: .95rem; }
  legend { font-weight: 600; padding-inline: .35rem; }
  .subscriptions label { display: flex; align-items: center; min-height: 44px; cursor: pointer; }
  input[type=checkbox] { accent-color: var(--primary); width: 1.15rem; height: 1.15rem; min-height: 0; }
  p { font-size: .82rem; color: var(--on-surface-variant); overflow-wrap: anywhere; }
  .warn, [role="alert"] { color: var(--error); }
  button.main { background: var(--primary); color: var(--on-primary); }
</style>

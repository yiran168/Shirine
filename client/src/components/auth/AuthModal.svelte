<script lang="ts">
  import { getCurrentLang } from "@i18n/translation";
  import { getUserMenuText } from "@i18n/userMenu";
  import { dialogExit, showModalDialog } from "@utils/modal-dialog";
  import { panelChange } from "@utils/motion";
  import { fitAuthViewport } from "@utils/auth-viewport";
  import { loginFields } from "@utils/login-form";
  import { RegistrationReceipts } from "@utils/registration-receipts";
  import TurnstileGate from "./TurnstileGate.svelte";
  import EmailChallenge from "./EmailChallenge.svelte";
  import { emailApi } from "../../services/email";
  import OAuthButtons from "./OAuthButtons.svelte";
  import RegistrationVerification from "./RegistrationVerification.svelte";
  import { smsApi } from "../../services/sms";
  import { authStore } from "../../stores/auth";
  import { authApi } from "../../services/api";

  import { legalHrefs, type LegalLinks } from "../../../../shared/legal-pages";
  import { normalizePermissionLang } from "@i18n/permission";
  const language = normalizePermissionLang(getCurrentLang());
  const t = getUserMenuText(language);
  let legal = $state.raw<LegalLinks>();
  const policies = $derived(legalHrefs(legal,language));
  const receipts = new RegistrationReceipts();
  let username = $state("");
  let email = $state("");
  let password = $state("");
  let nickname = $state("");
  let loading = $state(false);
  let oauthBusy = $state(false);
  let phone = $state("");
  let code = $state("");
  let challengeId = $state("");
  let codeBusy = $state(false);
  let codeReady = $state(false);
  const busy = $derived(loading || oauthBusy || codeBusy);
  let registrationMethod = $state<"email" | "phone">("email");
  let recovery = $state(false);
  let recovered = $state(false);
  let recoverable = $state(false);
  $effect(() => {
    if (!authStore.authModalOpen || authStore.authModalTab !== "login") return;
    let active = true;
    recoverable = false;
    void emailApi.config().then(data => { if (active) recoverable = data.recoveryEnabled === true; }).catch(() => {});
    return () => { active = false; };
  });
  function recover(open: boolean, done = false) {
    password = errorMsg = turnstileToken = "";
    verificationReady = false;
    recovered = done;
    recovery = open;
    scrollPanel.scrollTop = 0;
  }
  let phoneAvailable = $state(false);
  let countries = $state<string[]>([]);
  $effect(() => {
    if (!authStore.authModalOpen || authStore.authModalTab !== "register") return;
    let active = true;
    void smsApi.config().then(config => {
      if (!active) return;
      countries = config.countries;
      phoneAvailable = config.enabled;
      if (!config.enabled) registrationMethod = "email";
    }).catch(() => {
      if (active) { phoneAvailable = false; registrationMethod = "email"; }
    });
    return () => { active = false; };
  });
  let errorMsg = $state("");
  let scrollPanel = $state<HTMLDivElement>()!;

  $effect(() => {
    // A rejected registration may be several screens below the alert.
    if (errorMsg && scrollPanel) scrollPanel.scrollTop = 0;
  });

  let turnstileToken = $state("");
  let verificationReady = $state(false);
  let verificationReset = $state(0);
  function resetTurnstile() { verificationReset++; }

  function dismiss() {
    authStore.closeAuthModal();
    resetForm();
  }

  function applyRegistrationSetting(enabled: boolean, links?: LegalLinks) {
    legal = links;
    authStore.registrationEnabled = enabled;
    if (!enabled && authStore.authModalTab === "register") {
      authStore.authModalTab = "login";
      password = "";
      registrationMethod = "email";
      errorMsg = t.registrationClosed;
    }
  }

  function selectTab(tab: "login" | "register") {
    if (busy || authStore.authModalTab === tab || (tab === "register" && !authStore.registrationEnabled)) return;
    password = "";
    errorMsg = "";
    registrationMethod = "email";
    recovered = false;
    authStore.authModalTab = tab;
    scrollPanel.scrollTop = 0;
  }

  async function handleSubmit(e: SubmitEvent & { currentTarget: HTMLFormElement }) {
    e.preventDefault();
    if (busy) return;
    if (!verificationReady) { errorMsg = t.captcha; return; }
    if (authStore.authModalTab === "register" && !codeReady) { errorMsg = t.codeRequired; return; }
    loading = true;
    errorMsg = "";

    try {
      if (authStore.authModalTab === "login") {
        const res = await authApi.login({
          ...loginFields(e.currentTarget),
          turnstileToken: turnstileToken || undefined,
        });

        if (res.success && res.user) {
          authStore.setUser(res.user);
          dismiss();
        } else {
          errorMsg = res.httpStatus === 401 ? t.loginFailed : res.error || t.loginFailed;
          resetTurnstile();
        }
      } else {
        const res = await authApi.register({
          username: username.trim(),
          email: registrationMethod === "email" ? email.trim() : undefined,
          password,
          nickname: nickname.trim() || undefined,
          registrationMethod,
          ...(registrationMethod === "phone"
            ? { phone, smsCode: code, smsChallengeId: challengeId }
            : { emailCode: code, emailChallengeId: challengeId }),
          turnstileToken: turnstileToken || undefined,
        });

        if (res.success && res.user) {
          authStore.setUser(res.user);
          dismiss();
        } else {
          if (res.code === "REGISTRATION_CLOSED") applyRegistrationSetting(false);
          else errorMsg = res.error || t.signupFailed;
          resetTurnstile();
        }
      }
    } catch (err: any) {
      errorMsg = err.message || t.networkError;
      resetTurnstile();
    } finally {
      loading = false;
    }
  }

  function resetForm() {
    recovery = recovered = false;
    legal = undefined;
    username = "";
    email = "";
    password = "";
    nickname = "";
    phone = ""; code = ""; challengeId = ""; codeBusy = false; codeReady = false;
    registrationMethod = "email";
    errorMsg = "";
    verificationReady = false;
    turnstileToken = "";
    phoneAvailable = false;
  }
</script>

{#if authStore.authModalOpen}
  <dialog use:showModalDialog out:dialogExit use:fitAuthViewport oncancel={dismiss}
    aria-label={recovery ? t.forgot : authStore.authModalTab === "login" ? t.signIn : t.signUp}
    class="account-modal auth-dialog flex items-center justify-center bg-black/60 backdrop-blur-md">
    <div class="auth-card w-full max-w-md bg-white/90 dark:bg-zinc-900/90 border border-black/10 dark:border-white/10 rounded-3xl shadow-2xl backdrop-blur-2xl text-[var(--on-surface)]">
      <div class="auth-heading" class:single={recovery || !authStore.registrationEnabled}>
        <h2 class="text-2xl font-black bg-gradient-to-r from-primary to-secondary bg-clip-text text-transparent">Shirine</h2>
        <p class="text-xs text-[var(--on-surface-variant)] mt-1">
          {recovery ? t.forgot : authStore.authModalTab === "login" ? t.welcome : t.create}
        </p>
        <!-- Close button -->
        <button
          type="button"
          data-dialog-close
          onclick={dismiss}
          class="absolute top-2 right-2 w-[44px] h-[44px] rounded-full flex items-center justify-center text-[var(--on-surface-variant)] hover:text-[var(--on-surface)] hover:bg-black/10 dark:hover:bg-white/10 transition-all"
          aria-label={t.close}
        >
          <svg class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
        {#if !recovery && authStore.registrationEnabled}
        <div class="auth-tabs" class:register={authStore.authModalTab === "register"}>
          <button
            type="button"
            onclick={() => selectTab("login")}
            disabled={busy}
            aria-pressed={authStore.authModalTab === "login"}
            class="m3-state-layer"
          >
            {t.signIn}
          </button>
          <button
            type="button"
            onclick={() => selectTab("register")}
            disabled={busy}
            aria-pressed={authStore.authModalTab === "register"}
            class="m3-state-layer"
          >
            {t.signUp}
          </button>
        </div>
        {:else}
          <div class="compact-title">{t.signIn}</div>
        {/if}
      </div>

      <div class="auth-scroll" bind:this={scrollPanel}>
        {#if errorMsg}
          <div role="alert" class="mb-4 p-3 rounded-xl bg-error/10 border border-error/20 text-error text-xs font-medium">
            {errorMsg}
          </div>
        {/if}

        {#if recovery}
          <EmailChallenge ondone={() => recover(false, true)} oncancel={() => recover(false)} />
        {:else}
        {#if recovered}<p role="status" class="text-sm text-primary mb-4">{t.resetDone}</p>{/if}
        <form method="post" use:panelChange={authStore.authModalTab} onsubmit={handleSubmit}>
          {#if authStore.authModalTab === "register" && phoneAvailable}
            <div class="flex gap-2" role="group" aria-label={t.method}>
              <button type="button" class="flex-1 rounded-xl min-h-11 border border-[var(--outline-variant)] text-sm" class:font-bold={registrationMethod === "email"} aria-pressed={registrationMethod === "email"} disabled={busy} onclick={() => { registrationMethod = "email"; errorMsg = ""; }}>{t.withEmail}</button>
              <button type="button" class="flex-1 rounded-xl min-h-11 border border-[var(--outline-variant)] text-sm" class:font-bold={registrationMethod === "phone"} aria-pressed={registrationMethod === "phone"} disabled={busy} onclick={() => { registrationMethod = "phone"; errorMsg = ""; }}>{t.withPhone}</button>
            </div>
          {/if}
          {#if authStore.authModalTab === "login"}
            <div>
              <label for="auth-loginName" class="block text-xs font-bold text-[var(--on-surface)] mb-1.5">{t.loginName}</label>
              <input
                id="auth-loginName" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="254"
                type="text"
                required
                bind:value={username}
                placeholder={t.loginName}
                class="w-full px-4 py-2.5 rounded-xl border border-black/15 dark:border-white/15 bg-black/5 dark:bg-white/5 text-[var(--on-surface)] text-sm focus:outline-none focus:border-[var(--primary)] focus:bg-white dark:focus:bg-zinc-800 focus:ring-2 focus:ring-primary/20 transition-all placeholder:text-[var(--on-surface-variant)]/60"
              />
            </div>

            <div>
              <label for="auth-password" class="block text-xs font-bold text-[var(--on-surface)] mb-1.5">{t.password}</label>
              <input
                type="password"
                required
                bind:value={password}
                id="auth-password" name="password" autocomplete="current-password" maxlength="128"
                placeholder={t.passwordHint}
                class="w-full px-4 py-2.5 rounded-xl border border-black/15 dark:border-white/15 bg-black/5 dark:bg-white/5 text-[var(--on-surface)] text-sm focus:outline-none focus:border-[var(--primary)] focus:bg-white dark:focus:bg-zinc-800 focus:ring-2 focus:ring-primary/20 transition-all placeholder:text-[var(--on-surface-variant)]/60"
              />
            </div>
          {:else}
            <div>
              <label for="auth-username" class="block text-xs font-bold text-[var(--on-surface)] mb-1.5">{t.username}</label>
              <input
                id="auth-username" autocomplete="username" autocapitalize="none" spellcheck="false" pattern={"[a-zA-Z0-9_.\\-]+"} minlength="3" maxlength="32"
                type="text"
                required
                bind:value={username}
                placeholder={t.usernameHint}
                class="w-full px-4 py-2.5 rounded-xl border border-black/15 dark:border-white/15 bg-black/5 dark:bg-white/5 text-[var(--on-surface)] text-sm focus:outline-none focus:border-[var(--primary)] focus:bg-white dark:focus:bg-zinc-800 focus:ring-2 focus:ring-primary/20 transition-all placeholder:text-[var(--on-surface-variant)]/60"
              />
            </div>

            {#if registrationMethod === "email"}<div>
              <label for="auth-email" class="block text-xs font-bold text-[var(--on-surface)] mb-1.5">{t.email}</label>
              <input
                id="auth-email" autocomplete="email" autocapitalize="none" spellcheck="false" maxlength="254"
                type="email"
                required
                bind:value={email}
                placeholder={t.emailHint}
                disabled={busy}
                class="w-full px-4 py-2.5 rounded-xl border border-black/15 dark:border-white/15 bg-black/5 dark:bg-white/5 text-[var(--on-surface)] text-sm focus:outline-none focus:border-[var(--primary)] focus:bg-white dark:focus:bg-zinc-800 focus:ring-2 focus:ring-primary/20 transition-all placeholder:text-[var(--on-surface-variant)]/60"
              />
            </div>{/if}

            <div>
              <label for="auth-password" class="block text-xs font-bold text-[var(--on-surface)] mb-1.5">{t.password}</label>
              <input
                type="password"
                required
                bind:value={password}
                id="auth-password" autocomplete="new-password" minlength="6" maxlength="128"
                placeholder={t.newPassword}
                class="w-full px-4 py-2.5 rounded-xl border border-black/15 dark:border-white/15 bg-black/5 dark:bg-white/5 text-[var(--on-surface)] text-sm focus:outline-none focus:border-[var(--primary)] focus:bg-white dark:focus:bg-zinc-800 focus:ring-2 focus:ring-primary/20 transition-all placeholder:text-[var(--on-surface-variant)]/60"
              />
            </div>

            <div>
              <label for="auth-nickname" class="block text-xs font-bold text-[var(--on-surface)] mb-1.5">{t.nickname}</label>
              <input
                id="auth-nickname" autocomplete="nickname" maxlength="64"
                type="text"
                bind:value={nickname}
                placeholder={t.nicknameHint}
                class="w-full px-4 py-2.5 rounded-xl border border-black/15 dark:border-white/15 bg-black/5 dark:bg-white/5 text-[var(--on-surface)] text-sm focus:outline-none focus:border-[var(--primary)] focus:bg-white dark:focus:bg-zinc-800 focus:ring-2 focus:ring-primary/20 transition-all placeholder:text-[var(--on-surface-variant)]/60"
              />
            </div>
          {/if}

          <TurnstileGate onregistration={applyRegistrationSetting} bind:token={turnstileToken} bind:ready={verificationReady} refreshKey={verificationReset} />
          {#if authStore.authModalTab === "register"}
            {#key registrationMethod}
              <RegistrationVerification method={registrationMethod} {email} {countries} {receipts}
                bind:phone bind:code bind:challengeId bind:ready={codeReady} bind:busy={codeBusy}
                turnstileReady={verificationReady} {turnstileToken} disabled={loading || oauthBusy}
                onclosed={() => applyRegistrationSetting(false)} onverifiedrequest={resetTurnstile} />
            {/key}
          {/if}
          {#if policies.length}
            <nav data-legal-links aria-label={t.legalPages}>
              {#each policies as link}
                <a class="m3-state-layer" href={link.href} target="_blank" rel="noopener noreferrer" data-no-swup>
                  {link.kind === "terms" ? t.terms : t.privacy} <span aria-hidden="true">↗</span>
                </a>
              {/each}
            </nav>
          {/if}
          <OAuthButtons ready={verificationReady && !loading && !codeBusy} token={turnstileToken} bind:busy={oauthBusy} onfailure={resetTurnstile} mode={authStore.authModalTab} />

          <button
            type="submit" aria-busy={loading}
            disabled={busy || !verificationReady || (authStore.authModalTab === "register" && !codeReady)}
            class="w-full py-3 rounded-xl bg-primary text-on-primary font-bold text-sm shadow-md hover:shadow-lg hover:brightness-105 active:scale-98 transition-all disabled:opacity-50"
          >
            {loading ? t.busy : (authStore.authModalTab === "login" ? t.loginAction : t.registerAction)}
          </button>
        </form>
        {#if authStore.authModalTab === "login" && recoverable}
          <button type="button" disabled={busy} class="text-primary text-sm font-semibold min-h-11 px-2" onclick={() => recover(true)}>{t.forgot}</button>
        {/if}
        {/if}
      </div>
    </div>
  </dialog>
{/if}

<style>
  dialog.auth-dialog {
    --edge: 16px;
    top: var(--auth-top, 0px);
    bottom: auto;
    height: var(--auth-height, 100dvh);
    padding: max(var(--edge), env(safe-area-inset-top)) max(var(--edge), env(safe-area-inset-right))
      max(var(--edge), env(safe-area-inset-bottom)) max(var(--edge), env(safe-area-inset-left));
    overflow: hidden;
    container-type: size;
  }
  .auth-card {
    --pad: 24px;
    --gap: 16px;
    display: flex;
    flex-direction: column;
    min-width: 0;
    max-height: 100%;
    overflow: hidden;
    overflow-wrap: anywhere;
  }
  .auth-heading {
    flex: none;
    position: relative;
    text-align: center;
    padding: var(--pad) var(--pad) var(--gap);
  }
  .auth-heading h2, .auth-heading p { padding-inline: 36px; }
  .auth-scroll {
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-gutter: stable;
    scrollbar-width: thin;
    padding: 3px var(--pad) var(--pad);
    scroll-padding-block: 12px;
  }
  .compact-title { display: none; }
  .auth-tabs {
    --tab-pad: 4px;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    position: relative;
    isolation: isolate;
    margin-top: var(--gap);
    background: color-mix(in srgb, var(--on-surface) 6%, transparent);
    border: 1px solid color-mix(in srgb, var(--outline) 22%, transparent);
    padding: var(--tab-pad);
    border-radius: 1rem;
  }
  .auth-tabs::before {
    content: "";
    position: absolute;
    inset-block: var(--tab-pad);
    left: var(--tab-pad);
    width: calc(50% - var(--tab-pad));
    background: var(--surface-container-lowest);
    border: 1px solid color-mix(in srgb, var(--primary) 17%, transparent);
    border-radius: .75rem;
    box-shadow: 0 2px 5px #08193714, inset 0 1px #ffffff25;
    pointer-events: none;
    transition: transform 220ms var(--control-out);
  }
  .auth-tabs.register::before { transform: translateX(100%); }
  .auth-tabs button {
    min-height: 44px;
    padding-block: .5rem;
    font-size: .8125rem;
    font-weight: 700;
    color: var(--on-surface-variant);
    border-radius: .75rem;
  }
  .auth-tabs button[aria-pressed="true"] { color: var(--primary); }
  @media (forced-colors: active) {
    .auth-tabs button[aria-pressed="true"] { outline: 2px solid Highlight; outline-offset: -3px; }
  }
  form { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--gap); }
  [data-legal-links] { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; font-size: .82rem; line-height: 1.4; }
  [data-legal-links] a { display: inline-flex; gap: .25rem; align-items: center; padding: .5rem .7rem; min-height: 44px; color: var(--primary); border-radius: 2rem; }
  form :global(.turnstile-gate:empty) { display: none; }
  form :global(input) { min-height: 44px; min-width: 0; }
  form :global(button) { min-height: 44px; }
  @media (max-width: 767px) {
    .auth-tabs button, form label { font-size: max(12px, .75rem); line-height: 1.25; }
    form :global(input) { font-size: max(16px, 1rem); }
    form button[type="submit"] { font-size: max(14px, .875rem); }
  }
  @media (max-width: 440px), (max-height: 640px) {
    dialog.auth-dialog { --edge: 8px; }
    .auth-card { --pad: 14px; --gap: 12px; }
  }
  @container (max-height: 660px) {
    .auth-card { --pad: 14px; --gap: 10px; }
    .auth-heading { padding-block: 10px 6px; }
    .auth-heading p { display: none; }
    .auth-heading [data-dialog-close] { top: 2px; right: 4px; }
  }
  /* Let the tabs double as the heading when vertical space is scarce.
     Keep all controls at least 44px tall, even with a compact challenge. */
  @container (max-height: 640px) {
    .auth-card { --gap: 8px; }
    .auth-heading { padding: 8px 58px 1px 12px; }
    .auth-heading h2 { display: none; }
    .single .compact-title { display: grid; min-height: 48px; place-items: center; padding-left: 46px; font-weight: 700; }
    .auth-tabs { margin-top: 0; --tab-pad: 2px; }
    .auth-heading [data-dialog-close] { top: 11px; right: 8px; }
    .auth-scroll { padding-bottom: 10px; }
    form label { margin-bottom: 3px; }
  }
</style>

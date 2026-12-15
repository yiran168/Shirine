<script lang="ts">
  import { getCurrentLang } from "@i18n/translation";
  import { getUserMenuText } from "@i18n/userMenu";
  import { showModalDialog } from "@utils/modal-dialog";
  import { RegistrationReceipts } from "@utils/registration-receipts";
  import TurnstileGate from "./TurnstileGate.svelte";
  import OAuthButtons from "./OAuthButtons.svelte";
  import RegistrationVerification from "./RegistrationVerification.svelte";
  import { smsApi } from "../../services/sms";
  import { authStore } from "../../stores/auth";
  import { authApi } from "../../services/api";

  const t = getUserMenuText(getCurrentLang());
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

  let turnstileToken = $state("");
  let verificationReady = $state(false);
  let verificationReset = $state(0);
  function resetTurnstile() { verificationReset++; }

  function dismiss() {
    authStore.closeAuthModal();
    resetForm();
  }

  function selectTab(tab: "login" | "register") {
    if (busy || authStore.authModalTab === tab) return;
    password = "";
    errorMsg = "";
    registrationMethod = "email";
    authStore.authModalTab = tab;
  }

  async function handleSubmit(e: Event) {
    e.preventDefault();
    if (busy) return;
    if (!verificationReady) { errorMsg = t.captcha; return; }
    if (authStore.authModalTab === "register" && !codeReady) { errorMsg = t.codeRequired; return; }
    loading = true;
    errorMsg = "";

    try {
      if (authStore.authModalTab === "login") {
        const res = await authApi.login({
          username,
          password,
          turnstileToken: turnstileToken || undefined,
        });

        if (res.success && res.user) {
          authStore.setUser(res.user);
          dismiss();
        } else {
          errorMsg = res.error || t.loginFailed;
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
          errorMsg = res.error || t.signupFailed;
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
  <dialog use:showModalDialog oncancel={dismiss}
    aria-label={authStore.authModalTab === "login" ? t.signIn : t.signUp}
    class="account-modal flex items-center justify-center p-4 bg-black/60 backdrop-blur-md transition-all animate-fade-in">
    <!-- Modal Card with semi-transparent frosted glass -->
    <div class="relative w-full max-w-md max-h-[90dvh] overflow-y-auto bg-white/90 dark:bg-zinc-900/90 border border-black/10 dark:border-white/10 rounded-3xl p-6 md:p-8 shadow-2xl backdrop-blur-2xl text-[var(--on-surface)]">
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

      <!-- Brand Logo / Header -->
      <div class="text-center mb-6">
        <h2 class="text-2xl font-black bg-gradient-to-r from-primary to-secondary bg-clip-text text-transparent">Shirine</h2>
        <p class="text-xs text-[var(--on-surface-variant)] mt-1">
          {authStore.authModalTab === "login" ? t.welcome : t.create}
        </p>
      </div>

      <!-- Tab Switcher -->
      <div class="flex rounded-2xl bg-black/5 dark:bg-white/5 p-1 mb-6 border border-black/10 dark:border-white/10">
        <button
          type="button"
          onclick={() => selectTab("login")}
          disabled={busy}
          aria-pressed={authStore.authModalTab === "login"}
          class="flex-1 min-h-[44px] py-2 text-xs font-bold rounded-xl transition-all {authStore.authModalTab === 'login' ? 'bg-white dark:bg-zinc-800 text-[var(--on-surface)] shadow-md' : 'text-[var(--on-surface-variant)] hover:text-[var(--on-surface)]'}"
        >
          {t.signIn}
        </button>
        <button
          type="button"
          onclick={() => selectTab("register")}
          disabled={busy}
          aria-pressed={authStore.authModalTab === "register"}
          class="flex-1 min-h-[44px] py-2 text-xs font-bold rounded-xl transition-all {authStore.authModalTab === 'register' ? 'bg-white dark:bg-zinc-800 text-[var(--on-surface)] shadow-md' : 'text-[var(--on-surface-variant)] hover:text-[var(--on-surface)]'}"
        >
          {t.signUp}
        </button>
      </div>

      {#if errorMsg}
        <div role="alert" class="mb-4 p-3 rounded-xl bg-error/10 border border-error/20 text-error text-xs font-medium">
          {errorMsg}
        </div>
      {/if}

      <!-- Form -->
      <form onsubmit={handleSubmit} class="space-y-4">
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
              id="auth-loginName" autocomplete="username" maxlength="254"
              type="text"
              required
              bind:value={username}
              placeholder={t.loginHint}
              class="w-full px-4 py-2.5 rounded-xl border border-black/15 dark:border-white/15 bg-black/5 dark:bg-white/5 text-[var(--on-surface)] text-sm focus:outline-none focus:border-[var(--primary)] focus:bg-white dark:focus:bg-zinc-800 focus:ring-2 focus:ring-primary/20 transition-all placeholder:text-[var(--on-surface-variant)]/60"
            />
          </div>

          <div>
            <label for="auth-password" class="block text-xs font-bold text-[var(--on-surface)] mb-1.5">{t.password}</label>
            <input
              type="password"
              required
              bind:value={password}
              id="auth-password" autocomplete="current-password" maxlength="128"
              placeholder={t.passwordHint}
              class="w-full px-4 py-2.5 rounded-xl border border-black/15 dark:border-white/15 bg-black/5 dark:bg-white/5 text-[var(--on-surface)] text-sm focus:outline-none focus:border-[var(--primary)] focus:bg-white dark:focus:bg-zinc-800 focus:ring-2 focus:ring-primary/20 transition-all placeholder:text-[var(--on-surface-variant)]/60"
            />
          </div>
        {:else}
          <div>
            <label for="auth-username" class="block text-xs font-bold text-[var(--on-surface)] mb-1.5">{t.username}</label>
            <input
              id="auth-username" autocomplete="username" pattern={"[a-zA-Z0-9_.\\-]+"} minlength="3" maxlength="32"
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
              id="auth-email" autocomplete="email" maxlength="254"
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

        <TurnstileGate bind:token={turnstileToken} bind:ready={verificationReady} resetKey={verificationReset} />
        {#if authStore.authModalTab === "register"}
          {#key registrationMethod}
            <RegistrationVerification method={registrationMethod} {email} {countries} {receipts}
              bind:phone bind:code bind:challengeId bind:ready={codeReady} bind:busy={codeBusy}
              turnstileReady={verificationReady} {turnstileToken} disabled={loading || oauthBusy}
              onverifiedrequest={resetTurnstile} />
          {/key}
        {/if}
        <OAuthButtons ready={verificationReady && !loading && !codeBusy} token={turnstileToken} bind:busy={oauthBusy} onfailure={resetTurnstile} mode={authStore.authModalTab} />

        <button
          type="submit"
          disabled={busy || !verificationReady || (authStore.authModalTab === "register" && !codeReady)}
          class="w-full mt-4 py-3 rounded-xl bg-primary text-on-primary font-bold text-sm shadow-md hover:shadow-lg hover:brightness-105 active:scale-98 transition-all disabled:opacity-50"
        >
          {loading ? t.busy : (authStore.authModalTab === "login" ? t.loginAction : t.registerAction)}
        </button>
      </form>
    </div>
  </dialog>
{/if}

<style>
  form :global(input) { min-height: 44px; min-width: 0; }
  form :global(button) { min-height: 44px; }
  @media (max-width: 767px) {
    form :global(input) { font-size: 16px; }
  }
</style>

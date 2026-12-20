<script lang="ts">
  import { onMount } from "svelte";
  import { getCurrentLang } from "@i18n/translation";
  import { getUserMenuText } from "@i18n/userMenu";
  import type { RegistrationReceipts } from "@utils/registration-receipts";
  import { smsApi } from "../../services/sms";
  import { emailApi } from "../../services/email";

  let {
    method, email, countries, receipts, phone = $bindable(""), code = $bindable(""),
    challengeId = $bindable(""), ready = $bindable(false), busy = $bindable(false),
    turnstileReady, turnstileToken, disabled, onverifiedrequest, onclosed,
  }: {
    method: "email" | "phone"; email: string; countries: string[]; receipts: RegistrationReceipts;
    phone?: string; code?: string; challengeId?: string;
    ready?: boolean; busy?: boolean; turnstileReady: boolean;
    turnstileToken: string; disabled: boolean; onverifiedrequest: () => void; onclosed: () => void;
  } = $props();

  const t = getUserMenuText(getCurrentLang());
  const sms = $derived(method === "phone");
  const address = $derived(sms ? phone.trim() : email.trim().toLowerCase());
  let enabled = $state(false);
  let loaded = $state(false);
  let recipient = $state("");
  let error = $state("");
  let notice = $state("");
  let remaining = $state(0);
  let alive = false;
  let timer: ReturnType<typeof setInterval> | undefined;

  $effect(() => {
    ready = loaded && (!enabled || (!!challengeId && address === recipient && /^\d{6}$/.test(code)));
  });
  $effect(() => {
    restore(address);
  });

  async function load() {
    error = "";
    try {
      // The method switch already fetched the SMS configuration. A phone
      // registration always needs a code, even if the server settings change.
      const required = sms || (await emailApi.config()).enabled;
      if (alive) { enabled = required; loaded = true; }
    } catch {
      if (alive) error = t.loadFailed;
    }
  }

  onMount(() => {
    alive = true;
    busy = false; ready = false;
    void load();
    return () => {
      alive = false;
      clearInterval(timer);
      busy = false; ready = false;
    };
  });

  function restore(current: string) {
    clearInterval(timer);
    const receipt = receipts.get(method, current);
    recipient = receipt ? current : "";
    challengeId = receipt?.challengeId ?? "";
    code = "";
    notice = receipt?.notice ?? "";
    error = "";
    remaining = receipt?.remaining ?? 0;
    if (!receipt) return;
    timer = setInterval(() => {
      const active = receipts.get(method, current);
      remaining = active?.remaining ?? 0;
      if (!active) {
        clearInterval(timer);
        challengeId = ""; code = ""; notice = "";
        error = t.codeExpired;
      }
    }, 1000);
  }

  async function send() {
    if (!enabled || busy || disabled || !turnstileReady || remaining || !address) return;
    if (!sms && !document.querySelector<HTMLInputElement>("#auth-email")?.reportValidity()) return;
    busy = true;
    error = "";
    const requested = address;
    try {
      const result = sms
        ? await smsApi.send(requested, turnstileToken)
        : await emailApi.send(requested, turnstileToken);
      if (!alive) return;
      const text = "maskedPhone" in result
        ? t.sentSms.replace("{phone}", String(result.maskedPhone))
        : t.sentEmail;
      receipts.save(method, requested, result, text.replace("{minutes}", String(Math.ceil(result.expiresIn / 60))));
      if (address === requested) restore(requested);
    } catch (err) {
      if (alive && err instanceof Error && "code" in err && err.code === "REGISTRATION_CLOSED") onclosed();
      else if (alive) error = err instanceof Error ? err.message : t.sendFailed;
    } finally {
      if (alive) { busy = false; onverifiedrequest(); }
    }
  }
</script>

{#if !loaded}
  <div>
    <p role="status">{error || t.loadingCode}</p>
    {#if error}<button type="button" onclick={load}>{t.retry}</button>{/if}
  </div>
{:else if enabled}
  <div class="verification">
    {#if sms}
      <label>{t.phone}
        <input type="tel" autocomplete="tel" required bind:value={phone} disabled={busy || disabled}
          placeholder={countries.includes("86") ? t.phoneHint : "+14155552671"} maxlength="32" />
      </label>
      <p>{t.areaCodes.replace("{codes}", countries.map(country => "+" + country).join(", "))}</p>
    {/if}
    <div class="code-row">
      <label>{sms ? t.smsCode : t.emailCode}
        <input type="text" inputmode="numeric" autocomplete="one-time-code" required pattern={"[0-9]{6}"}
          maxlength="6" bind:value={code} placeholder={t.sixDigits} disabled={busy || disabled} />
      </label>
      <button type="button" onclick={send} disabled={!turnstileReady || busy || disabled || remaining > 0 || !address}>
        {busy ? t.sending : remaining ? t.resend.replace("{seconds}", String(remaining)) : t.sendCode}
      </button>
    </div>
    {#if !turnstileReady}<p>{challengeId ? t.verifyAgain : t.verifyFirst}</p>{/if}
    {#if notice}<p role="status">{notice}</p>{/if}
    {#if error}<p class="error" role="alert">{error}</p>{/if}
  </div>
{/if}

<style>
  .verification { display: grid; gap: 10px; container-type: inline-size; }
  label { display: block; font-size: 12px; font-weight: 700; min-width: 0; }
  input { display: block; width: 100%; min-width: 0; margin-top: 6px; padding: 10px 12px; border: 1px solid var(--outline-variant); border-radius: 12px; background: var(--surface-container-low); font-size: 14px; }
  .code-row { display: grid; grid-template-columns: minmax(0,1fr) auto; gap: 10px; align-items: end; }
  @container (max-width: 275px) { .code-row { grid-template-columns: 1fr; } }
  button { min-height: 44px; border-radius: 12px; padding: 8px 12px; background: var(--primary-container); color: var(--on-primary-container); font-size: 12px; }
  button:disabled { opacity: .45; cursor: not-allowed; }
  input:focus-visible, button:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
  p { font-size: 12px; line-height: 1.6; color: var(--on-surface-variant); overflow-wrap: anywhere; }
  .error { color: var(--error); }
</style>

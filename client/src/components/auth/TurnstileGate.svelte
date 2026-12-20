<script lang="ts">
  import { tick, untrack } from "svelte";
  import { getUserMenuText } from "@i18n/userMenu";
  import { getCurrentLang } from "@i18n/current-language";
  import { configApi } from "../../services/api";
  import { loadTurnstile, type TurnstileClient } from "../../utils/turnstile-client";
  let {
    token = $bindable(""), ready = $bindable(false), resetKey = 0, refreshKey = 0,
    lang = getCurrentLang(), scope = "account", onregistration,
  }: {
    token?: string; ready?: boolean; resetKey?: number; refreshKey?: number;
    lang?: string; scope?: "account" | "comment" | "recovery"; onregistration?: (enabled: boolean, links?: import("../../../../shared/legal-pages").LegalLinks) => void;
  } = $props();
  let enabled = $state(false);
  let busy = $state(true);
  let error = $state<"" | "loadFailed" | "captchaMissing" | "captchaError">("");
  let container = $state<HTMLDivElement>()!;
  let client: TurnstileClient | undefined;
  let widget: string | undefined;
  let alive = false;
  let generation = 0;
  const t = $derived(getUserMenuText(lang));
  const language = $derived(lang.startsWith("en") ? "en" : lang.startsWith("ja") ? "ja"
    : /TW|HK|Hant/i.test(lang) ? "zh-tw" : "zh-cn");
  let sizeObserver: ResizeObserver | undefined;
  function remove() { sizeObserver?.disconnect(); sizeObserver = undefined; if (widget !== undefined) { client?.remove(widget); widget = undefined; } }
  async function initialize() {
    const attempt = ++generation;
    ready = false; token = ""; error = ""; busy = true;
    remove();
    try {
      const result = await configApi.getSystem();
      if (!alive || attempt !== generation) return;
      if (!result.success) { error = "loadFailed"; return; }
      const config = result.data || result.config || {};
      onregistration?.(config.registrationEnabled !== false, config.legalLinks);
      enabled = Boolean(scope === "comment"
        ? config.commentTurnstileEnabled ?? config.turnstileEnabled
        : scope === "recovery" ? config.recoveryTurnstileEnabled ?? config.turnstileEnabled : config.turnstileEnabled);
      if (!enabled) { ready = true; return; }
      if (!config.turnstileSiteKey) { error = "captchaMissing"; return; }
      await tick();
      if (!alive || attempt !== generation) return;
      client = await loadTurnstile();
      if (!alive || attempt !== generation) return;
      const compact = container.clientWidth < 300;
      widget = client.render(container, {
        sitekey: config.turnstileSiteKey, theme: "auto", size: compact ? "compact" : "flexible",
        language,
        callback: (value: string) => { if (alive && attempt === generation) { token = value; ready = true; error = ""; } },
        "expired-callback": () => { if (alive && attempt === generation) { token = ""; ready = false; } },
        "error-callback": () => { if (alive && attempt === generation) { token = ""; ready = false; error = "captchaError"; } },
      });
      sizeObserver = new ResizeObserver(() => {
        if (alive && attempt === generation && (container.clientWidth < 300) !== compact) void initialize();
      });
      sizeObserver.observe(container);
    } catch { if (alive && attempt === generation) error = "captchaError"; }
    finally { if (alive && attempt === generation) busy = false; }
  }
  $effect(() => {
    void resetKey;
    if (widget !== undefined) { token = ""; ready = false; error = ""; client?.reset(widget); }
  });
  // A form can stay open while the admin changes the keys or enables a
  // challenge. Refresh on rejection without replacing the surrounding form.
  $effect(() => {
    void language;
    void scope;
    void refreshKey;
    alive = true;
    untrack(() => { void initialize(); });
    return () => { alive = false; generation++; remove(); token = ""; ready = false; };
  });
</script>

<div class="turnstile-gate">
  {#if enabled}<div bind:this={container} class="turnstile-container"></div>{/if}
  {#if busy}<p role="status">{t.captchaLoading}</p>{/if}
  {#if error}<p role="alert">{t[error]}</p><button type="button" onclick={initialize}>{t.retry}</button>{/if}
</div>
<style>
  .turnstile-gate { width: 100%; min-width: 0; position: relative; container-type: inline-size; text-align: center; font-size: 12px; color: var(--on-surface-variant); }
  .turnstile-container { min-height: 65px; width: 100%; line-height: 0; }
  @container (width < 300px) {
    .turnstile-container { min-height: 140px; }
  }
  .turnstile-container + [role="status"] { position: absolute; inset: 0; display: grid; place-items: center; margin: 0; pointer-events: none; }
  p { margin-block: 8px; }
  [role="alert"] { color: var(--error); }
  button { min-height: 44px; padding: 8px 12px; border-radius: 10px; color: var(--primary); cursor: pointer; }
</style>

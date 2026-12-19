<script lang="ts">
  import { onMount } from "svelte";
  import { getCurrentLang } from "@i18n/current-language";
  import { getUserMenuText } from "@i18n/userMenu";
  import type ProviderIcon from "@components/atoms/display/Icon.svelte";
  import { oauthApi, type OAuthProviderInfo } from "../../services/oauth";
  let { ready = false, token = "", busy = $bindable(false), onfailure = () => {}, mode = "login" }:
    { ready?: boolean; token?: string; busy?: boolean; onfailure?: () => void; mode?: "login" | "register" } = $props();
  let providers = $state<OAuthProviderInfo[]>([]);
  let Icon = $state.raw<typeof ProviderIcon>();
  let error = $state("");
  let pending = $state("");
  let alive = false;
  let language = $state("zh");
  const text = $derived(language.startsWith("en") ? { other: "", login: "Sign in with {name}", register: "Sign up with {name}", progress: "Redirecting…" }
    : language.startsWith("ja") ? { other: "外部アカウント", login: "{name}でログイン", register: "{name}で新規登録", progress: "移動中…" }
    : /TW|HK|Hant/i.test(language) ? { other: "其他帳號", login: "使用{name}登入", register: "使用{name}註冊", progress: "正在跳轉…" }
    : { other: "其他账号", login: "使用{name}登录", register: "使用{name}注册", progress: "正在跳转…" });
  const action = $derived(label(text.other));
  function label(name: string) {
    return text[mode].replace("{name}", name).trim();
  }
  function showError(message: HTMLElement) { message.scrollIntoView({ block: "nearest" }); }
  $effect(() => { void mode; error = ""; });
  onMount(() => {
    alive = true;
    language = getCurrentLang();
    const observer = new MutationObserver(() => { language = getCurrentLang(); });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["lang", "data-ui-lang"] });
    oauthApi.providers().then(async result => {
      if (!alive) return;
      providers = result.providers;
      // Keep provider names usable even if the optional offline icons fail to load.
      if (providers.some(provider => provider.id !== "feishu")) {
        const icons = await import("@components/atoms/display/Icon.svelte");
        if (alive) Icon = icons.default;
      }
    }).catch(() => {});
    const restore = () => { if (busy) { busy = false; pending = ""; onfailure(); } };
    window.addEventListener("pageshow", restore);
    return () => { alive = false; busy = false; observer.disconnect(); window.removeEventListener("pageshow", restore); };
  });
  async function login(id: string) {
    if (!ready || busy) return;
    busy = true; pending = id; error = "";
    try {
      const { url } = await oauthApi.start(id, token);
      if (!alive) return;
      window.location.assign(url);
    } catch (err) {
      if (!alive) return;
      error = err instanceof Error ? err.message : getUserMenuText(language).networkError;
      busy = false; pending = ""; onfailure();
    }
  }
</script>

{#if providers.length}
  <div class="oauth-buttons" role="group" aria-label={action}>
    <div class="oauth-divider"><span>{action}</span></div>
    <div class="oauth-grid">
      {#each providers as provider (provider.id)}
        {@const name = language.startsWith("en") && provider.id === "wechat" ? "WeChat"
          : language.startsWith("en") && provider.id === "feishu" ? "Feishu" : provider.name}
        <button type="button" class="m3-state-layer" disabled={!ready || busy} onclick={() => login(provider.id)}
          aria-label={pending === provider.id ? text.progress : label(name)} title={label(name)}>
          {#if provider.id === "feishu"}
            <span class="feishu" aria-hidden="true"></span>
          {:else if Icon}
            <Icon icon={provider.icon} width="18" height="18" aria-hidden="true" />
          {:else}
            <span class="icon-space" aria-hidden="true"></span>
          {/if}
          <span>{pending === provider.id ? text.progress : name}</span>
        </button>
      {/each}
    </div>
    {#if error}<p role="alert" use:showError>{error}</p>{/if}
  </div>
{/if}

<style>
  .oauth-divider { display: flex; align-items: center; gap: 10px; font-size: 11px; color: var(--on-surface-variant); margin: 12px 0; }
  .oauth-divider::before, .oauth-divider::after { content: ""; height: 1px; flex: 1; background: color-mix(in srgb, var(--outline-variant) 50%, transparent); }
  .oauth-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 76px), 1fr)); gap: 8px; }
  .icon-space { width: 18px; height: 18px; }
  .feishu { width: 18px; height: 18px; background: currentColor; mask: url("../../icons/feishu.svg") center / contain no-repeat; }
  button span { min-width: 0; overflow-wrap: anywhere; }
  button :global(svg) { flex-shrink: 0; }
  button { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; min-height: 44px; padding: 7px 3px; border-radius: 12px; border: 1px solid color-mix(in srgb, var(--outline-variant) 50%, transparent); color: var(--on-surface); background: var(--surface-container-low); font-size: 12px; line-height: 1.25; transition: background 160ms, opacity 160ms; }
  button:hover:not(:disabled) { background: var(--surface-container-high); }
  button:disabled { opacity: .45; cursor: not-allowed; }
  button:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
  p { color: var(--error); font-size: 12px; margin-top: 8px; }
</style>

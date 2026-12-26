<script lang="ts">
  import { untrack } from "svelte";
  import { getAdminText } from "@i18n/adminI18n";
  import { getUserMenuText } from "@i18n/userMenu";
  import { request } from "@/services/api";
  import { legalKinds, legalLanguages, legalSlug, parseLegal, type LegalSettings } from "../../../../shared/legal-pages";

  let { lang, pages, current, saved, disabled = false }: {
    disabled?: boolean;
    lang:string; pages:{ id:number; slug:string; draft:boolean; title:string; content:string }[];
    current:LegalSettings; saved:(value:LegalSettings)=>void;
  } = $props();
  const ui = $derived(getUserMenuText(lang));
  const at = $derived(getAdminText(lang));
  const t = $derived(at.composer);
  const labels = $derived({ default:t.legalDefault, zh_CN:"简体中文", zh_TW:"繁體中文", en:"English", ja:"日本語" });
  let settings = $state(untrack(() => parseLegal(current)!));
  const options = $derived(pages.filter(page => !page.draft && page.content?.trim() && legalSlug(page.slug)));
  const available = $derived(new Set(options.map(page => page.id)));
  let working = $state(false), done = $state(false), error = $state("");
  const dirty = $derived(JSON.stringify(settings) !== JSON.stringify(current));

  export function changed() { return dirty; }
  export function busy() { return working; }

  async function save(e: SubmitEvent) {
    e.preventDefault();
    if (working || disabled || !dirty) return;
    working = true;
    error = "";
    done = false;
    try {
      const result = await request<LegalSettings>("/config/legal-pages", {
        method:"PUT", body:JSON.stringify({settings,previous:current}),
      });
      if (result.success && result.data) { done = true; saved(result.data); }
      else error = result.error || at.writing.retry;
    } finally { working = false; }
  }
</script>

<details class="legal" data-legal-settings>
  <summary>{ui.legalPages}</summary>
  <form onsubmit={save}>
    <p>{t.legalHelp}</p>
    <fieldset disabled={working || disabled}>
      {#each legalLanguages as language}
        <div class="pair">
          <strong>{labels[language]}</strong>
          {#each legalKinds as kind}
            {@const id = settings.pages[language][kind]}
            <label>
              {ui[kind]}
              <select data-policy={language + "-" + kind} bind:value={settings.pages[language][kind]}>
                <option value={0}>{language === "default" ? t.legalDisabled : t.legalFallback}</option>
                {#if id && !available.has(id)}<option value={id} disabled>{t.legalUnavailable}</option>{/if}
                {#each options as page (page.id)}
                  <option value={page.id}>{page.title} · /{page.slug}</option>
                {/each}
              </select>
              {#if id && !available.has(id)}<small>{t.legalUnavailable}</small>{/if}
            </label>
          {/each}
        </div>
      {/each}
      <footer>
        <label><input type="checkbox" bind:checked={settings.inMenu} /> {t.legalMenu}</label>
        <button class="m3-state-layer" type="submit" disabled={working || !dirty}>{working ? at.inbox.loading : at.save}</button>
      </footer>
    </fieldset>
    {#if error}<p role="alert">{error}</p>{:else if done && !dirty}<p role="status">{at.inbox.saved}</p>{/if}
  </form>
</details>

<style>
  .legal { background: var(--surface); color: var(--on-surface); padding: .7rem 1.1rem; margin-bottom: 1.25rem; border-radius: 1.35rem; border: 1px solid var(--outline-variant); }
  summary { cursor: pointer; padding-block: .7rem; font-weight: 650; }
  form, fieldset { display: grid; gap: .6rem; font-size: .9rem; min-width: 0; }
  .pair { display: grid; grid-template-columns: 8rem minmax(0,1fr) minmax(0,1fr); align-items: center; gap: .85rem; border-top: 1px solid var(--outline-variant); padding-top: .6rem; }
  label { min-width: 0; }
  select { display: block; font-size: 1rem; width: 100%; min-height: 44px; padding: .55rem; margin-top: .25rem; background: var(--surface-container); border-radius: .75rem; }
  p { color: var(--on-surface-variant); }
  [role="alert"], small { color: var(--error); }
  footer { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: .5rem; padding-block: .6rem; }
  footer label { padding-block: .7rem; }
  input { accent-color: var(--primary); }
  button { border-radius: 2rem; background: var(--primary); color: var(--on-primary); padding: .65rem 1.1rem; min-height: 44px; }
  button:disabled { opacity: .55; }
  @media(max-width: 730px) { .pair { grid-template-columns: minmax(0,1fr); gap: .5rem; } }
</style>

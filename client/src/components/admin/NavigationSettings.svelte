<script lang="ts">
  import { loadContentIcons, missingPageIcon } from "@utils/page-icons";
  import { onMount } from "svelte";
  import { normalizePermissionLang } from "@i18n/permission";
  import Icon from "@iconify/svelte";
  import AdminProgress from "./AdminProgress.svelte";
  import { getAdminText } from "@i18n/adminI18n";
  import { getUserMenuText } from "@i18n/userMenu";
  import { getDynamicNavBarConfig } from "@/config/navBarConfig";
  import { configApi, request } from "@/services/api";
  import { navCustom, navGroup, navigationIssue, moveNavigation, safeNavigation, type NavigationEntry } from "../../../../shared/navigation";
  import { arrangeNavigation, navigationEntries, navigationWithPages, resolveSiteIcon, type NavigationPage } from "@utils/nav-utils";

  let { lang, githubUrl }: { lang: string; githubUrl: string } = $props();
  const t = $derived(getAdminText(lang).composer);
  const ui = $derived(getUserMenuText(lang));
  let pages = $state.raw<NavigationPage[]>([]);
  const menuLabels = $derived(__SHIRINE_ADMIN_NAV_LABELS__[normalizePermissionLang(lang)]);
  const defaults = $derived(navigationWithPages(getDynamicNavBarConfig(menuLabels, githubUrl).links, pages));
  const labels = $derived(new Map(defaults.flatMap(item => [item, ...(item.children || [])]).map(link => [link.pageKey, link])));
  let previous = $state.raw<NavigationEntry[]>([]);
  let entries = $state<NavigationEntry[]>([]);
  let ready = $state(false);
  let busy = $state(false);
  let error = $state("");
  let saved = $state(false);
  let reset = $state(false);
  let mobile = $state(false);
  let preview = $state("");
  let dragged = $state("");
  let hovering = $state("");
  const groups = $derived(entries.filter(item => navGroup(item.key)));
  const links = $derived(arrangeNavigation(defaults, entries));
  function name(entry: NavigationEntry) { return labels.get(entry.key)?.name || entry.name || t.navLabel; }
  function changed() { saved = reset = false; error = ""; }
  function clean(list: NavigationEntry[]) {
    const current = new Set(list.map(entry => entry.key));
    const group = current.has("more") ? "more" : undefined;
    return [
      ...list.filter(e => labels.has(e.key) || navCustom(e.key) || navGroup(e.key)),
      ...navigationEntries(defaults).filter(e => !current.has(e.key)).map(e => e.group ? { ...e, group } : e),
    ];
  }
  async function load() {
    if (busy) return;
    busy = true;
    changed();
    const [site, pageList] = await Promise.all([configApi.getSite("navigation"), request<NavigationPage[]>("/pages?view=navigation")]);
    if (site.success && pageList.success && Array.isArray(pageList.data)) {
      const published = pageList.data.map(page => ({ ...page, icon: resolveSiteIcon(page.icon, "") }));
      if (published.some(page => missingPageIcon(page.icon))) await loadContentIcons();
      pages = published.map(page => missingPageIcon(page.icon) ? { ...page, icon: "" } : page);
      previous = safeNavigation(site.data?.site?.navigation);
      entries = previous.length ? clean(previous.map(row => ({ ...row }))) : navigationEntries(defaults);
      ready = true;
    } else error = ui.networkError;
    busy = false;
  }
  function move(entry: NavigationEntry, direction: -1 | 1 | string) {
    entries = moveNavigation(entries, entry.key, direction);
    changed();
  }
  function reassign(entry: NavigationEntry, group: string) {
    entries = [...entries.filter(e => e.key !== entry.key), { ...entry, group: group || undefined }];
    changed();
  }
  function add(type: "group" | "link") {
    const key = type + "-" + crypto.randomUUID();
    entries.push(type === "link" ? { key, name: "", url: "", blank: true } : { key, name: "" });
    changed();
  }
  function remove(key: string) {
    entries = entries.filter(e => e.key !== key).map(e => e.group === key ? { ...e, group: undefined } : e);
    changed();
  }
  function restore() {
    entries = navigationEntries(defaults);
    changed();
    reset = true;
  }
  async function save() {
    if (busy || !ready) return;
    const data = reset ? [] : $state.snapshot(entries);
    const issue = navigationIssue(data, new Set(labels.keys() as Iterable<string>));
    if (issue) { error = issue === "missing" ? t.navConflict : t.navBad; return; }
    busy = true;
    saved = false;
    error = "";
    const result = await request("/config/navigation", { method: "PUT", body: JSON.stringify({ previous, entries: data }) });
    if (result.success) { previous = data; saved = true; }
    else error = ["CONFLICT","missing"].includes(result.code) ? t.navConflict : result.error || t.navBad;
    busy = false;
  }
  const roots = $derived(entries.filter(e => !e.group));
  onMount(() => { void load(); });
</script>

{#snippet row(entry: NavigationEntry, index: number, total: number)}
  {@const group = navGroup(entry.key)}
  {@const custom = navCustom(entry.key)}
  <div role="group" aria-label={name(entry)} data-navigation-item={entry.key} class="entry"
    class:child={!!entry.group} class:drop={hovering === entry.key} class:group
    ondragover={e => { if (dragged && dragged !== entry.key) { e.preventDefault(); hovering = entry.key; } }}
    ondrop={e => {
      e.preventDefault();
      const source = entries.find(n => n.key === dragged);
      if (source && source.key !== entry.key) {
        if (group && !navGroup(source.key)) reassign(source, entry.key);
        else move(source, entry.key);
      }
      dragged = hovering = "";
    }}>
    <button type="button" class="handle" title={t.navExplain} aria-label={t.navExplain} draggable="true"
      ondragstart={e => { dragged = entry.key; e.dataTransfer?.setData("text/plain", entry.key); }}
      ondragend={() => { dragged = hovering = ""; }}>
      <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">{#each [5,12,19] as y}
        <circle cx="8" cy={y} r="1.8"/><circle cx="16" cy={y} r="1.8"/>{/each}</svg>
    </button>
    {#if group && entry.key !== "more" || custom}
      <input class="label" aria-label={t.navLabel} placeholder={t.navLabel} maxlength="48" bind:value={entry.name} oninput={changed} />
    {:else}
      <strong><Icon icon={labels.get(entry.key)?.icon || "material-symbols:apps-rounded"} />{name(entry)}</strong>
    {/if}
    <div class="actions">
      <button type="button" class="m3-state-layer" disabled={index === 0} aria-label={t.navUp} title={t.navUp}
        onclick={() => move(entry, -1)}>↑</button>
      <button type="button" class="m3-state-layer" disabled={index + 1 === total} aria-label={t.navDown} title={t.navDown}
        onclick={() => move(entry, 1)}>↓</button>
      {#if custom || (group && entry.key !== "more")}
        <button type="button" class="m3-state-layer" aria-label={t.navRemove} title={t.navRemove} onclick={() => remove(entry.key)}>×</button>
      {/if}
    </div>
    {#if !group}
      <select aria-label={t.navTop} value={entry.group || ""} onchange={e => reassign(entry, e.currentTarget.value)}>
        <option value="">{t.navTop}</option>
        {#each groups as g}<option value={g.key}>{name(g)}</option>{/each}
      </select>
    {/if}
    {#if custom}
      <div class="options">
        <input type="url" placeholder="https://" aria-label="URL" maxlength="2048" bind:value={entry.url} oninput={changed} />
        <label><input type="checkbox" bind:checked={entry.blank} onchange={changed} />{t.navNewWindow}</label>
      </div>
    {/if}
  </div>
{/snippet}

<div>
  <p>{t.navExplain}</p>
  {#if ready}
    <fieldset disabled={busy}>
      <div class="preview-header">
        <strong>{t.navPreview}</strong>
        <button type="button" aria-pressed={!mobile} onclick={() => mobile = false}>{t.desktopPreview}</button>
        <button type="button" aria-pressed={mobile} onclick={() => mobile = true}>{t.mobilePreview}</button>
      </div>
      <div class="preview" class:mobile>
        {#each links as item}
          <button type="button" class="m3-state-layer" aria-expanded={item.children ? preview === item.pageKey : undefined}
            onclick={() => preview = preview === item.pageKey ? "" : item.pageKey || ""}>
            {#if item.icon}<Icon icon={item.icon} />{/if}{item.name}{item.children ? " ⌄" : ""}
          </button>
          {#if preview === item.pageKey && item.children}
            <div class="submenu">
              {#each item.children as child}
                <span>{#if child.icon}<Icon icon={child.icon} />{/if}{child.name}</span>
              {/each}
            </div>
          {/if}
        {/each}
      </div>
      {#each roots as root, i (root.key)}
        {@render row(root, i, roots.length)}
        {#if navGroup(root.key)}
          {@const items = entries.filter(e => e.group === root.key)}
          {#each items as child, j (child.key)}{@render row(child, j, items.length)}{/each}
        {/if}
      {/each}
      <div class="tools">
        <button type="button" class="m3-state-layer" onclick={() => add("group")}>+ {t.navNewGroup}</button>
        <button type="button" class="m3-state-layer" onclick={() => add("link")}>+ {t.navNewLink}</button>
        <button type="button" class="m3-state-layer" onclick={restore}>{t.navReset}</button>
        <button type="button" class="m3-state-layer primary" onclick={save}>{busy ? ui.busy : t.navSave}</button>
      </div>
    </fieldset>
  {:else if busy}
    <AdminProgress compact label={getAdminText(lang).opening.section.replace("{section}", t.navTitle)}/>
  {/if}
  {#if error}<p role="alert">{error} <button type="button" onclick={load}>{ui.retry}</button></p>{/if}
  {#if saved}<p role="status">{t.navSaved}</p>{/if}
</div>

<style>
  fieldset { min-width: 0; container-type: inline-size; }
  p { color: var(--on-surface-variant); font-size: .82rem; margin-block: .45rem; line-height: 1.6; }
  .preview-header, .preview, .tools, .options, .entry, .actions, label, strong, button, .submenu, .submenu span { display: flex; align-items: center; gap: .45rem; flex-wrap: wrap; }
  .preview-header { margin-block: .5rem; }
  .preview-header strong { margin-inline-end: auto; }
  .preview { border-radius: 1rem; background: var(--surface-container); padding: .55rem; margin-bottom: .9rem; }
  .preview.mobile { max-width: 21rem; flex-direction: column; align-items: stretch; gap: .15rem; }
  .preview button { color: var(--on-surface); overflow-wrap: anywhere; padding-inline: .6rem; }
  .mobile button { justify-content: flex-start; }
  .submenu { border-radius: 1rem; background: var(--surface); padding: .7rem; order: 1; width: 100%; }
  .mobile .submenu { order: 0; align-items: stretch; flex-direction: column; padding-inline-start: 1.2rem; }
  .submenu span { padding: .35rem; overflow-wrap: anywhere; }
  .entry { margin-block: .28rem; gap: .22rem; padding: .25rem .45rem; border-radius: .85rem; background: var(--surface-container-low); }
  .entry.child { margin-inline-start: 1.45rem; }
  .entry.group { background: var(--secondary-container); color: var(--on-secondary-container); }
  .entry.drop { outline: 2px solid var(--primary); }
  .entry strong, .entry .label { flex: 1; min-width: 4rem; overflow-wrap: anywhere; }
  .entry :global(svg), .preview :global(svg) { width: 1.2rem; height: 1.2rem; flex-shrink: 0; }
  .entry select { width: min(36%,13rem); min-width: 0; }
  input:not([type=checkbox]), select { padding: .55rem .7rem; border: 1px solid var(--outline-variant); background: var(--surface); color: var(--on-surface); border-radius: .85rem; min-height: 42px; min-width: 0; }
  button { min-height: 44px; cursor: pointer; padding: .55rem .85rem; justify-content: center; font-weight: 600; color: var(--primary); border-radius: 1.45rem; }
  button:disabled { opacity: .36; cursor: default; }
  .actions { order: 1; gap: .15rem; }
  .actions button, .handle { font-size: 1.2rem; padding: 0; width: 42px; }
  button.handle { cursor: grab; color: var(--on-surface-variant); }
  .primary, [aria-pressed=true], .preview button[aria-expanded=true] { color: var(--on-primary); background: var(--primary); }
  .tools { margin-top: 1rem; justify-content: flex-end; }
  .options { flex-basis: 100%; order: 2; }
  .options input[type=url] { flex: 1; }
  label { min-height: 44px; }
  [role=alert] { color: var(--error); }
  [role=status] { color: var(--primary); }
  @container (max-width: 33rem) {
    .entry select { order: 2; width: 100%; }
    .entry { padding: .35rem; }
    .entry.child { margin-inline-start: .6rem; }
    button.handle { width: 28px; }
    input:not([type=checkbox]), select { font-size: 1rem; }
    .actions { margin-inline-start: auto; }
  }
</style>

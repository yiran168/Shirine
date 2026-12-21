<script lang="ts">
  import CollectionFrame from "./CollectionFrame.svelte";
  import type { CollectionProps } from "./registry";
  import { compassData, type CompassShelf } from "@/data/compass";
  import { moveItem } from "@utils/collection-editor";
  import { workspaceText } from "@i18n/workspace";

  let { items = $bindable(), lang, save, saving }: CollectionProps = $props();
  const rows = $derived(items as CompassShelf[]);
  function reset() {
    rows.splice(0, rows.length, ...structuredClone(compassData));
  }
  function addEntry(shelf: CompassShelf) {
    shelf.entries ??= [];
    shelf.entries.push({
      label: "新站点", href: "https://", note: "一句话说明", icon: "material-symbols:link-rounded",
    });
  }

  function add() {
    rows.push({
      key: "shelf_" + Date.now().toString(36),
      name: "新建导航分组",
      icon: "material-symbols:folder-outline-rounded",
      blurb: "分组说明描述",
      entries: [
        { label: "示例站点", href: "https://example.com", note: "站点描述", icon: "material-symbols:link-rounded" },
      ],
    });
  }
</script>

<CollectionFrame section="compass" title="站点罗盘导航" saveLabel="保存罗盘设置" addLabel="新增导航分组"
  bind:items {lang} {save} {saving} {add} {reset}>
  {#snippet summary(idx)}
    {@const item = rows[idx]}
    <span>{item.name}</span>
  {/snippet}
  {#snippet children(idx)}
    {@const item = rows[idx]}
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-2 flex-1">
        <div>
          <label for="config-shelf-name-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block">分组名称</label>
          <input id="config-shelf-name-{idx}"
            type="text"
            bind:value={item.name}
            placeholder="如 Development"
            class="w-full px-3 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] text-xs font-bold outline-none"
          />
        </div>
        <div>
          <label for="config-shelf-key-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block">分组唯一 Key</label>
          <input id="config-shelf-key-{idx}"
            type="text"
            bind:value={item.key}
            placeholder="如 dev"
            class="w-full px-3 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] text-xs font-mono outline-none"
          />
        </div>
        <div>
          <label for="config-shelf-blurb-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block">分组描述 (Blurb)</label>
          <input id="config-shelf-blurb-{idx}"
            type="text"
            bind:value={item.blurb}
            placeholder="分组副说明"
            class="w-full px-3 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] text-xs outline-none"
          />
        </div>
      </div>
    <button type="button" onclick={() => addEntry(item)} class="rounded-full text-primary text-sm min-h-11 px-3 m3-state-layer">
      + {workspaceText(lang).listSite}
    </button>
    <!-- Entries -->
    {#if item.entries && item.entries.length > 0}
      <div class="space-y-2">
        {#each item.entries as entry, entryIdx}
          <div class="flex flex-wrap sm:flex-nowrap items-center gap-2 p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--outline-variant)]/20 text-xs">
            <div class="w-full sm:w-1/4">
              <label for="config-entry-label-{idx}-{entryIdx}" class="text-[9px] text-[var(--on-surface-variant)] block">网站名称</label>
              <input id="config-entry-label-{idx}-{entryIdx}"
                type="text"
                bind:value={entry.label}
                placeholder="GitHub"
                class="w-full px-2.5 py-1 rounded-md border border-[var(--outline-variant)]/20 bg-[var(--surface-container-low)] outline-none"
              />
            </div>
            <div class="w-full sm:w-1/3">
              <label for="config-entry-href-{idx}-{entryIdx}" class="text-[9px] text-[var(--on-surface-variant)] block">网址 URL</label>
              <input id="config-entry-href-{idx}-{entryIdx}"
                type="text"
                bind:value={entry.href}
                placeholder="https://..."
                class="w-full px-2.5 py-1 rounded-md border border-[var(--outline-variant)]/20 bg-[var(--surface-container-low)] outline-none font-mono"
              />
            </div>
            <div class="w-full sm:w-1/4">
              <label for="config-entry-note-{idx}-{entryIdx}" class="text-[9px] text-[var(--on-surface-variant)] block">简短说明</label>
              <input id="config-entry-note-{idx}-{entryIdx}"
                type="text"
                bind:value={entry.note}
                placeholder="代码托管与开源协作"
                class="w-full px-2.5 py-1 rounded-md border border-[var(--outline-variant)]/20 bg-[var(--surface-container-low)] outline-none"
              />
            </div>
            <div class="w-full sm:w-1/6">
              <label for="config-entry-icon-{idx}-{entryIdx}" class="text-[9px] text-[var(--on-surface-variant)] block">图标 (Iconify)</label>
              <input id="config-entry-icon-{idx}-{entryIdx}"
                type="text"
                bind:value={entry.icon}
                placeholder="fa6-brands:github"
                class="w-full px-2.5 py-1 rounded-md border border-[var(--outline-variant)]/20 bg-[var(--surface-container-low)] outline-none font-mono"
              />
            </div>
            <div class="flex items-center gap-0.5 mt-3 shrink-0">
              <button
                type="button"
                onclick={() => moveItem(item.entries, entryIdx, entryIdx - 1)}
                disabled={entryIdx === 0}
                class="p-1 text-[var(--on-surface-variant)] hover:bg-[var(--surface-container)] rounded-md transition-colors disabled:opacity-30"
                title="上移站点"
              >
                <svg class="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 15l7-7 7 7"/></svg>
              </button>
              <button
                type="button"
                onclick={() => moveItem(item.entries, entryIdx, entryIdx + 1)}
                disabled={entryIdx === item.entries.length - 1}
                class="p-1 text-[var(--on-surface-variant)] hover:bg-[var(--surface-container)] rounded-md transition-colors disabled:opacity-30"
                title="下移站点"
              >
                <svg class="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"/></svg>
              </button>
              <button
                type="button"
                onclick={() => item.entries.splice(entryIdx, 1)}
                class="p-1 text-error hover:bg-error/10 rounded-md transition-colors"
                title="删除此站点"
              >
                <svg class="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/></svg>
              </button>
            </div>
          </div>
        {/each}
      </div>
    {:else}
      <p class="text-xs text-[var(--on-surface-variant)] italic">该分组下暂无站点磁贴，请点击右上角「+ 添站」添加</p>
    {/if}
  {/snippet}
</CollectionFrame>

<script lang="ts">
  import CollectionFrame from "./CollectionFrame.svelte";
  import type { CollectionProps } from "./registry";
  import { categories } from "@utils/collection-editor";
  import type { DeviceItem } from "@/types/devicesConfig";

  let { items = $bindable(), lang, save, saving }: CollectionProps = $props();
  const rows = $derived(items as DeviceItem[]);
  const names = $derived(categories(rows, ["desk", "mobile", "audio", "peripheral", "other"]));

  function add() {
    rows.push({
      id: "dev_" + Date.now().toString(36),
      name: "新设备",
      brand: "Apple",
      category: "desk",
      status: "active",
      specs: "配置说明",
      description: "日常工作与使用体验描述...",
      icon: "material-symbols:laptop-mac-rounded",
      image: "",
      featured: false,
      year: String(new Date().getFullYear()),
      link: "https://",
      enable: true,
    });
  }
</script>

<CollectionFrame section="devices" title="我的设备管理" saveLabel="保存设备设置" addLabel="新增设备"
  bind:items {lang} {save} {saving} {add}>
  {#snippet summary(idx)}
    {@const item = rows[idx]}
    <span class="font-bold text-sm text-[var(--on-surface)]">{item.name || "未命名设备"}</span>
    {#if item.brand}<span class="text-xs text-[var(--on-surface-variant)]">({item.brand})</span>{/if}
    {#if item.featured}<span class="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-600 font-semibold">精选</span>{/if}
    {#if item.enable === false}<span class="text-[10px] px-2 py-0.5 rounded-full bg-error/15 text-error font-semibold">已禁用</span>{/if}
  {/snippet}
  {#snippet children(idx)}
    {@const item = rows[idx]}
    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
      <div>
        <label for="config-device-id-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">设备标识 (ID)</label>
        <input id="config-device-id-{idx}"
          type="text"
          bind:value={item.id}
          placeholder="如 macbook-pro"
          class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] font-mono outline-none"
        />
      </div>
      <div>
        <label for="config-device-name-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">设备名称 (Name)</label>
        <input id="config-device-name-{idx}"
          type="text"
          bind:value={item.name}
          placeholder="MacBook Pro 16寸"
          class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] font-bold outline-none"
        />
      </div>
      <div>
        <label for="config-device-brand-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">品牌 (Brand)</label>
        <input id="config-device-brand-{idx}"
          type="text"
          bind:value={item.brand}
          placeholder="如 Apple / Sony"
          class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none"
        />
      </div>
      <div>
        <label for="config-device-category-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">类别 (Category)</label>
        <input id="config-device-category-{idx}"
          type="text"
          list="device-categories-list"
          bind:value={item.category}
          placeholder="如 desk / mobile / audio / peripheral"
          class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none"
        />
        <datalist id="device-categories-list">
          {#each names as cat}
            <option value={cat}>{cat}</option>
          {/each}
        </datalist>
        {#if names.length > 0}
          <div class="flex flex-wrap gap-1 mt-1.5">
            {#each names as cat}
              <button
                type="button"
                onclick={() => (item.category = cat)}
                class="text-[9px] px-2 py-0.5 rounded-md transition-colors {item.category === cat ? 'bg-primary text-on-primary font-bold' : 'bg-[var(--surface-container-high)] text-[var(--on-surface-variant)] hover:bg-primary/20 hover:text-primary'}"
              >
                {cat}
              </button>
            {/each}
          </div>
        {/if}
      </div>
    </div>

    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
      <div>
        <label for="config-device-status-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">使用状态 (Status)</label>
        <select id="config-device-status-{idx}"
          bind:value={item.status}
          class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none"
        >
          <option value="active">主力在用 (active)</option>
          <option value="backup">备用闲置 (backup)</option>
          <option value="wishlist">心愿清单 (wishlist)</option>
          <option value="retired">已退役 (retired)</option>
        </select>
      </div>
      <div>
        <label for="config-device-specs-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">配置参数 (Specs)</label>
        <input id="config-device-specs-{idx}"
          type="text"
          bind:value={item.specs}
          placeholder="如 M3 Max / 64GB / 2TB"
          class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none"
        />
      </div>
      <div>
        <label for="config-device-icon-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">图标 (Iconify)</label>
        <input id="config-device-icon-{idx}"
          type="text"
          bind:value={item.icon}
          placeholder="material-symbols:laptop-mac-rounded"
          class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none font-mono"
        />
      </div>
      <div>
        <label for="config-device-year-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">购置年份 (Year)</label>
        <input id="config-device-year-{idx}"
          type="text"
          bind:value={item.year}
          placeholder="2024"
          class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none"
        />
      </div>
    </div>

    <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
      <div>
        <label for="config-device-image-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">设备封面图片 URL (Image, 可选)</label>
        <input id="config-device-image-{idx}"
          type="text"
          bind:value={item.image}
          placeholder="/assets/devices/..."
          class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none"
        />
      </div>
      <div>
        <label for="config-device-description-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">使用感受与体验 (Description)</label>
        <input id="config-device-description-{idx}"
          type="text"
          bind:value={item.description}
          placeholder="日常使用体验与评价..."
          class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none"
        />
      </div>
      <div>
        <label for="config-device-link-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">外链或购买地址 (Link, 可选)</label>
        <input id="config-device-link-{idx}"
          type="text"
          bind:value={item.link}
          placeholder="https://..."
          class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none font-mono"
        />
      </div>
    </div>

    <div class="flex items-center gap-6 pt-1 text-xs">
      <label class="flex items-center gap-2 cursor-pointer font-medium">
        <input type="checkbox" bind:checked={item.featured} class="w-4 h-4 text-primary rounded" />
        <span>设为主力精选</span>
      </label>
      <label class="flex items-center gap-2 cursor-pointer font-medium">
        <input
          type="checkbox"
          checked={item.enable !== false}
          onchange={(e) => { item.enable = (e.target as HTMLInputElement).checked; }}
          class="w-4 h-4 text-primary rounded"
        />
        <span>在前台展示此设备</span>
      </label>
    </div>
  {/snippet}
</CollectionFrame>

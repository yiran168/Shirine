<script lang="ts">
  import CollectionFrame from "./CollectionFrame.svelte";
  import type { CollectionProps } from "./registry";
  import { categories } from "@utils/collection-editor";
  import type { TimelineItem } from "@/types/timelineConfig";

  let { items = $bindable(), lang, save, saving }: CollectionProps = $props();
  const rows = $derived(items as TimelineItem[]);
  const names = $derived(categories(rows, ["milestone", "career", "project", "education", "life"]));

  function add() {
    rows.unshift({
      title: "新事件节点",
      date: new Date().toISOString().slice(0, 7).replace("-", "."),
      category: "milestone",
      subtitle: "自我突破",
      location: "",
      description: "记录新的事件、职位或项目成就...",
      highlights: ["关键成就要点 1", "关键成就要点 2"],
      tags: ["Astro", "Svelte"],
      icon: "material-symbols:rocket-launch-rounded",
      featured: false,
      enable: true,
    });
  }
</script>

<CollectionFrame section="timeline" title="时间线事件管理" saveLabel="保存时间线设置" addLabel="新增事件节点"
  bind:items {lang} {save} {saving} {add}>
  {#snippet summary(idx)}
    {@const item = rows[idx]}
    <span class="font-bold text-sm text-[var(--on-surface)]">{item.title || "未命名节点"}</span>
    {#if item.date}<span class="text-xs text-primary font-mono font-semibold">({item.date})</span>{/if}
    {#if item.category}<span class="text-[10px] px-2 py-0.5 rounded-full bg-[var(--surface-container-high)] text-[var(--on-surface-variant)] font-medium">{item.category}</span>{/if}
    {#if item.featured}<span class="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-600 font-semibold">精选高亮</span>{/if}
    {#if item.enable === false}<span class="text-[10px] px-2 py-0.5 rounded-full bg-error/15 text-error font-semibold">已禁用</span>{/if}
  {/snippet}
  {#snippet children(idx)}
    {@const item = rows[idx]}
    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
      <div>
        <label for="config-timeline-title-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">事件标题 (Title) *</label>
        <input id="config-timeline-title-{idx}"
          type="text"
          bind:value={item.title}
          placeholder="如 Architecture Upgrade"
          class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none font-bold"
        />
      </div>
      <div>
        <label for="config-timeline-date-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">发生时间 (Date) *</label>
        <input id="config-timeline-date-{idx}"
          type="text"
          bind:value={item.date}
          placeholder="如 2026.08 或 2025.03 – 至今"
          class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none font-mono"
        />
      </div>
      <div>
        <label for="config-timeline-subtitle-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">副标题/机构 (Subtitle)</label>
        <input id="config-timeline-subtitle-{idx}"
          type="text"
          bind:value={item.subtitle}
          placeholder="如 Technology Lab 或 开源项目"
          class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none"
        />
      </div>
      <div>
        <label for="config-timeline-location-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">地点/坐标 (Location)</label>
        <input id="config-timeline-location-{idx}"
          type="text"
          bind:value={item.location}
          placeholder="如 Tokyo, Japan"
          class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none"
        />
      </div>
    </div>

    <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
      <div>
        <label for="config-timeline-category-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">事件分类 (Category)</label>
        <input id="config-timeline-category-{idx}"
          type="text"
          list="timeline-category-list"
          bind:value={item.category}
          placeholder="milestone / career / project / education / life"
          class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none"
        />
        <datalist id="timeline-category-list">
          {#each names as cat}
            <option value={cat}></option>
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
      <div>
        <label for="config-timeline-icon-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">图标 (Iconify)</label>
        <input id="config-timeline-icon-{idx}"
          type="text"
          bind:value={item.icon}
          placeholder="material-symbols:rocket-launch-rounded"
          class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none font-mono"
        />
      </div>
      <div>
        <label for="config-timeline-tags-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">技术或标签 (Tags，以英文逗号分隔)</label>
        <input id="config-timeline-tags-{idx}"
          type="text"
          value={Array.isArray(item.tags) ? item.tags.join(", ") : (item.tags || "")}
          oninput={(e) => {
            item.tags = (e.target as HTMLInputElement).value
              .split(/[,，]/)
              .map((s) => s.trim())
              .filter(Boolean);
          }}
          placeholder="Astro, Svelte 5, M3E, Tailwind"
          class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none"
        />
      </div>
    </div>

    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
      <div>
        <label for="config-timeline-description-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">详细描述 (Description)</label>
        <textarea id="config-timeline-description-{idx}"
          bind:value={item.description}
          rows="3"
          placeholder="记录该事件节点的详细内容、心得感悟与历程背景..."
          class="w-full p-2.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none resize-none"
        ></textarea>
      </div>
      <div>
        <label for="config-timeline-highlights-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">成就有利点/核心亮点 (Highlights，每行一条)</label>
        <textarea id="config-timeline-highlights-{idx}"
          value={Array.isArray(item.highlights) ? item.highlights.join("\n") : (item.highlights || "")}
          oninput={(e) => {
            item.highlights = (e.target as HTMLTextAreaElement).value
              .split("\n")
              .map((s) => s.trim())
              .filter(Boolean);
          }}
          rows="3"
          placeholder="亮点 1: 升级了全新核心架构&#10;亮点 2: 提高了运行效率 40%"
          class="w-full p-2.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none font-mono"
        ></textarea>
      </div>
    </div>

    <div class="flex items-center gap-6 pt-1 text-xs">
      <label class="flex items-center gap-2 cursor-pointer font-medium">
        <input type="checkbox" bind:checked={item.featured} class="w-4 h-4 text-amber-500 rounded" />
        <span>⭐ 设为重要里程碑高亮 (Featured)</span>
      </label>
      <label class="flex items-center gap-2 cursor-pointer font-medium">
        <input
          type="checkbox"
          checked={item.enable !== false}
          onchange={(e) => { item.enable = (e.target as HTMLInputElement).checked; }}
          class="w-4 h-4 text-primary rounded"
        />
        <span>在前台展示此时间线节点</span>
      </label>
    </div>
  {/snippet}
</CollectionFrame>

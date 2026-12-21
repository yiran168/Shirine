<script lang="ts">
  import CollectionFrame from "./CollectionFrame.svelte";
  import type { CollectionProps } from "./registry";
  import { categories } from "@utils/collection-editor";
  import type { ProjectItem } from "@/types/projectsConfig";

  let { items = $bindable(), lang, save, saving }: CollectionProps = $props();
  const rows = $derived(items as ProjectItem[]);
  const names = $derived(categories(rows));

  function add() {
    rows.push({
      key: "proj_" + Date.now().toString(36),
      title: "新项目",
      summary: "项目简要描述...",
      category: "theme",
      phase: "building",
      technologies: ["TypeScript", "Svelte"],
      icon: "material-symbols:deployed-code-outline-rounded",
      cover: "/assets/images/demo-avatar.webp",
      coverAlt: "项目封面预览",
      featured: false,
      pinned: false,
      website: "",
      repository: "https://github.com",
      year: String(new Date().getFullYear()),
      enable: true,
    });
  }
</script>

<CollectionFrame section="projects" title="精选项目管理" saveLabel="保存项目设置" addLabel="新增项目"
  bind:items {lang} {save} {saving} {add}>
  {#snippet summary(idx)}
    {@const item = rows[idx]}
    <span class="font-bold text-sm text-[var(--on-surface)]">{item.title || "未命名项目"}</span>
    {#if item.pinned}<span class="text-[10px] px-2 py-0.5 rounded-full bg-primary/15 text-primary font-semibold flex items-center gap-1">📌 置顶</span>{/if}
    {#if item.featured}<span class="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-600 font-semibold flex items-center gap-1">⭐ 精选</span>{/if}
    {#if item.enable === false}<span class="text-[10px] px-2 py-0.5 rounded-full bg-error/15 text-error font-semibold">已禁用</span>{/if}
  {/snippet}
  {#snippet children(idx)}
    {@const item = rows[idx]}
    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
      <div>
        <label for="config-project-key-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">项目唯一标识 (Key)</label>
        <input id="config-project-key-{idx}"
          type="text"
          bind:value={item.key}
          placeholder="如 shirine"
          class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] font-mono outline-none"
        />
      </div>
      <div>
        <label for="config-project-title-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">项目名称 (Title)</label>
        <input id="config-project-title-{idx}"
          type="text"
          bind:value={item.title}
          placeholder="项目名"
          class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] font-bold outline-none"
        />
      </div>
      <div>
        <label for="config-project-category-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">所属分类 (Category)</label>
        <input id="config-project-category-{idx}"
          type="text"
          list="project-categories-list"
          bind:value={item.category}
          placeholder="如 theme / android / web"
          class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none"
        />
        <datalist id="project-categories-list">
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
      <div>
        <label for="config-project-phase-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">研发阶段 (Phase)</label>
        <select id="config-project-phase-{idx}"
          bind:value={item.phase}
          class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none"
        >
          <option value="building">建设中 (building)</option>
          <option value="shipped">已发布 (shipped)</option>
          <option value="planning">规划中 (planning)</option>
          <option value="archived">已归档 (archived)</option>
        </select>
      </div>
    </div>

    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
      <div>
        <label for="config-project-cover-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">封面图片 URL (Cover)</label>
        <input id="config-project-cover-{idx}"
          type="text"
          bind:value={item.cover}
          placeholder="/assets/projects/..."
          class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none"
        />
      </div>
      <div>
        <label for="config-project-website-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">项目官网/访问链接 (Website)</label>
        <input id="config-project-website-{idx}"
          type="text"
          bind:value={item.website}
          placeholder="https://..."
          class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none font-mono"
        />
      </div>
      <div>
        <label for="config-project-repository-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">开源仓库或链接 (Repository)</label>
        <input id="config-project-repository-{idx}"
          type="text"
          bind:value={item.repository}
          placeholder="https://github.com/..."
          class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none font-mono"
        />
      </div>
      <div>
        <label for="config-project-icon-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">图标 (Iconify)</label>
        <input id="config-project-icon-{idx}"
          type="text"
          bind:value={item.icon}
          placeholder="material-symbols:deployed-code-outline-rounded"
          class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none font-mono"
        />
      </div>
    </div>

    <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
      <div class="sm:col-span-2">
        <label for="config-project-technologies-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">技术栈标签 (Technologies，以英文逗号分隔)</label>
        <input id="config-project-technologies-{idx}"
          type="text"
          value={Array.isArray(item.technologies) ? item.technologies.join(", ") : (item.technologies || "")}
          oninput={(e) => {
            item.technologies = (e.target as HTMLInputElement).value
              .split(/[,，]/)
              .map((s) => s.trim())
              .filter(Boolean);
          }}
          placeholder="TypeScript, Astro, Svelte, Tailwind CSS"
          class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none"
        />
      </div>
      <div>
        <label for="config-project-year-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">年份 (Year)</label>
        <input id="config-project-year-{idx}"
          type="text"
          bind:value={item.year}
          placeholder="2026"
          class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none"
        />
      </div>
    </div>

    <div class="grid grid-cols-1 gap-3 text-xs">
      <div>
        <label for="config-project-summary-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">项目描述 (Summary)</label>
        <input id="config-project-summary-{idx}"
          type="text"
          bind:value={item.summary}
          placeholder="项目一句话介绍与亮点..."
          class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none"
        />
      </div>
    </div>

    <div class="flex items-center gap-6 pt-1 text-xs">
      <label class="flex items-center gap-2 cursor-pointer font-medium">
        <input type="checkbox" bind:checked={item.pinned} class="w-4 h-4 text-primary rounded" />
        <span>📌 置顶排序 (Pinned)</span>
      </label>
      <label class="flex items-center gap-2 cursor-pointer font-medium">
        <input type="checkbox" bind:checked={item.featured} class="w-4 h-4 text-amber-500 rounded" />
        <span>⭐ 设为精选 (Featured)</span>
      </label>
      <label class="flex items-center gap-2 cursor-pointer font-medium">
        <input
          type="checkbox"
          checked={item.enable !== false}
          onchange={(e) => { item.enable = (e.target as HTMLInputElement).checked; }}
          class="w-4 h-4 text-primary rounded"
        />
        <span>在前台展示此项目</span>
      </label>
    </div>
  {/snippet}
</CollectionFrame>

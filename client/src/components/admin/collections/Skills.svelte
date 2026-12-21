<script lang="ts">
  import CollectionFrame from "./CollectionFrame.svelte";
  import type { CollectionProps } from "./registry";
  import { categories } from "@utils/collection-editor";
  import type { SkillItem } from "@/types/skillsConfig";

  let { items = $bindable(), lang, save, saving }: CollectionProps = $props();
  const rows = $derived(items as SkillItem[]);
  const names = $derived(categories(rows, ["frontend", "backend", "tooling", "design", "other"]));

  function add() {
    rows.push({
      name: "新技能",
      description: "技能描述与熟练度说明...",
      icon: "simple-icons:typescript",
      category: "frontend",
      level: "advanced",
      enable: true,
    });
  }
</script>

<CollectionFrame section="skills" title="技能清单管理" saveLabel="保存技能设置" addLabel="新增技能"
  bind:items {lang} {save} {saving} {add}>
  {#snippet summary(idx)}
    {@const item = rows[idx]}
    <span class="font-bold text-sm text-[var(--on-surface)]">{item.name || "未命名技能"}</span>
    {#if item.level}<span class="text-[10px] px-2 py-0.5 rounded-full bg-primary/15 text-primary font-semibold">{item.level}</span>{/if}
    {#if item.enable === false}<span class="text-[10px] px-2 py-0.5 rounded-full bg-error/15 text-error font-semibold">已禁用</span>{/if}
  {/snippet}
  {#snippet children(idx)}
    {@const item = rows[idx]}
    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
      <div>
        <label for="config-skill-name-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">技能名称 (Name)</label>
        <input id="config-skill-name-{idx}"
          type="text"
          bind:value={item.name}
          placeholder="如 TypeScript"
          class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] font-bold outline-none"
        />
      </div>
      <div>
        <label for="config-skill-category-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">所属技术类别 (Category)</label>
        <input id="config-skill-category-{idx}"
          type="text"
          list="skill-categories-list"
          bind:value={item.category}
          placeholder="如 frontend / backend / tooling / design"
          class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none"
        />
        <datalist id="skill-categories-list">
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
        <label for="config-skill-level-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">熟练程度 (Level)</label>
        <select id="config-skill-level-{idx}"
          bind:value={item.level}
          class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none font-medium"
        >
          <option value="expert">精通 (expert)</option>
          <option value="advanced">熟练 (advanced)</option>
          <option value="intermediate">掌握 (intermediate)</option>
          <option value="beginner">入门 (beginner)</option>
        </select>
      </div>
      <div>
        <label for="config-skill-icon-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">图标 (Iconify)</label>
        <input id="config-skill-icon-{idx}"
          type="text"
          bind:value={item.icon}
          placeholder="simple-icons:typescript"
          class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none font-mono"
        />
      </div>
    </div>

    <div class="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs pt-1">
      <div class="sm:col-span-3">
        <label for="config-skill-description-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">技能描述 (Description)</label>
        <input id="config-skill-description-{idx}"
          type="text"
          bind:value={item.description}
          placeholder="简短描述应用场景与经验..."
          class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none"
        />
      </div>
      <div class="flex items-end pb-1.5">
        <label class="flex items-center gap-2 cursor-pointer font-medium">
          <input
            type="checkbox"
            checked={item.enable !== false}
            onchange={(e) => { item.enable = (e.target as HTMLInputElement).checked; }}
            class="w-4 h-4 text-primary rounded"
          />
          <span>在前台展示此项</span>
        </label>
      </div>
    </div>
  {/snippet}
</CollectionFrame>

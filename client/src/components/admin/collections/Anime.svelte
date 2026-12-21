<script lang="ts">
  import CollectionFrame from "./CollectionFrame.svelte";
  import type { CollectionProps } from "./registry";
  import { animeData, type AnimeItem } from "@/data/anime";

  let { items = $bindable(), lang, save, saving }: CollectionProps = $props();
  const rows = $derived(items as AnimeItem[]);
  function reset() {
    rows.splice(0, rows.length, ...structuredClone(animeData));
  }

  function add() {
    rows.push({
      title: "新番剧",
      cover: "/assets/images/demo-avatar.webp",
      link: "https://",
      status: "watching",
      rating: 9.0,
      progress: { watched: 1, total: 12 },
      description: "番剧感想...",
      year: String(new Date().getFullYear()),
      studio: "动画公司",
      genres: ["动画", "日常"],
    });
  }
</script>

<CollectionFrame section="anime" title="番剧追番清单" saveLabel="保存追番列表" addLabel="新增追番条目"
  bind:items {lang} {save} {saving} {add} {reset}>
  {#snippet summary(idx)}
    {@const item = rows[idx]}
    <span>{item.title}</span>
  {/snippet}
  {#snippet children(idx)}
    {@const item = rows[idx]}
      <div class="flex items-center gap-3 flex-1">
        <img
          src={item.cover || "/assets/images/demo-avatar.webp"}
          alt={item.title}
          class="w-12 h-16 rounded-lg object-cover bg-[var(--surface-container)] shrink-0"
        />
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 flex-1">
          <div>
            <label for="config-anime-title-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block">番剧名称</label>
            <input id="config-anime-title-{idx}"
              type="text"
              bind:value={item.title}
              placeholder="番剧中文/原名"
              class="w-full px-2.5 py-1 rounded-md border border-[var(--outline-variant)]/30 bg-[var(--surface)] text-xs font-bold outline-none"
            />
          </div>
          <div>
            <label for="config-anime-status-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block">追番状态</label>
            <select id="config-anime-status-{idx}"
              bind:value={item.status}
              class="w-full px-2.5 py-1 rounded-md border border-[var(--outline-variant)]/30 bg-[var(--surface)] text-xs outline-none"
            >
              <option value="watching">在看 (watching)</option>
              <option value="completed">看过 (completed)</option>
              <option value="planned">想看 (planned)</option>
              <option value="onHold">搁置 (onHold)</option>
              <option value="dropped">抛弃 (dropped)</option>
            </select>
          </div>
          <div>
            <label for="config-anime-rating-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block">个人评分 (0-10)</label>
            <input id="config-anime-rating-{idx}"
              type="number"
              step="0.1"
              min="0"
              max="10"
              bind:value={item.rating}
              class="w-full px-2.5 py-1 rounded-md border border-[var(--outline-variant)]/30 bg-[var(--surface)] text-xs font-bold text-amber-500 outline-none"
            />
          </div>
          <div>
            <label for="config-anime-progress-watched-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block">进度 (已看 / 总集数)</label>
            <div class="flex items-center gap-1">
              <input id="config-anime-progress-watched-{idx}"
                type="number"
                bind:value={item.progress.watched}
                class="w-1/2 px-2 py-1 rounded-md border border-[var(--outline-variant)]/30 bg-[var(--surface)] text-xs outline-none text-center"
              />
              <span class="text-xs text-[var(--on-surface-variant)]">/</span>
              <input aria-label="总集数"
                type="number"
                bind:value={item.progress.total}
                class="w-1/2 px-2 py-1 rounded-md border border-[var(--outline-variant)]/30 bg-[var(--surface)] text-xs outline-none text-center"
              />
            </div>
          </div>
        </div>
      </div>
    <div class="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 border-t border-[var(--outline-variant)]/10 text-xs">
      <div>
        <label for="config-anime-cover-{idx}" class="text-[9px] text-[var(--on-surface-variant)] block">封面图片 URL</label>
        <input id="config-anime-cover-{idx}"
          type="text"
          bind:value={item.cover}
          placeholder="/assets/anime/..."
          class="w-full px-2.5 py-1 rounded-md border border-[var(--outline-variant)]/20 bg-[var(--surface)] outline-none"
        />
      </div>
      <div>
        <label for="config-anime-link-{idx}" class="text-[9px] text-[var(--on-surface-variant)] block">外链播放/Bangumi 地址</label>
        <input id="config-anime-link-{idx}"
          type="text"
          bind:value={item.link}
          placeholder="https://..."
          class="w-full px-2.5 py-1 rounded-md border border-[var(--outline-variant)]/20 bg-[var(--surface)] outline-none font-mono"
        />
      </div>
      <div>
        <label for="config-anime-description-{idx}" class="text-[9px] text-[var(--on-surface-variant)] block">一句话短评/感想</label>
        <input id="config-anime-description-{idx}"
          type="text"
          bind:value={item.description}
          placeholder="番剧简评..."
          class="w-full px-2.5 py-1 rounded-md border border-[var(--outline-variant)]/20 bg-[var(--surface)] outline-none"
        />
      </div>
    </div>
  {/snippet}
</CollectionFrame>

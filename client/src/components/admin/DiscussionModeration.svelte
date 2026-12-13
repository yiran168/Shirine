<script lang="ts">
  import { onMount } from "svelte";
  import { request } from "@/services/api";
  import DiscussionPolicy from "./DiscussionPolicy.svelte";

  type Policy = "public" | "login_required" | "off";
  interface ModeratedComment {
    id: number;
    name: string;
    title: string;
    target: string;
    createdAt: number;
    images: string[];
    pinned: boolean;
    deleted: boolean;
    content: string;
    replyTo: string | null;
    likes: number;
    policy: Policy;
  }

  const policyNames = { public: "所有访客可评论", login_required: "登录后可评论", off: "评论已关闭" };
  const sourceNames: Record<string, string> = { post: "博文", moment: "动态", album: "相册" };
  let comments = $state<ModeratedComment[]>([]);
  let page = $state(1);
  let hasMore = $state(false);
  let busy = $state(true);
  let error = $state("");
  let notice = $state("");
  let editor = $state<number | null>(null);

  async function load(next = page) {
    busy = true;
    error = "";
    notice = "";
    editor = null;
    const result = await request<ModeratedComment[]>(`/discussions/moderation?page=${next}`);
    busy = false;
    if (!result.success) {
      error = result.error || "评论加载失败";
      return;
    }
    page = next;
    comments = result.data ?? [];
    hasMore = !!result.hasMore;
  }

  async function moderate(comment: ModeratedComment, remove = false) {
    if (busy || (remove && !confirm("删除这条评论的文字和图片？回复关系会保留。"))) return;
    busy = true;
    error = "";
    notice = "";
    const result = await request(`/discussions/moderation/${comment.id}`, remove
      ? { method: "DELETE" }
      : { method: "PUT", body: JSON.stringify({ pinned: !comment.pinned }) });
    if (!result.success) {
      busy = false;
      error = result.error || "操作失败";
      return;
    }
    if (remove) {
      // Refresh the parent names on surviving replies, too.
      await load();
    } else {
      comment.pinned = !comment.pinned;
      busy = false;
    }
  }

  function saved(target: string, policy: Policy) {
    for (const row of comments) if (row.target === target) row.policy = policy;
    notice = "评论设置已保存";
    editor = null;
  }

  onMount(() => { void load(); });
</script>

<section>
  <h2>评论管理</h2>
  <p>置顶评论会排在对应内容的评论区前面。删除评论会保留已有回复。</p>
  {#if error}
    <p role="alert">{error} <button type="button" onclick={() => load()}>刷新</button></p>
  {:else if busy}<p role="status">处理中…</p>
  {:else if notice}<p role="status">{notice}</p>{/if}
  {#each comments as comment (comment.id)}
    <article>
      <header>
        <strong>{comment.deleted ? "已删除" : comment.name || "访客"}</strong>
        <span>#{comment.id}</span>
        <time datetime={new Date(comment.createdAt * 1000).toISOString()}>{new Date(comment.createdAt * 1000).toLocaleString()}</time>
        {#if comment.pinned}<strong class="badge">已置顶</strong>{/if}
      </header>
      <p class="source">{sourceNames[comment.target.split(":")[0]]} · {comment.title || comment.target}</p>
      {#if comment.replyTo}<p class="source">回复 @{comment.replyTo}</p>{/if}
      {#if comment.deleted}
        <p class="body">评论已删除</p>
      {:else}
        <p class="body">{comment.content}</p>
        {#if comment.images.length}
          <details>
            <summary>查看 {comment.images.length} 张附图</summary>
            <div class="pictures">
              {#each comment.images as src}
                <img {src} alt="评论附图" loading="lazy" referrerpolicy="no-referrer" />
              {/each}
            </div>
          </details>
        {/if}
      {/if}
      <footer>
        {#if !comment.deleted}
          <span>{comment.likes} 赞</span>
          <button type="button" class="m3-state-layer" disabled={busy} onclick={() => moderate(comment)}>{comment.pinned ? "取消置顶" : "置顶"}</button>
          <button type="button" class="delete m3-state-layer" disabled={busy} onclick={() => moderate(comment, true)}>删除</button>
        {/if}
        <button type="button" class="m3-state-layer" disabled={busy} aria-expanded={editor === comment.id}
          onclick={() => { editor = editor === comment.id ? null : comment.id; notice = ""; }}>
          评论权限 · {policyNames[comment.policy]}
        </button>
      </footer>
      {#if editor === comment.id}
        <DiscussionPolicy target={comment.target} initialPolicy={comment.policy} onsaved={policy => saved(comment.target, policy)} />
      {/if}
    </article>
  {/each}
  {#if !busy && !error && !comments.length}<p>暂无评论</p>{/if}
  {#if page > 1 || hasMore}
    <nav aria-label="评论管理分页">
      <button type="button" disabled={busy || page === 1} onclick={() => load(page - 1)}>上一页</button>
      <span>第 {page} 页</span>
      <button type="button" disabled={busy || !hasMore} onclick={() => load(page + 1)}>下一页</button>
    </nav>
  {/if}
</section>

<style>
  section { padding: 1rem; overflow-wrap: anywhere; }
  h2 { font-size: 1.3rem; font-weight: 600; margin-bottom: .5rem; }
  article { padding: 1rem; margin-block: 1rem; background: var(--surface-container); border-radius: 16px; }
  header, footer, nav, .pictures { display: flex; gap: .75rem; flex-wrap: wrap; align-items: center; }
  header span, time, .source, footer span { font-size: .85rem; color: var(--on-surface-variant); }
  .source { margin-block: .4rem; }
  .body { white-space: pre-wrap; margin-block: .8rem; }
  .badge { color: var(--primary); font-size: .85rem; }
  .pictures img { max-width: min(100%, 240px); max-height: 240px; border-radius: 10px; object-fit: contain; }
  button { padding: .5rem .9rem; border-radius: 12px; background: var(--surface-container-high); min-height: 44px; }
  .delete, [role="alert"] { color: var(--error); }
  button:disabled { opacity: .4; }
  details { margin-bottom: .8rem; }
  summary { cursor: pointer; color: var(--primary); padding-block: .5rem; }
</style>

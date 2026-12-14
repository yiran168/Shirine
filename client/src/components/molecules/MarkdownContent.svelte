<script lang="ts">
	// Load Markdown and its sanitizer only when a preview or unlocked post is visible.
	// The same sanitizer runs in the server path for subsequent visits.
	let { content }: { content: string } = $props();
	const load = () => import("@utils/dynamic-markdown");
	let renderer = $state.raw(load());
</script>

{#await renderer}
	<p role="status" class="text-sm text-[var(--on-surface-variant)]">正在加载正文…</p>
{:then module}
	{@html module.renderDynamicMarkdown(content)}
{:catch}
	<p role="alert" class="text-sm">
		正文加载失败
		<button type="button" class="text-primary px-3 py-2" onclick={() => (renderer = load())}>重试</button>
	</p>
{/await}

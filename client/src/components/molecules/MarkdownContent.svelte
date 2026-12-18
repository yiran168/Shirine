<script lang="ts">
	// Load Markdown and its sanitizer only when a preview or unlocked post is visible.
	// The same sanitizer runs in the server path for subsequent visits.
	import { tick } from "svelte";
	import { enhancePreview } from "@utils/formula-runtime";
	let { content, canReload = false, onRendered }: {
		content: string;
		canReload?: boolean;
		onRendered?: (root: HTMLElement) => void;
	} = $props();
	const load = () => import("@utils/dynamic-markdown");
	let renderer = $state.raw(load());

	function enhance(node: HTMLElement, _text: string) {
		function update() {
			void tick().then(() => {
				if (!node.isConnected) return;
				enhancePreview(node);
				onRendered?.(node);
			});
		}
		update();
		return { update };
	}
</script>

{#await renderer}
	<p role="status" class="text-sm text-[var(--on-surface-variant)]">正在加载正文…</p>
{:then module}
	<div use:enhance={content}>{@html module.renderDynamicMarkdown(content)}</div>
{:catch}
	<p role="alert" class="text-sm">
		暂时无法排版，已显示原文。
		<button type="button" class="text-primary px-3 py-2" onclick={() => (renderer = load())}>重试</button>
		{#if canReload}
			<button type="button" class="text-primary px-3 py-2" onclick={() => window.location.reload()}>刷新页面</button>
		{/if}
	</p>
	<pre class="whitespace-pre-wrap break-words">{content}</pre>
{/await}

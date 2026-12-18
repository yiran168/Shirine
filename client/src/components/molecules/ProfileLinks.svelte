<script lang="ts">
import IconButton from "@components/atoms/action/IconButton.svelte";
import Icon from "@components/atoms/display/Icon.svelte";
import Tooltip from "@components/atoms/overlay/Tooltip.svelte";
import type { ProfileConfig } from "@/types/config";
import type { Snippet } from "svelte";

// All links share a single hydration boundary. The Feishu artwork comes
// from the site's own SVG slot, never from a URL in the profile settings.
let { links, children }: { links: ProfileConfig["links"]; children?: Snippet } = $props();
</script>

{#each links as item}
	<Tooltip label={item.name} placement="top">
		<IconButton href={item.url} target="_blank" rel="me noopener" label={item.name}>
			{#if item.icon === "feishu"}
				{@render children?.()}
			{:else}
				<Icon icon={item.icon} data-icon={item.icon} class="text-[1.5rem]" />
			{/if}
		</IconButton>
	</Tooltip>
{/each}

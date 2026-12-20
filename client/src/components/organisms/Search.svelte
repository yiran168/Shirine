<script lang="ts">
import IconButton from "@components/atoms/action/IconButton.svelte";
import SearchPanel from "@components/atoms/blog/SearchPanel.svelte";
import SearchBar from "@components/molecules/SearchBar.svelte";
import I18nKey from "@i18n/i18nKey";
import { i18n } from "@i18n/translation";
import { getPostUrlBySlug } from "@utils/url-utils.ts";
import { onMount, tick } from "svelte";
import { postsApi } from "@/services/api";
import { authStore } from "@/stores/auth";

let root: HTMLDivElement;
let keywordDesktop = "";
let keywordMobile = "";
let expanded = false;
let panelVisible = false;
let panelResults: { url: string; title: string; excerpt: string }[] = [];
let status = "";
let timer: ReturnType<typeof setTimeout> | undefined;
let controller: AbortController | undefined;
let lastQuery = "";

function cancel() {
	clearTimeout(timer);
	controller?.abort();
	controller = undefined;
	status = "";
	panelResults = [];
	lastQuery = "";
}

function close() {
	expanded = false;
	panelVisible = false;
	cancel();
}

function togglePanel() {
	if (panelVisible) return close();
	panelVisible = true;
	void tick().then(() => {
		if (panelVisible) root.querySelector<HTMLInputElement>("#search-panel input")?.focus();
	});
}

function schedule(keyword: string, desktop: boolean) {
	if (typeof document === "undefined") return;
	const term = keyword.trim();
	if (term && lastQuery === term) return;
	cancel();
	if (!term) {
		if (desktop) panelVisible = false;
		return;
	}
	lastQuery = term;
	const abort = new AbortController();
	controller = abort;
	timer = setTimeout(async () => {
		const response = await postsApi.list({ search: term, pageSize: 10, view: "metadata" }, abort.signal);
		if (abort.signal.aborted) return;
		if (!response?.success || !Array.isArray(response.data)) {
			status = i18n(I18nKey.searchFailed);
			lastQuery = "";
		} else {
			panelResults = response.data.map((post: {slug?: string; id: number; title: string; description?: string; excerpt?: string}) => ({
				url: getPostUrlBySlug(String(post.slug || post.id)),
				title: post.title,
				excerpt: String(post.description || post.excerpt || "").slice(0, 160),
			}));
			status = panelResults.length ? "" : i18n(I18nKey.searchNoResults);
		}
		if (desktop && expanded) panelVisible = true;
	}, 180);
}

onMount(() => {
	const events = new AbortController();
	const options = { signal: events.signal };
	const outside = (event: Event) => {
		if ((expanded || panelVisible) && !event.composedPath().includes(root)) close();
	};
	document.addEventListener("focusin", outside, options);
	document.addEventListener("click", outside, options);
	document.addEventListener("swup:visit:start", close, options);
	window.addEventListener("pagehide", close, options);
	matchMedia("(min-width: 64rem)").addEventListener("change", close, options);
	document.addEventListener("keydown", (event) => {
		if ((!expanded && !panelVisible) || event.defaultPrevented || event.isComposing) return;
		if (event.key === "Escape") {
			const launcher = expanded ? ".top-app-bar__search-shell button" : "#search-switch";
			close();
			root.querySelector<HTMLButtonElement>(launcher)?.focus({ preventScroll: true });
		} else if (event.key === "ArrowDown" && event.target instanceof HTMLInputElement && root.contains(event.target)) {
			const first = root.querySelector<HTMLAnchorElement>("#search-panel a");
			if (first) {
				event.preventDefault();
				first.focus();
			}
		}
	}, options);
	let userId = authStore.user?.id;
	const unsubscribe = authStore.subscribe(() => {
		if (userId === authStore.user?.id) return;
		userId = authStore.user?.id;
		close();
	});
	return () => { events.abort(); unsubscribe(); cancel(); };
});

$: if (expanded) schedule(keywordDesktop, true);
$: if (!expanded && panelVisible) schedule(keywordMobile, false);
</script>

<div bind:this={root} class="contents" role="search">
    <SearchBar
        bind:value={keywordDesktop}
        bind:expanded
        id="search-input-desktop"
        name="search-desktop"
        placeholder={i18n(I18nKey.search)}
        onfocus={() => schedule(keywordDesktop, true)}
    />

    <IconButton
        icon="material-symbols:search"
        label={i18n(I18nKey.search)}
        id="search-switch"
        ariaControls="search-panel"
        ariaExpanded={panelVisible}
        size="small"
        shape="round"
        onclick={togglePanel}
        class="lg:!hidden !w-10 !h-10 active:scale-90 !text-[1.25rem]"
    />

    <SearchPanel
        id="search-panel"
        open={panelVisible}
        class="float-panel absolute top-20 right-4 z-[100] shadow-2xl backdrop-blur-2xl"
        bind:query={keywordMobile}
        results={panelResults}
        {status}
        placeholder={i18n(I18nKey.search)}
        hideInputOnDesktop
    />
</div>

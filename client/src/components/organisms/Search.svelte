<script lang="ts">
import IconButton from "@components/atoms/action/IconButton.svelte";
import SearchPanel from "@components/atoms/blog/SearchPanel.svelte";
import SearchBar from "@components/molecules/SearchBar.svelte";
import I18nKey from "@i18n/i18nKey";
import { i18n } from "@i18n/translation";
import { getPostUrlBySlug } from "@utils/url-utils.ts";
import { onMount } from "svelte";
import { postsApi } from "@/services/api";
import { authStore } from "@/stores/auth";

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

function setPanelVisibility(show: boolean) {
	document.getElementById("search-panel")?.classList.toggle("float-panel-closed", !show);
}

function togglePanel() {
	const panel = document.getElementById("search-panel");
	if (!panel) return;
	const show = panel.classList.contains("float-panel-closed");
	setPanelVisibility(show);
	if (!show) cancel();
	else {
		panel.querySelector("input")?.focus();
		schedule(keywordMobile, false);
	}
}

function schedule(keyword: string, desktop: boolean) {
	if (typeof document === "undefined") return;
	const term = keyword.trim();
	if (term && lastQuery === term) return;
	cancel();
	if (!term) {
		if (desktop) setPanelVisibility(false);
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
		if (desktop && document.activeElement?.id === "search-input-desktop") setPanelVisibility(true);
	}, 180);
}

onMount(() => {
	const panel = document.getElementById("search-panel");
	const syncPanel = () => { panelVisible = Boolean(panel && !panel.classList.contains("float-panel-closed")); };
	const observer = new MutationObserver(syncPanel);
	if (panel) observer.observe(panel, { attributes: true, attributeFilter: ["class"] });
	syncPanel();
	let userId = authStore.user?.id;
	const unsubscribe = authStore.subscribe(() => {
		if (userId === authStore.user?.id) return;
		userId = authStore.user?.id;
		cancel();
		setPanelVisibility(false);
	});
	return () => { observer.disconnect(); unsubscribe(); cancel(); };
});

$: if (expanded) schedule(keywordDesktop, true);
$: if (!expanded) schedule(keywordMobile, false);
</script>

<!-- 桌面搜索：SearchBar 分子（40px 图标按钮，hover/点击展开成胶囊搜索条） -->
<SearchBar
    bind:value={keywordDesktop}
    bind:expanded
    id="search-input-desktop"
    name="search-desktop"
    placeholder={i18n(I18nKey.search)}
    onfocus={() => schedule(keywordDesktop, true)}
    oncollapse={() => { cancel(); setPanelVisibility(false); }}
/>

<!-- toggle btn for phone/tablet view -->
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

<!-- search panel（blog/SearchPanel 原子；开合由调用方 classList 控制，与 DisplaySettings 同款） -->
<SearchPanel
    id="search-panel"
    class="float-panel float-panel-closed absolute md:w-[30rem] top-20 left-4 md:left-[unset] right-4 z-[100] shadow-2xl backdrop-blur-2xl"
    bind:query={keywordMobile}
    results={panelResults}
    {status}
    placeholder={i18n(I18nKey.search)}
    hideInputOnDesktop
/>

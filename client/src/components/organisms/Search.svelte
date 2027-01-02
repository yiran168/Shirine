<script lang="ts">
import IconButton from "@components/atoms/action/IconButton.svelte";
import SearchPanel from "@components/atoms/blog/SearchPanel.svelte";
import SearchBar from "@components/molecules/SearchBar.svelte";
import I18nKey from "@i18n/i18nKey";
import { i18n, normalizeUiLanguage } from "@i18n/translation";
import { searchItem, searchPage } from "@utils/search-results";
import type { PostListDto } from "@/types/dto";
import { onMount, tick } from "svelte";
import { postsApi } from "@/services/api";
import { authStore } from "@/stores/auth";

let root: HTMLDivElement;
let keyword = "";
let composing = false;
let committed = "";
let expanded = false;
let panelVisible = false;
let panelResults: { url: string; title: string; excerpt: string }[] = [];
let status = "";
let timer: ReturnType<typeof setTimeout> | undefined;
let waitHint: ReturnType<typeof setTimeout> | undefined;
let pending = false;
let controller: AbortController | undefined;
let lastQuery = "";
let total = 0;

function cancel() {
	clearTimeout(timer);
	clearTimeout(waitHint);
	pending = false;
	controller?.abort();
	controller = undefined;
	status = "";
	panelResults = [];
	lastQuery = "";
	total = 0;
}

function stopComposition() {
	if (composing) keyword = committed;
	composing = false;
	committed = "";
}

function close() {
	stopComposition();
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

function resultsUrl(term:string) {
	const lang = typeof location === "undefined" ? undefined :
		normalizeUiLanguage(new URLSearchParams(location.search).get("lang"));
	return searchPage(term,1,{lang});
}

function schedule(value: string) {
	if (typeof document === "undefined" || composing) return;
	const term = value.trim();
	if (term && lastQuery === term) return;
	cancel();
	if (!term) {
		if (expanded) panelVisible = false;
		return;
	}
	lastQuery = term;
	const abort = new AbortController();
	controller = abort;
	const hint = () => {
		if (abort.signal.aborted) return;
		pending = true;
		if (expanded) panelVisible = true;
	};
	// Avoid an empty results card while typing a refinement, and avoid
	// flashing a loading row for a fast first query.
	if (expanded && panelVisible) hint();
	else waitHint = setTimeout(hint, 300);
	timer = setTimeout(async () => {
		const response = await postsApi.list({ search: term, pageSize: 10, view: "metadata" }, abort.signal);
		if (abort.signal.aborted) return;
		clearTimeout(waitHint);
		pending = false;
		if (!response?.success || !Array.isArray(response.data)) {
			status = i18n(I18nKey.searchFailed);
			lastQuery = "";
		} else {
			panelResults = response.data.filter((post: PostListDto) => !post.draft).map((post: PostListDto) => searchItem(post, term));
			total = response.pagination?.total ?? panelResults.length;
			status = panelResults.length ? "" : i18n(I18nKey.searchNoResults);
          if(document.documentElement.dataset.searchAnalytics==="1")
            window.dispatchEvent(new CustomEvent("shirine:query",{detail:{q:term,empty:!panelResults.length}}));
		}
		if (expanded) panelVisible = true;
	}, 180);
}

onMount(() => {
	const events = new AbortController();
	const options = { signal: events.signal };
	// The header survives page changes. Keep filtering on the same navigation
	// path as pagination so the floating music player keeps its position.
	document.addEventListener("change", (event) => {
		const field = event.target;
		if (field instanceof HTMLSelectElement && field.form?.matches("[data-site-search]")) {
			field.form.requestSubmit();
		}
	}, options);
	document.addEventListener("submit", (event) => {
		const form = event.target;
		if (event.defaultPrevented || !(form instanceof HTMLFormElement) || !form.matches("[data-site-search]") || !window.swup) return;
		const data = new FormData(form);
		const term = String(data.get("q") || "").trim();
		if (!term) return;
		const params = new URLSearchParams({ q:term });
		for (const key of ["category","tag","sort","lang"]) {
			const value = data.get(key);
			if (typeof value === "string" && value) params.set(key,value);
		}
		const target = new URL(form.action);
		if (target.origin !== location.origin) return;
		event.preventDefault();
		target.search = params.toString();
		if (target.href !== location.href) window.swup.navigate(target.href);
	}, options);
	const outside = (event: Event) => {
		if ((expanded || panelVisible) && !event.composedPath().includes(root)) close();
	};
	document.addEventListener("focusin", outside, options);
	document.addEventListener("click", outside, options);
	document.addEventListener("swup:visit:start", close, options);
	window.addEventListener("pagehide", close, options);
	// Hold pre-edit text locally while the IME owns the arrow and Escape keys.
	root.addEventListener("compositionstart", () => {
		committed = keyword;
		composing = true;
		cancel();
		if (expanded) panelVisible = false;
	}, options);
	root.addEventListener("compositionend", () => {
		composing = false;
		committed = "";
	}, options);

	// The two fields share the same request and results across breakpoints.
	matchMedia("(min-width: 64rem)").addEventListener("change", async ({ matches }) => {
		if (!expanded && !panelVisible) return;
		const previous = root.querySelector<HTMLInputElement>(expanded ? "#search-input-desktop" : "#search-panel input");
		const start = previous?.selectionStart;
		const end = previous?.selectionEnd;
		const direction = previous?.selectionDirection;
		stopComposition();
		expanded = matches;
		panelVisible = !matches || Boolean(status || pending || panelResults.length);
		await tick();
		if ((!expanded && !panelVisible) || root.querySelector("#search-panel a:focus")) return;
		const input = root.querySelector<HTMLInputElement>(matches ? "#search-input-desktop" : "#search-panel input");
		input?.focus({ preventScroll: true });
		if (start != null && end != null) input?.setSelectionRange(start, end, direction ?? undefined);
	}, options);
	document.addEventListener("keydown", (event) => {
		if ((!expanded && !panelVisible) || event.defaultPrevented || composing || event.isComposing || event.keyCode === 229) return;
		if (event.key === "Escape") {
			event.preventDefault();
			const launcher = expanded ? ".top-app-bar__search-shell button" : "#search-switch";
			close();
			root.querySelector<HTMLButtonElement>(launcher)?.focus({ preventScroll: true });
			return;
		}
		if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
			!(event.target instanceof HTMLElement) || !root.contains(event.target)) return;
		const key = event.key;
		const typing = event.target instanceof HTMLInputElement;
		// Enter can arrive before either the debounce or the first visible panel.
		// Read the live input so a prior result can never submit a stale query.
		if (typing && key === "Enter") {
			const term = event.target.value.trim();
			if (!term || term.length > 120) return;
			event.preventDefault();
			const target = resultsUrl(term);
			close();
			if (window.swup) window.swup.navigate(target);
			else window.location.assign(target);
			return;
		}
		if (!panelVisible) return;
		if (key !== "ArrowUp" && key !== "ArrowDown" && (typing || (key !== "Home" && key !== "End"))) return;
		const items = Array.from(root.querySelectorAll<HTMLAnchorElement>("#search-panel a"));
		if (!items.length) return;
		const index = items.indexOf(event.target as HTMLAnchorElement);
		if (!typing && index < 0) return;
		event.preventDefault();
		const input = root.querySelector<HTMLInputElement>(expanded ? "#search-input-desktop" : "#search-panel input");
		if (key === "Home" || (typing && key === "ArrowDown")) items[0].focus();
		else if (key === "End" || typing) items.at(-1)?.focus();
		else (items[index + (key === "ArrowUp" ? -1 : 1)] ?? input)?.focus();
	}, options);
	let userId = authStore.user?.id;
	const unsubscribe = authStore.subscribe(() => {
		if (userId === authStore.user?.id) return;
		userId = authStore.user?.id;
		close();
		keyword = "";
	});
	return () => { events.abort(); unsubscribe(); cancel(); };
});

$: if (expanded && !composing) schedule(keyword);
$: if (!expanded && panelVisible && !composing) schedule(keyword);
</script>

<div bind:this={root} class="contents" role="search">
    <SearchBar
        bind:value={keyword}
        bind:expanded
        id="search-input-desktop"
        name="search-desktop"
        placeholder={i18n(I18nKey.search)}
        onfocus={() => schedule(keyword)}
        oncollapse={close}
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
        class="float-panel absolute right-4 z-[100] shadow-2xl backdrop-blur-2xl"
        bind:query={keyword}
        results={panelResults}
        allUrl={panelResults.length > 0 ? resultsUrl(lastQuery) : ""}
        allLabel={i18n(I18nKey.searchAll).replace("{count}", String(total))}
        status={pending ? i18n(I18nKey.searching) : status}
        {pending}
        placeholder={i18n(I18nKey.search)}
        hideInputOnDesktop
    />
</div>

<script lang="ts">
import { registerPageIcons, type IconSet } from "@utils/page-icons";
/**
 * 动态页主体（有机体）：页头 + 搜索/标签筛选 + 动态流 + 加载更多。
 * 首屏服务端渲染，后续动态分批获取。筛选、分享和评论定位共用同一个列表。
 */
import Button from "@components/atoms/action/Button.svelte";
import Chips from "@components/atoms/action/Chips.svelte";
import Card from "@components/atoms/display/Card.svelte";
import Icon from "@components/atoms/display/Icon.svelte";
import TextField from "@components/atoms/input/TextField.svelte";
import MomentCard, {
	type MomentAuthor,
} from "@components/molecules/MomentCard.svelte";
import PageHeader from "@components/molecules/PageHeader.svelte";
import I18nKey from "@i18n/i18nKey";
import { i18n } from "@i18n/translation";
import { url } from "@utils/url-utils";
import { detailOrigin, linkedDetail, openLinkedDetail, listPosition, rememberTimeline, replaceTimeline, restorePosition, returnToList } from "@utils/moment-navigation";
import { momentItem, type MomentItem, type MomentFilters } from "@utils/moment-data";
import type { Interaction } from "../../../../shared/discussion";
import { request } from "@/services/api";
import { authStore } from "@/stores/auth";
import { initFancyboxRuntime } from "@utils/fancybox-runtime";
import { onMount, tick, untrack } from "svelte";
import Discussion from "@components/organisms/comment/Discussion.svelte";
import MemberContentAccess from "@components/auth/MemberContentAccess.svelte";

let {
	icons,
	moments: initial = [] as MomentItem[],
	nextOffset = null,
	filters,
	detail = false,
	author = { name: "", avatar: "", url: "/about/" } as MomentAuthor,
}: { icons?: IconSet[]; detail?: boolean; moments?: MomentItem[]; nextOffset?: number | null; filters?: MomentFilters; author?: MomentAuthor } = $props();

// svelte-ignore state_referenced_locally
registerPageIcons(icons);

const MOMENTS_PAGE_SIZE = 10;
let moments = $state.raw<MomentItem[]>(untrack(() => initial));
let cursor = $state(untrack(() => nextOffset));
let loadFailed = $state(false);
let loadingMore = $state(false);
let disposed = false;
let active: Promise<boolean> | null = null;
let revealLinkedMoment: () => Promise<void> = async () => {};
const aborter = new AbortController();

async function readMore() {
	const offset = cursor;
	if (offset === null || disposed) return false;
	loadingMore = true;
	try {
		const [response, renderer] = await Promise.all([
			request<any[]>("/moments?public=1&offset=" + offset, {
				signal: AbortSignal.any([aborter.signal, AbortSignal.timeout(20000)]),
			}),
			import("@utils/dynamic-markdown"),
		]);
		if (disposed) return false;
		if (!response.success || !Array.isArray(response.data)) throw new Error("moments");
		const rows = response.data.filter(m => !m.draft);
		const next = response.nextOffset ?? null;
		if (next !== null && (!Number.isSafeInteger(next) || next <= offset)) throw new Error("offset");
		const unique = new Map(moments.map(m => [m.id,m]));
		for (const row of rows) {
			const id = String(row.id);
			if (!unique.has(id)) unique.set(id, momentItem(row, renderer.renderDynamicMarkdown));
		}
		if (next !== null && unique.size === moments.length) throw new Error("progress");
		moments = [...unique.values()];
		cursor = next;
		loadFailed = false;
		return true;
	} catch {
		if (!disposed) loadFailed = true;
		return false;
	} finally {
		loadingMore = false;
	}
}

function nextBatch() {
	return active ??= readMore().finally(() => { active = null; });
}

async function fillMatches() {
	while (!disposed && cursor !== null && !loadFailed && (query.trim() || selectedTag || selectedCategory)
		&& filtered.length < shownCount) {
		if (!await nextBatch()) break;
	}
}

async function showMore() {
	const retry = loadFailed;
	loadFailed = false;
	if (retry) {
		await revealLinkedMoment();
		if (!loadFailed && cursor !== null) await nextBatch();
	} else shownCount += MOMENTS_PAGE_SIZE;
	while (!disposed && !loadFailed && cursor !== null && filtered.length < shownCount) {
		if (!await nextBatch()) break;
	}
}

// Filtering remounts cards. Keep changes in this feed instance and discard
// them on account changes. All cards share one compact refresh on sign-in.
const changed = new Map<string, Interaction>();
let viewer = authStore.user?.id;
let refreshing: Promise<Record<string, Interaction> | undefined> | undefined;
function alignViewer() {
	const current = authStore.user?.id;
	if (viewer !== current) {
		viewer = current;
		changed.clear();
		refreshing = undefined;
	}
}
function currentSummary(key: string, initial?: Interaction) {
	alignViewer();
	return changed.get(key) ?? initial;
}
function remember(key: string, state: Interaction) {
	alignViewer();
	changed.set(key, state);
}
async function refreshMoments(key: string) {
	alignViewer();
	const requestedBy = viewer;
	refreshing ??= request<Record<string, Interaction>>("/moments?view=interactions&public=1", { cache: "no-store" })
		.then(res => res.success && !!res.authenticated === (requestedBy != null) ? res.data : undefined);
	const pending = refreshing;
	const result = await pending;
	if (!result) {
		if (pending === refreshing) refreshing = undefined;
		return undefined;
	}
	if (pending !== refreshing || requestedBy !== authStore.user?.id) return undefined;
	return changed.get(key) ?? result[key] ?? {
		comments: 0, likes: 0, liked: false, authenticated: requestedBy != null, policy: "public" as const,
	};
}

let query = $state("");
let selectedTag = $state("");
let selectedCategory = $state("");
const categories = $derived([...new Set([
	...(filters?.categories ?? []), ...moments.flatMap(m => m.category ? [m.category] : []),
])].sort((a,b)=>a.localeCompare(b)));
let shownCount = $state(MOMENTS_PAGE_SIZE);
let initialized = $state(false);
let backUrl = $state(url("/moments/"));
let returning = $state(false);
let restore: ReturnType<typeof listPosition>;
let alignment: AbortController | undefined;
let filtersAtMount: string | undefined;
const tagItems = $derived(
	Array.from(new Set([...(filters?.tags ?? []), ...moments.flatMap((moment) => moment.tags)]))
		.sort((a, b) => a.localeCompare(b))
		.map((tag) => ({ value: tag, label: tag })),
);

/** HTML → 纯文本（搜索用），构建一次避免每键重复解析 */
const searchTexts = $derived.by(() => {
	const map = new Map<string, string>();
	for (const moment of moments) {
		const plain = moment.html.replace(/<[^>]+>/g, " ");
		map.set(
			moment.id,
			[plain, moment.category, moment.location, moment.video?.title, ...(moment.videos??[]).map(video=>video.title), ...moment.tags].join(" ").toLowerCase(),
		);
	}
	return map;
});

const filtered = $derived.by(() => {
	const normalizedQuery = query.trim().toLowerCase();

	return moments.filter((moment) => {
		if (selectedCategory && moment.category !== selectedCategory) return false;
		if (selectedTag && !moment.tags.includes(selectedTag)) return false;
		if (!normalizedQuery) return true;
		return (searchTexts.get(moment.id) ?? "").includes(normalizedQuery);
	});
});

const visibleMoments = $derived(filtered.slice(0, shownCount));
const hasMore = $derived(filtered.length > shownCount || cursor !== null);

function countLabel(count: number) {
	const complete = cursor === null;
	const total = !query.trim() && !selectedCategory && !selectedTag && filters?.total;
	const value = complete ? count : total || `${count}+`;
	return `${value} ${i18n(I18nKey.momentsCounts)}`;
}

// Restore only as far as the reader had actually loaded. No list HTML,
// member-only fragments or signed media are stored in browser history.
async function resumeList(position: NonNullable<typeof restore>) {
	const attempt = new AbortController();
	alignment = attempt;
	const cancel = () => attempt.abort();
	for (const event of ["pointerdown","touchstart","wheel","keydown"]) {
		window.addEventListener(event,cancel,{once:true,passive:true,signal:attempt.signal});
	}
	while (!disposed && !attempt.signal.aborted && cursor !== null && !loadFailed &&
		moments.length < position.loaded && (filtered.length < position.count || !filtered.some(m=>m.dbId===position.id))) {
		if (!await nextBatch()) break;
	}
	if (disposed || attempt.signal.aborted || location.hash) return;
	const current = filtered.findIndex(m=>m.dbId===position.id);
	// If the entry was withdrawn, use the nearest surviving row.
	const row = current < 0 ? Math.min(position.row, filtered.length-1) : current;
	if (row < 0) return;
	shownCount = Math.max(position.count, Math.ceil((row+1)/MOMENTS_PAGE_SIZE)*MOMENTS_PAGE_SIZE);
	await tick();
	if (disposed || attempt.signal.aborted || location.hash) return;
	const anchor = document.getElementById("moment-"+filtered[row]?.id)?.querySelector<HTMLAnchorElement>("a.moment-permalink");
	if (anchor) restorePosition(anchor,position.top,attempt.signal);
}

$effect(() => {
	const snapshot = JSON.stringify([query,selectedTag,selectedCategory]);
	if (!initialized) return;
	const position = filtersAtMount === snapshot ? restore : undefined;
	filtersAtMount = undefined;
	restore = undefined;
	alignment?.abort();
	shownCount = position?.count ?? MOMENTS_PAGE_SIZE;
	untrack(() => { if (position) void resumeList(position); else void fillMatches(); });
});

function rememberPosition(event: MouseEvent, id:number|undefined, row:number) {
	if (detail || !id) return;
	rememberTimeline(event,id,row,visibleMoments.length,moments.length);
}

function filterLink(kind: "category" | "tag", value: string) {
	const params = new URLSearchParams({ [kind]: value });
	const lang = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("lang");
	if (lang) params.set("lang", lang);
	return url("/moments/") + "?" + params.toString();
}

// 筛选状态同步到 URL，刷新/分享/回退保留
$effect(() => {
	const q = query;
	const t = selectedTag;
	const category = selectedCategory;
	if (!initialized) return;
	const params = new URLSearchParams(window.location.search);
	params.delete("q");
	params.delete("tag");
	params.delete("category");
	if (category) params.set("category", category);
	if (q) params.set("q", q);
	if (t) params.set("tag", t);
	replaceTimeline(params.toString());
});

onMount(() => {
	if (detail) {
		const origin = detailOrigin(moments[0]?.dbId);
		backUrl = origin?.path ?? url("/moments/");
		returning = !!origin;
		void initFancyboxRuntime();
		return () => { disposed = true; aborter.abort(); };
	}
	const params = new URLSearchParams(window.location.search);
	const target = linkedDetail(location.hash,params,moments);
	if (target) {
		// Skip list filtering, paging and gallery setup while replacing an old link.
		openLinkedDetail(target,aborter.signal);
		return () => { disposed = true; aborter.abort(); };
	}
	query = params.get("q") || "";
	selectedTag = params.get("tag") || "";
	selectedCategory = params.get("category") || "";
	restore = listPosition();
	filtersAtMount = JSON.stringify([query,selectedTag,selectedCategory]);
	initialized = true;
	// An individual share or a moderation link can point beyond page one.
	revealLinkedMoment = async () => {
		const hash = location.hash;
		const thread = hash.match(/^#discussion-moment:(\d+)(?:-comment-\d+)?$/)?.[1];
		let id = "";
		if (hash.startsWith("#moment-")) {
			try { id = decodeURIComponent(hash.slice(8)); } catch { return; }
		}
		if (!id && !thread) return;
		const matches = (moment: MomentItem) => thread ? moment.dbId === Number(thread) : moment.id === id;
		const linked=linkedDetail(hash,new URLSearchParams(location.search),moments);
		if (linked && !disposed && location.hash===hash) {
			openLinkedDetail(linked,aborter.signal);
			return;
		}
		if (disposed || location.hash !== hash || !moments.some(matches)) return;
		if (!filtered.some(matches)) { query = ""; selectedTag = selectedCategory = ""; }
		await tick();
		if (location.hash !== hash) return;
		const index = filtered.findIndex(matches);
		if (index >= shownCount) shownCount = Math.ceil((index + 1) / MOMENTS_PAGE_SIZE) * MOMENTS_PAGE_SIZE;
		if (id) {
			await tick();
			if (location.hash === hash) document.getElementById("moment-" + id)?.scrollIntoView({ block: "start" });
		}
	};
	void revealLinkedMoment();
	window.addEventListener("hashchange", revealLinkedMoment);
	// Retry an unavailable first render, or read a second batch only for
	// compatibility with servers that don't return the lightweight filters.
	if (!restore && cursor !== null && !active && !filters) void nextBatch().then(() => fillMatches());
	// The reactive filter effect owns normal loads and history restores.
	// 图片灯箱：client:only 岛挂载晚于全局 init，此处确保 [data-fancybox] 已绑定
	void initFancyboxRuntime();
	return () => {
		disposed = true;
		aborter.abort();
		alignment?.abort();
		window.removeEventListener("hashchange", revealLinkedMoment);
	};
});
</script>

<Card color="var(--card-bg)" radius="l" class="moment-section block px-3 py-4 sm:px-8 sm:py-6">
	{#if detail}
		<a href={backUrl} data-no-swup={returning || undefined} onclick={returnToList} class="moment-section__back m3-state-layer">
			<Icon icon="material-symbols:arrow-back-rounded" aria-hidden="true" />{i18n(I18nKey.moments)}
		</a>
	{:else}
		<PageHeader
			icon="material-symbols:auto-awesome-outline-rounded"
			title={i18n(I18nKey.moments)}
			subtitle={i18n(I18nKey.momentsBanner)}
		/>
	{/if}

	{#if !detail && moments.length > 0}
		<div class="moment-section__tools">
			<div class="moment-section__row">
			<div class="moment-section__search">
				<TextField
					type="search"
					bind:value={query}
					placeholder={i18n(I18nKey.search)}
					label={i18n(I18nKey.search)}
					hideLabel
					variant="outlined"
					class="!rounded-(--shape-corner-l)"
				>
					{#snippet leading()}<Icon icon="material-symbols:search-rounded" aria-hidden="true" />{/snippet}
				</TextField>
				{#if query}
					<button
						type="button"
						class="moment-section__search-clear"
						aria-label={i18n(I18nKey.clear)}
						onclick={() => (query = "")}
					>
						<Icon icon="material-symbols:close-rounded" aria-hidden="true" />
					</button>
				{/if}
			</div>

			<a class="moment-section__feed m3-state-layer" href={url("/moments/rss.xml")} data-no-swup title={i18n(I18nKey.rss)} aria-label={i18n(I18nKey.rss)}>
				<svg viewBox="0 0 24 24" fill="currentColor" width="20" height="20" aria-hidden="true"><circle cx="5" cy="19" r="2.4"/><path d="M3 10v3a8 8 0 0 1 8 8h3A11 11 0 0 0 3 10Zm0-7v3a15 15 0 0 1 15 15h3A18 18 0 0 0 3 3Z"/></svg>
			</a>
			</div>
			{#if categories.length || selectedCategory}
				<select class="moment-section__categories" aria-label={i18n(I18nKey.categories)} bind:value={selectedCategory}>
					<option value="">{i18n(I18nKey.categories)}</option>
					{#if selectedCategory && !categories.includes(selectedCategory)}
						<option value={selectedCategory}>{selectedCategory}</option>
					{/if}
					{#each categories as item}<option value={item}>{item}</option>{/each}
				</select>
			{/if}
			{#if tagItems.length > 0}
				<div class="moment-section__chips">
					<Chips
						items={tagItems}
						variant="filter"
						bind:value={selectedTag}
					/>
				</div>
			{/if}
			{#if filtered.length > 1}
				<p class="moment-section__count">{countLabel(filtered.length)}</p>
			{/if}
		</div>
	{/if}

	{#if visibleMoments.length > 0}
		{#if visibleMoments.some(item => item.hasMemberContent && !item.interaction?.authenticated)}
			<MemberContentAccess authenticated={false} />
		{/if}
		<div class="moment-section__list">
			{#each visibleMoments as moment, i (moment.id)}
				{#if moment.dbId && moment.interaction?.policy !== "off"}
					<MomentCard {moment} {author} {filterLink} onpermalink={event=>rememberPosition(event,moment.dbId,i)} delay={Math.min(i, 4) * 18}>
						{#snippet interactions(share)}
							{@const key = "moment:" + moment.dbId}
							<Discussion target={key} initial={currentSummary(key, moment.interaction)} {share}
								refreshFeed={detail ? undefined : refreshMoments} oninteraction={remember} />
						{/snippet}
					</MomentCard>
				{:else}
					<MomentCard {moment} {author} {filterLink} onpermalink={event=>rememberPosition(event,moment.dbId,i)} delay={Math.min(i, 4) * 18} />
				{/if}
			{/each}
		</div>
	{:else if cursor === null}
		<div class="moment-section__empty">
			<Icon icon="material-symbols:search-off-outline-rounded" aria-hidden="true" />
			<span>{i18n(I18nKey.momentsNoResults)}</span>
			{#if query || selectedCategory || selectedTag}
				<Button variant="outlined" label={i18n(I18nKey.clear)}
					onclick={() => { query = selectedTag = selectedCategory = ""; }} />
			{/if}
		</div>
	{/if}
	{#if hasMore || loadingMore || loadFailed}
		{@const waiting = loadingMore && filtered.length <= shownCount}
		<div class="moment-section__more" aria-busy={loadingMore}>
			{#if loadFailed}<span role="alert">{i18n(I18nKey.momentsLoadFailed)}</span>{/if}
			<Button variant="outlined" icon="material-symbols:expand-more-rounded" disabled={waiting}
				label={i18n(waiting ? I18nKey.momentsLoading : loadFailed ? I18nKey.retry : I18nKey.loadMore)}
				onclick={showMore} />
		</div>
	{/if}
</Card>

<style lang="stylus">
@import "../../styles/breakpoints.styl"
.moment-section__back, .moment-section__feed
	display: inline-flex
	gap: .5rem
	align-items: center
	justify-content: center
	color: var(--primary)
	min-height: 44px
	min-width: 44px
	border-radius: var(--shape-corner-full)
.moment-section__back
	padding: 0 .8rem
	margin-bottom: 1rem
	background: var(--primary-container)
	color: var(--on-primary-container)

.moment-section

	&__tools
		display: flex
		flex-direction: column
		gap: 0.875rem
		padding-bottom: 1.5rem
		border-bottom: 1px solid var(--outline-variant)

	&__row
		display: flex
		align-items: center
		justify-content: space-between
		gap: .4rem

	&__search
		min-width: 0
		position: relative
		width: 100%
		max-width: 32rem

		:global(.m3-text-field)
			width: 100%

	&__search-clear
		position: absolute
		right: 0.5rem
		top: 50%
		transform: translateY(-50%)
		display: inline-flex
		flex-shrink: 0
		align-items: center
		justify-content: center
		width: 1.75rem
		height: 1.75rem
		padding: 0.25rem
		border: none
		background: none
		color: var(--on-surface-variant)
		cursor: pointer
		border-radius: var(--shape-corner-full)
		> :global(svg)
			width: 1.25rem
			height: 1.25rem
		&:hover
			background: unquote("color-mix(in oklab, var(--on-surface-variant) 8%, transparent)")

	&__categories
		max-width: 100%
		min-height: 2.75rem
		border-radius: var(--shape-corner-l)
		background-color: var(--surface-container)
		padding-inline: .9rem
		color: var(--on-surface)
		border: 1px solid var(--outline-variant)

	&__chips
		width: 100%

	&__count
		margin: 0
		color: var(--on-surface-variant)
		font: var(--m3e-type-body-small)

	&__list
		display: grid
		// A long, single-line discussion title must not widen the whole feed.
		grid-template-columns: minmax(0, 1fr)
		gap: var(--reading-gap, 1rem)
		padding-top: 1.5rem

	&__more
		display: flex
		align-items: center
		flex-wrap: wrap
		gap: .75rem
		justify-content: center
		margin-top: 1.25rem

	&__empty
		display: flex
		flex-direction: column
		align-items: center
		justify-content: center
		gap: 0.75rem
		min-height: 11rem
		padding-top: 1.5rem
		color: var(--on-surface-variant)
		font: var(--m3e-type-body-large)
		> :global(svg)
			width: 2.5rem
			height: 2.5rem

	@media (max-width: bp-sm - 1px)

		&__list
			padding-top: 1.25rem

</style>

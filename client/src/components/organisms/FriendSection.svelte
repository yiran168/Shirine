<script lang="ts">
import { dialogExit, showModalDialog } from "@utils/modal-dialog";
import Chips from "@components/atoms/action/Chips.svelte";
import Card from "@components/atoms/display/Card.svelte";
import TextField from "@components/atoms/input/TextField.svelte";
import FriendCard from "@components/molecules/FriendCard.svelte";
import PageHeader from "@components/molecules/PageHeader.svelte";
import I18nKey from "@i18n/i18nKey";
import { getCurrentLang, i18n } from "@i18n/translation";
import { getUserMenuText } from "@i18n/userMenu";
import { authStore } from "../../stores/auth";
import Icon from "@iconify/svelte";
import { onMount } from "svelte";
import type { FriendItem } from "../../data/friends";
import { friendsApi } from "@/services/api";

let {
	friends = [] as FriendItem[],
	applyInfo = {
		name: "Shirine",
		url: "https://github.com/yiran168/Shirine",
		avatar: "/assets/images/demo-avatar.webp",
		desc: "The rain remembers what the sky forgot to say.",
	},
}: {
	friends?: FriendItem[];
	applyInfo?: {
		name?: string;
		url?: string;
		avatar?: string;
		desc?: string;
	};
} = $props();

let query = $state("");
let selectedTag = $state("");
let initialized = false;

// 友链申请状态
let applyModalOpen = $state(false);
let applyName = $state("");
let applyUrl = $state("");
let applyAvatar = $state("");
let applyDesc = $state("");
let applyLoading = $state(false);
let applySuccessMsg = $state("");
let applyErrorMsg = $state("");

type Application = {
	id: number; name: string; url: string; avatar: string; desc: string;
	status: "returned" | "pending" | "approved"; returnReason: string; reviewVersion: number;
};
let lang = $state(getCurrentLang());
const t = $derived(getUserMenuText(lang));
let reviewing = $state(false);
let mine = $state.raw<Application[]>([]);
let editing = $state.raw<Application | null>(null);
let fetching = $state(false);
let issue = $state(false);
let requestId = 0;
const currentId = $derived(authStore.user?.id ?? null);
let lastId: number | null | undefined;
$effect(() => {
	const id = currentId;
	if (lastId !== undefined && id !== lastId) {
		requestId++;
		applyModalOpen = reviewing = applyLoading = fetching = false;
		applyName = applyUrl = applyAvatar = applyDesc = applyErrorMsg = applySuccessMsg = "";
		mine = [];
		editing = null;
	}
	lastId = id;
});

function openForm(record: Application | null = null) {
	editing = record;
	reviewing = false;
	applyName = record?.name || "";
	applyUrl = record?.url || "";
	applyAvatar = record?.avatar || "";
	applyDesc = record?.desc || "";
	applyErrorMsg = applySuccessMsg = "";
	applyModalOpen = true;
}

async function showMine() {
	const owner = currentId;
	if (!owner || applyLoading) return;
	const ticket = ++requestId;
	reviewing = true;
	editing = null;
	applyModalOpen = true;
	fetching = true;
	issue = false;
	mine = [];
	try {
		const res = await friendsApi.mine();
		if (ticket !== requestId || owner !== currentId) return;
		if (res.success && res.userId === owner) mine = res.data;
		else issue = true;
	} catch { if (ticket === requestId) issue = true; }
	finally { if (ticket === requestId) fetching = false; }
}

async function handleApplyFriend() {
	if (applyLoading || applySuccessMsg) return;
	if (!applyName.trim() || !/^https?:\/\//i.test(applyUrl.trim()) || !/^https?:\/\//i.test(applyAvatar.trim())) {
		applyErrorMsg = t.friendInvalid;
		return;
	}
	const owner = currentId;
	const ticket = ++requestId;
	applyLoading = true;
	applyErrorMsg = "";
	try {
		const record = { name:applyName.trim(),url:applyUrl.trim(),avatar:applyAvatar.trim(),desc:applyDesc.trim() };
		const res = editing ? await friendsApi.resubmit(editing.id, { ...record, reviewVersion:editing.reviewVersion })
			: await friendsApi.apply({ ...record, owner });
		if (ticket !== requestId || owner !== currentId) return;
		if (res.success) {
			applySuccessMsg = owner ? t.friendSent : t.friendGuest;
			editing = null;
			applyName = applyUrl = applyAvatar = applyDesc = "";
		} else applyErrorMsg = res.code === "DUPLICATE_FRIEND" ? t.friendDuplicate :
			res.code === "FRIEND_CHANGED" ? t.friendChanged : res.error || t.friendInvalid;
	} catch { if (ticket === requestId) applyErrorMsg = t.friendFailed; }
	finally { if (ticket === requestId) applyLoading = false; }
}

const tagItems = $derived(
	Array.from(new Set(friends.flatMap((friend) => friend.tags)))
		.sort((a, b) => a.localeCompare(b))
		.map((tag) => ({ value: tag, label: tag })),
);

const filtered = $derived.by(() => {
	const normalizedQuery = query.trim().toLowerCase();

	return friends.filter((friend) => {
		if (selectedTag && !friend.tags.includes(selectedTag)) return false;
		if (!normalizedQuery) return true;

		let searchableHost = friend.siteurl;
		try {
			searchableHost = new URL(friend.siteurl).hostname;
		} catch {
			/* Keep the original URL when it cannot be parsed. */
		}

		return [friend.title, friend.desc, searchableHost, ...friend.tags].some(
			(value) => value.toLowerCase().includes(normalizedQuery),
		);
	});
});

const visibleCount = $derived(filtered.length);

function countLabel(count: number) {
	return `${count} ${i18n(count === 1 ? I18nKey.friendsCount : I18nKey.friendsCounts)}`;
}

// 筛选状态同步到 URL（?q= / ?tag=），刷新/分享/回退保留
$effect(() => {
	// 先读依赖（无论是否初始化都注册），避免首次 return 后不再追踪
	const q = query;
	const t = selectedTag;
	if (!initialized) return;
	const params = new URLSearchParams(window.location.search);
	params.delete("q");
	params.delete("tag");
	if (q) params.set("q", q);
	if (t) params.set("tag", t);
	const qs = params.toString();
	history.replaceState(
		history.state,
		"",
		qs ? `?${qs}` : window.location.pathname,
	);
});

onMount(() => {
	const params = new URLSearchParams(window.location.search);
	query = params.get("q") || "";
	selectedTag = params.get("tag") || "";
	if (params.get("apply") === "1" || params.get("apply") === "true") {
		applyModalOpen = true;
	}
	initialized = true;
	lang = getCurrentLang();
	const updateLang = () => lang = getCurrentLang();
	window.addEventListener("shirine-lang-change", updateLang);
	return () => {
		requestId++;
		window.removeEventListener("shirine-lang-change", updateLang);
	};
});
</script>

<Card color="var(--card-bg)" radius="l" class="friend-section px-3 py-4 sm:px-8 sm:py-6">
	<div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-2">
		<PageHeader
			icon="material-symbols:handshake-outline-rounded"
			title={i18n(I18nKey.friends)}
			subtitle={i18n(I18nKey.friendsBanner)}
		/>
		<div class="flex flex-wrap items-center gap-2">
		{#if currentId}
			<button type="button" class="m3-state-layer min-h-11 rounded-full px-4 text-sm text-primary"
				onclick={showMine}>{t.friendMine}</button>
		{/if}
		<button
			type="button"
			onclick={() => openForm()}
			class="self-start sm:self-center px-5 py-2.5 rounded-full bg-[var(--primary)] text-[var(--on-primary)] font-semibold text-xs shadow hover:brightness-105 active:scale-95 transition-all flex items-center gap-1.5 shrink-0"
		>
			<Icon icon="material-symbols:add-link-rounded" class="text-base" />
			<span>{t.friendApply}</span>
		</button>
		</div>
	</div>

	{#if friends.length > 0}
		<div class="friend-section__tools">
			<div class="friend-section__search">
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
						class="friend-section__search-clear"
						aria-label={i18n(I18nKey.clear)}
						onclick={() => (query = "")}
					>
						<Icon icon="material-symbols:close-rounded" aria-hidden="true" />
					</button>
				{/if}
			</div>

			{#if tagItems.length > 0}
				<div class="friend-section__chips">
					<Chips
						items={tagItems}
						variant="filter"
						bind:value={selectedTag}
					/>
				</div>
			{/if}
			<p class="friend-section__count">{countLabel(visibleCount)}</p>
		</div>
	{/if}

	{#if filtered.length > 0}
		<div class="friend-section__list">
			{#each filtered as friend (friend.id)}
				<FriendCard {friend} />
			{/each}
		</div>
	{:else}
		<div class="friend-section__empty">
			<Icon icon="material-symbols:search-off-outline-rounded" aria-hidden="true" />
			<span>{i18n(I18nKey.friendsNoResults)}</span>
		</div>
	{/if}

	{#if applyModalOpen}
		<dialog class="friend-apply" use:showModalDialog out:dialogExit aria-label={reviewing ? t.friendMine : t.friendApply} closedby="any"
			oncancel={e => { e.preventDefault(); if (!applyLoading) applyModalOpen = false; }}>
			<div class="bg-[var(--card-bg)] text-[var(--on-surface)] border border-[var(--outline-variant)]/40 rounded-3xl p-6 w-full max-w-lg shadow-2xl space-y-4">
				<div class="flex items-center justify-between pb-3 border-b border-[var(--outline-variant)]/20">
					<div class="flex items-center gap-2 font-bold text-lg">
						<Icon icon="material-symbols:handshake-outline-rounded" class="text-primary text-xl" />
						<span>{reviewing ? t.friendMine : editing ? t.friendResubmit : t.friendApply}</span>
					</div>
					<button
						type="button" aria-label={t.close} data-dialog-close disabled={applyLoading}
						onclick={() => (applyModalOpen = false)}
						class="p-1 rounded-lg hover:bg-[var(--surface-container)] text-[var(--on-surface-variant)]"
					>
						<Icon icon="material-symbols:close-rounded" class="text-xl" />
					</button>
				</div>

				{#if reviewing}
					<div class="space-y-3 text-sm" data-friend-applications>
						{#if fetching}<progress aria-label={t.friendMine}></progress>
						{:else if issue}<p role="alert">{t.friendFailed}</p><button type="button" class="m3-state-layer rounded-full px-4 min-h-11" onclick={showMine}>{t.retry}</button>
						{:else}
							{#each mine as record (record.id)}
								<article class="rounded-2xl p-4 bg-[var(--surface-container-low)] space-y-2">
									<div class="flex justify-between flex-wrap gap-2">
										<strong>{record.name}</strong><span class="text-primary">{record.status === "returned" ? t.friendReturn : record.status === "approved" ? t.friendApproved : t.friendWaiting}</span>
									</div>
									<p class="text-xs text-[var(--on-surface-variant)]">{record.url}</p>
									{#if record.status === "returned"}
										<p class="whitespace-pre-wrap">{record.returnReason}</p>
										<button type="button" onclick={() => openForm(record)} class="m3-state-layer px-4 rounded-full min-h-11 bg-primary text-on-primary">{t.friendResubmit}</button>
									{/if}
								</article>
							{:else}<p>{t.friendNone}</p>{/each}
						{/if}
					</div>
				{:else if applySuccessMsg}
					<p role="status">{applySuccessMsg}</p>
					{#if currentId}<button type="button" onclick={showMine} class="m3-state-layer min-h-11 rounded-full text-primary px-4">{t.friendMine}</button>{/if}
				{:else}
				{#if editing}
					<p class="rounded-xl p-3 text-sm bg-[var(--primary-container)] text-[var(--on-primary-container)] whitespace-pre-wrap">{editing.returnReason}</p>
				{:else if !currentId}<p class="text-sm">{t.friendTip}</p>{/if}
				<details class="p-3.5 rounded-2xl bg-[var(--surface-container-low)] border border-[var(--outline-variant)]/20 text-xs text-[var(--on-surface-variant)] space-y-1" open={!editing}>
					<summary class="font-semibold text-[var(--on-surface)]">{t.friendInfo}</summary>
					<p>{t.friendName} · {applyInfo?.name || "Shirine"}</p>
					<p>{t.friendURL} · {applyInfo?.url || "https://github.com/yiran168/Shirine"}</p>
					<p>{t.friendIcon} · {applyInfo?.avatar || "/assets/images/demo-avatar.webp"}</p>
					<p>{t.friendDesc} · {applyInfo?.desc || "The rain remembers what the sky forgot to say."}</p>
				</details>
				{#if applyErrorMsg}
					<div class="p-3 rounded-xl bg-red-500/10 text-red-500 border border-red-500/30 text-xs font-semibold">
						{applyErrorMsg}
					</div>
				{/if}

				<form onsubmit={(e) => { e.preventDefault(); handleApplyFriend(); }} class="space-y-3">
					<div>
						<label for="config-apply-name" class="text-xs font-semibold block mb-1">{t.friendName} *</label>
						<input id="config-apply-name"
							type="text"
							bind:value={applyName}
							maxlength="64" placeholder="Shirine"
							required
							class="w-full px-3.5 py-2 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-lowest)] text-sm outline-none focus:border-primary"
						/>
					</div>

					<div>
						<label for="config-apply-url" class="text-xs font-semibold block mb-1">{t.friendURL} *</label>
						<input id="config-apply-url"
							type="url"
							bind:value={applyUrl}
							placeholder="https://example.com"
							required
							class="w-full px-3.5 py-2 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-lowest)] text-sm outline-none focus:border-primary font-mono"
						/>
					</div>

					<div>
						<label for="config-apply-avatar" class="text-xs font-semibold block mb-1">{t.friendIcon} *</label>
						<input id="config-apply-avatar"
							type="url"
							bind:value={applyAvatar}
							placeholder="https://example.com/avatar.png"
							required
							class="w-full px-3.5 py-2 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-lowest)] text-sm outline-none focus:border-primary font-mono"
						/>
					</div>

					<div>
						<label for="config-apply-desc" class="text-xs font-semibold block mb-1">{t.friendDesc}</label>
						<input id="config-apply-desc"
							type="text"
							bind:value={applyDesc}
							maxlength="500" placeholder={t.friendDesc}
							class="w-full px-3.5 py-2 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-lowest)] text-sm outline-none focus:border-primary"
						/>
					</div>

					<div class="flex items-center justify-end gap-3 pt-3 border-t border-[var(--outline-variant)]/20">
						<button
							type="button"
							onclick={() => (applyModalOpen = false)} disabled={applyLoading}
							class="px-5 py-2 rounded-full border border-[var(--outline-variant)]/40 text-xs font-semibold hover:bg-[var(--surface-container)]"
						>
							{t.cancel}
						</button>
						<button
							type="submit"
							disabled={applyLoading}
							class="px-6 py-2 rounded-full bg-[var(--primary)] text-[var(--on-primary)] text-xs font-semibold shadow hover:brightness-105 active:scale-95 disabled:opacity-50"
						>
							{applyLoading ? "…" : editing ? t.friendResubmit : t.friendSubmit}
						</button>
					</div>
				</form>
				{/if}
			</div>
		</dialog>
	{/if}
</Card>

<style lang="stylus">
@import "../../styles/breakpoints.styl"

.friend-apply
	overflow-wrap: anywhere
	overflow-y: auto
	width: min(94vw, 32rem)
	max-height: 93dvh
	margin: auto
	background: var(--surface)
	color: var(--on-surface)
	border: 0
	padding: 0
	border-radius: 1.5rem
	overscroll-behavior: contain

	&::backdrop
		background: rgb(0 0 0 / 0.4)

	@media (max-width: bp-sm - 1px)
		input
			font-size: 16px

.friend-section

	&__tools
		display: flex
		flex-direction: column
		gap: 0.875rem
		padding-bottom: 1.5rem
		border-bottom: 1px solid var(--outline-variant)

	&__search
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

	&__chips
		width: 100%

	&__count
		margin: 0
		color: var(--on-surface-variant)
		font: var(--m3e-type-body-small)

	&__list
		display: grid
		grid-template-columns: 1fr
		gap: 1rem
		padding-top: 1.5rem
		animation: friend-fade-in var(--m3e-duration-medium) var(--m3e-easing-standard)

		@media (min-width: bp-md)
			grid-template-columns: repeat(2, 1fr)

	&__empty
		display: flex
		flex-direction: column
		align-items: center
		justify-content: center
		gap: 0.75rem
		min-height: 11rem
		color: var(--on-surface-variant)
		font: var(--m3e-type-body-large)
		> :global(svg)
			width: 2.5rem
			height: 2.5rem

	@media (max-width: bp-sm - 1px)
		&__list
			padding-top: 1.25rem

/* 筛选结果淡入（reduced-motion 由全局 motion-reduced 规则禁用动画） */
@keyframes friend-fade-in
	from
		opacity: 0
		transform: translateY(0.25rem)
	to
		opacity: 1
		transform: translateY(0)

</style>
